import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { explain, Produck, troubleIn } from "../lib/produck.ts";
import { fail, KEY, standIn, TOOLS } from "./stand-in.ts";

let fake: Awaited<ReturnType<typeof standIn>>;
before(async () => void (fake = await standIn()));
after(() => fake.close());
afterEach(() => {
  fake.gate = undefined;
  fake.seen.length = 0;
});

const client = (key: string | undefined = KEY) => new Produck({ key, baseUrl: fake.url, timeoutMs: 300, backoffMs: 1 });
const hits = (what: string) => fake.seen.filter((seen) => seen === what).length;
const ONE = "async () => 1";

test("hands on Produck's tools and replies as they are, over one connection", async () => {
  const produck = client(` ${KEY}\n`);
  assert.deepEqual(await produck.tools(), TOOLS);
  const { content, structuredContent } = await produck.tool("execute", ONE);
  assert.deepEqual(structuredContent, { result: 1, error: null, logs: [], latency_ms: 1 });
  assert.deepEqual(JSON.parse((content[0] as { text: string }).text), structuredContent);
  assert.equal(await produck.result("search", "async () => 2"), 2);
  assert.equal(hits("initialize"), 1);
});

test("a missing or wrong key, and a service that needs a login, are told apart and not tried again", async () => {
  await assert.rejects(client("wrong").result("search", ONE), { kind: "key" });
  assert.equal(fake.seen.length, 1);
  await assert.rejects(new Produck({ key: "", baseUrl: fake.url }).result("search", ONE), { kind: "key", message: /not set/ });
  fake.seen.length = 0;
  const locked = 'async () => { try { await produck.call({ route_id: "locked:get:/me" }); } catch {} return 1; }';
  await assert.rejects(client().result("execute", locked), (error) => /under Connections/.test(explain(error)));
  assert.equal(hits("execute"), 1);
});

test("a 429 from before the code ran is tried again after the time it asks for", async () => {
  let first = true;
  fake.gate = (what, response) => {
    if (what !== "execute" || !first) return;
    first = false;
    return fail(response, 429, { "Retry-After": "1" });
  };
  const start = Date.now();
  assert.equal(await client().result("execute", ONE), 1);
  assert.ok(Date.now() - start >= 950);
});

test("gives up after three tries, or at once when the wait is long", async () => {
  fake.gate = (what, response) => what === "search" && fail(response, 429);
  await assert.rejects(client().result("search", ONE), { kind: "rate-limit" });
  assert.equal(hits("search"), 3);
  fake.gate = (what, response) => what === "search" && fail(response, 429, { "Retry-After": "600" });
  await assert.rejects(client().result("search", ONE), { kind: "rate-limit" });
  assert.equal(hits("search"), 4);
  fake.gate = (what) => what === "search";
  await assert.rejects(client().result("search", ONE), { kind: "unavailable", message: /within 0\.3 seconds/ });
  assert.equal(hits("search"), 7);
});

test("execute is sent again only when it is certain that nothing ran", async () => {
  const troubles = [
    (response: Parameters<typeof fail>[0]) => fail(response, 503),
    (response: Parameters<typeof fail>[0]) => fail(response, 429, {}, '{"jsonrpc":"2.0","error":{"message":"slow down"}}'),
    (response: Parameters<typeof fail>[0]) => (response.destroy(), true),
    () => true,
  ];
  for (const trouble of troubles) {
    fake.seen.length = 0;
    fake.gate = (what, response) => what === "execute" && trouble(response);
    await assert.rejects(client().result("execute", ONE), { name: "ProduckError" });
    assert.equal(hits("execute"), 1);
  }
  // No connection yet, so nothing can have run.
  let refusals = 2;
  fake.seen.length = 0;
  fake.gate = (what, response) => what === "initialize" && refusals-- > 0 && fail(response, 503);
  assert.equal(await client().result("execute", ONE), 1);
  assert.deepEqual([hits("initialize"), hits("execute")], [3, 1]);
  const gone = await standIn();
  gone.close();
  const nobody = new Produck({ key: KEY, baseUrl: gone.url, backoffMs: 1 });
  await assert.rejects(nobody.result("execute", ONE), { kind: "unavailable", nothingRan: true, message: /ECONNREFUSED/ });
});

test("a cancelled call is not sent again", async () => {
  fake.gate = (what, response) => what === "search" && fail(response, 503, { "Retry-After": "1" });
  await assert.rejects(client().result("search", ONE, AbortSignal.timeout(200)), { name: "AbortError" });
  assert.equal(hits("search"), 1);
});

test("code that threw, took too long or is too long, and answers nobody knows, have their own kinds", async () => {
  await assert.rejects(client().result("execute", 'async () => { throw new Error("boom"); }'), { kind: "code", message: /boom/ });
  await assert.rejects(client().result("execute", `async () => 1 //${"x".repeat(32000)}`), { kind: "code", message: /32000/ });
  const late = troubleIn({ content: [], structuredContent: { result: null, error: "Execution timed out" }, isError: true });
  assert.equal(late?.kind, "timed-out");
  fake.gate = (what, response) => what === "execute" && fail(response, 200, { "Content-Type": "text/html" }, "<html>");
  await assert.rejects(client().result("execute", ONE), { kind: "unexpected" });
});

test("the key never shows up in an error or a reply", async () => {
  assert.equal(await client().result("execute", `async () => "${KEY}"`), "[key]");
  fake.gate = (what, response) => what === "search" && fail(response, 400, {}, `bad key ${KEY}`);
  await assert.rejects(client().result("search", ONE), (error) => /\[key\]/.test(explain(error)) && !explain(error).includes(KEY));
  // Node puts the whole header in its error when a key cannot be sent.
  await assert.rejects(client("bad\nkey").result("search", ONE), (error) => !explain(error).includes("bad\nkey"));
});
