import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { count, type Request } from "../lib/days.ts";
import { explain, Produck } from "../lib/produck.ts";
import { folderOf, holds, recordExample, saysSomething, unknowns } from "../lib/prove.ts";
import { fence, live, record, replay, replayAll } from "../lib/record.ts";
import { describe } from "../lib/report.ts";
import { CAREFUL, fail, FALLBACK, KEY, QUICK, standIn, TOOLS } from "./stand-in.ts";

const root = join(import.meta.dirname, "..");
let fake: Awaited<ReturnType<typeof standIn>>;
let folder: string;
before(async () => {
  fake = await standIn();
  folder = await mkdtemp(join(tmpdir(), "bad-days-"));
});
after(async () => {
  fake.close();
  await rm(folder, { recursive: true });
});
afterEach(() => {
  fake.gate = undefined;
  fake.service = undefined;
  fake.seen.length = 0;
  fake.calls.length = 0;
});
const produck = () => new Produck({ key: KEY, baseUrl: fake.url, timeoutMs: 5000, backoffMs: 1 });
const recorded = async (code: string, input: unknown) => ({ ...(await record(produck(), code, input)), input });
const only = (service: string, reply: unknown) => (fake.service = ({ route_id }: Request) => (route_id.startsWith(service) ? reply : undefined));

test("--permission really blocks the network, files, programs and threads on this Node", async () => {
  let visits = 0;
  const server = createServer(() => visits++);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  const probe = join(folder, "probe.mjs");
  await writeFile(
    probe,
    `import fs from "node:fs"; import net from "node:net"; import dns from "node:dns/promises";
     import { execSync } from "node:child_process"; import { Worker } from "node:worker_threads";
     const tries = {
       connect: () => new Promise((ok, no) => net.connect(${port}, "127.0.0.1").on("connect", ok).on("error", no)),
       fetch: () => fetch("http://127.0.0.1:${port}").catch((error) => { throw error.cause ?? error; }),
       dns: () => dns.lookup("localhost"),
       read: () => fs.readFileSync("/etc/passwd"),
       write: () => fs.writeFileSync(${JSON.stringify(join(folder, "out"))}, "x"),
       program: () => execSync("true"),
       thread: () => new Worker("1", { eval: true }),
     };
     const results = { env: Object.keys(process.env).filter((key) => !key.startsWith("NODE_")) };
     for (const [name, attempt] of Object.entries(tries))
       try { await attempt(); results[name] = "allowed"; } catch (error) { results[name] = "blocked"; }
     process.send(results, () => process.exit());`,
  );
  const child = fork(probe, [], { execArgv: fence(probe), env: {} as NodeJS.ProcessEnv, stdio: ["ignore", "ignore", "ignore", "ipc"] });
  const results = await new Promise((resolve, reject) => {
    child.on("message", resolve);
    child.on("exit", (code) => reject(new Error(`probe stopped: ${code}`)));
  });
  server.close();
  const blocked = Object.fromEntries(
    ["connect", "fetch", "dns", "read", "write", "program", "thread"].map((name) => [name, "blocked"]),
  );
  assert.deepEqual(results, { env: [], ...blocked });
  assert.equal(visits, 0);
  assert.equal(existsSync(join(folder, "out")), false);
});

test("in a replay, code cannot import, keep anything, or reach the network", async () => {
  const escape = `async (url) => {
    await produck.call({ route_id: "osv:get:/items/{id}", path_params: { id: "a" } });
    const tried = (work) => Promise.resolve().then(work).then(() => "allowed", () => "blocked");
    return {
      fetch: await tried(() => new Function("url", "return fetch(url)")(url)),
      import: await tried(() => import("node:fs")),
      importLater: await tried(() => new Function("return import('node:process')")()),
      process: typeof process,
      leftovers: await tried(() => { globalThis.kept = 1; }),
      builtins: await tried(() => { JSON.stringify = () => "BLOCK"; }),
    };
  }`;
  const { at, tape } = await recorded(QUICK, "a");
  fake.seen.length = 0;
  const { report } = await replay(escape, { at, tape, input: fake.url });
  assert.deepEqual(report.answer, {
    fetch: "blocked",
    import: "blocked",
    importLater: "blocked",
    process: "undefined",
    leftovers: "blocked",
    builtins: "blocked",
  });
  assert.equal(fake.seen.length, 0);
});

test("records a tape the engine can replay", async () => {
  const recording = await recorded(QUICK, "a");
  assert.deepEqual(recording.answer, { a: "BLOCK" });
  assert.deepEqual(JSON.parse(JSON.stringify(recording.tape)), [
    {
      request: { route_id: "osv:get:/items/{id}", path_params: { id: "a" } },
      reply: { status: 200, body: { id: "a", severity: "HIGH", notes: ["first", "second"] } },
    },
  ]);
  const { report, smallest } = await replay(QUICK, recording);
  assert.equal(report.passed, false);
  assert.deepEqual(smallest?.output, { a: "ok" });
});

test("the wrapper is not confused by quotes, comments, names or changed replies", async () => {
  const tricky = `// it's "fine" \`really\` \${here} */
  async (id) => {
    const names = [typeof calls, typeof kept, typeof made, typeof make, typeof input, typeof call].join();
    const { body } = await produck.call({ route_id: "osv:get:/items/{id}", path_params: { id } }); /* ") }); */
    body.notes.length = 0;
    { const produck = "mine"; return { id, produck, names }; }
  } // the end, with a ' and a (`;
  const input = `"'\`\${1}\\ */ //`;
  const { answer, tape } = await recorded(tricky, input);
  const undefineds = Array(6).fill("undefined").join();
  assert.deepEqual(answer, { id: input, produck: "mine", names: undefineds });
  assert.deepEqual((tape[0].reply.body as { notes: string[] }).notes, ["first", "second"]);

  fake.seen.length = 0;
  for (const broken of ["async () => 1) ; (2", "async () => 1 /*", "() => 1], [2", "async () => { ][ }", ""])
    await assert.rejects(record(produck(), broken, null), { kind: "code", message: /not one async arrow function/ });
  await assert.rejects(record(produck(), `async () => "${"x".repeat(31_900)}"`, null), { kind: "code", message: /Produck takes 32000/ });
  assert.equal(fake.seen.length, 0);
});

test("refuses a run that is not steady or not good, and says why", async () => {
  const chance = `async (id) => { await (${QUICK})(id); return Math.random(); }`;
  await assert.rejects(record(produck(), chance, "a"), /different answers/);
  const hides = (code: string) => `async (id) => { try { return await (${code})(id); } catch { return "ok"; } }`;
  const down = { status: 503, body: {} };
  only("osv", down);
  await assert.rejects(record(produck(), hides(QUICK), "a"), { kind: "unavailable", message: /These calls failed:\n- osv:get.*answered 503/ });
  fake.service = undefined;
  await assert.rejects(record(produck(), QUICK.replace("osv:", "nobody:"), "a"), { kind: "request", message: /nobody:get.*route_not_found/ });
  await assert.rejects(record(produck(), QUICK.replace("{ id }", "{}"), "a"), { kind: "request", message: /path_params\.id missing/ });
  await assert.rejects(record(produck(), QUICK.replace("osv:", "locked:"), "a"), { kind: "connect" });
  await assert.rejects(record(produck(), 'async () => { throw new Error("boom"); }', "a"), { kind: "code", message: /boom/ });
  // Code that would change something is stopped before it does.
  fake.calls.length = 0;
  await assert.rejects(record(produck(), hides(QUICK.replace(":get:", ":delete:")), "a"), /only workflows that read/);
  assert.equal(fake.calls.length, 0);
});

test("a replay that never ends is stopped, and so is a cancelled one", async () => {
  const forever = "async () => { for (;;); }";
  const recording = { at: new Date().toISOString(), input: null, tape: [] };
  await assert.rejects(replay(forever, recording, { deadlineMs: 500 }), /replay was stopped/);
  await assert.rejects(replay(forever, recording, { signal: AbortSignal.timeout(300) }), { name: "TimeoutError" });
});

test("a workflow cannot remember one day's answer on the next", async () => {
  const remembers = `(() => { let kept; return async (id) => {
    const answer = await (${QUICK})(id);
    if (answer.a === "BLOCK") kept = answer;
    if (!kept) throw new Error("down");
    return kept;
  }; })()`;
  const { report } = await replay(remembers, await recorded(QUICK, "a"));
  assert.ok(count(report.brief, "refused") > 0);
});

test("a fallback that only bad days need is fetched, then proven", async () => {
  const recording = await recorded(FALLBACK, 7);
  assert.deepEqual(recording.answer, { 7: "BLOCK" });
  const before = await replay(FALLBACK, recording);
  assert.equal(before.report.passed, false);
  assert.deepEqual(before.report.unrecorded.map(({ route_id }) => route_id), ["github:get:/items/{id}"]);

  fake.calls.length = 0;
  const { result, tape, lost } = await replayAll(produck(), FALLBACK, recording);
  assert.equal(result.report.passed, true, result.report.reasons.join());
  assert.deepEqual(result.report.unrecorded, []);
  assert.equal(lost.size, 0);
  // The number stays a number, in what is sent and in what is kept.
  assert.deepEqual(tape.at(-1)!.request.path_params, { id: 7 });
  assert.equal(fake.calls.length, 1);
});

test("a fallback that cannot be fetched is named, with the reason", async () => {
  const recording = await recorded(FALLBACK, 7);
  only("github", { status: 404, body: {} });
  const gone = await replayAll(produck(), FALLBACK, recording);
  assert.equal(gone.result.report.passed, false);
  assert.match(describe("x", gone.result, gone.lost), /not in the recording:\n- github:get:\/items\/\{id\}.*: answered 404/);
  const locked = await replayAll(produck(), FALLBACK.replace('"github"', '"locked"'), recording);
  assert.match([...locked.lost.values()].join(), /not authenticated/);
});

test("calls that never stop being new come to an end", async () => {
  const endless = `async (id) => {
    const today = await (${QUICK})(id);
    if (today.a === "BLOCK") return today;
    for (let i = 0; ; i++) await produck.call({ route_id: "osv:get:/items/{id}", path_params: { id: "n" + i } });
  }`;
  const { tape, lost } = await replayAll(produck(), endless, await recorded(endless, "a"));
  assert.equal(tape.length, 6);
  assert.match([...lost.values()].join(), /after 5 rounds/);
});

test("a workflow that asks for today replays on the day it was recorded", async () => {
  const daily = `async (id) => {
    const day = new Date().toISOString().slice(0, 10);
    const real = produck;
    const ask = (produck) => (${CAREFUL})(id);
    return { day, ...(await ask({ call: (request) => real.call({ ...request, query: { day } }) })) };
  }`;
  const recording = await recorded(daily, "a");
  const passes = await replay(daily, recording);
  assert.equal(passes.report.passed, true, passes.report.reasons.join());
  assert.deepEqual(passes.report.answer, recording.answer);
  await assert.rejects(replay(daily, { ...recording, at: "2020-01-01T00:00:00.000Z" }), /not in the recording/);
});

test("names, known answers and empty answers are checked", () => {
  for (const name of ["", ".", "../x", "a/b", "A", "a--b", "-a", "a\n", "a".repeat(65)]) assert.throws(() => folderOf(name));
  assert.ok(folderOf("npm-2").endsWith(join("workflows", "npm-2")));
  assert.ok(holds({ a: { b: 1 } }, { a: { b: 1, c: 2 }, d: 3 }));
  assert.ok(!holds({ a: 1 }, { a: 2 }));
  assert.ok(!holds({ toString: 1 }, {}));
  assert.ok(!holds(["x"], ["x", "y"]));
  assert.ok(saysSomething({ a: "unknown", b: false }));
  for (const nothing of [null, "unknown", {}, [], { a: "unknown" }]) assert.ok(!saysSomething(nothing));
  assert.deepEqual(unknowns({ a: "unknown", b: { c: ["ok", "unknown"] }, d: null }), ["a", "b.c.1"]);
  assert.deepEqual(unknowns("unknown"), ["the whole answer"]);
});

/** The MCP server, started in `folder`, with a real client. */
const connect = async (key: string) => {
  const client = new Client({ name: "test", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(root, "bin/mcp.ts")],
    cwd: folder,
    env: { PRODUCK_API_KEY: key, PRODUCK_BASE_URL: fake.url, WORKFLOWS_DIR: join(folder, "workflows") },
    stderr: "ignore",
  });
  await client.connect(transport);
  const use = async (name: string, args: Record<string, unknown>) => {
    const { content, isError } = await client.callTool({ name, arguments: args });
    return { text: (content as { text: string }[]).map(({ text }) => text).join("\n"), isError: isError ?? false };
  };
  return { client, use };
};
/** Runs one of the commands in `folder`. */
const command = async (file: string, args: string[], env = {}) => {
  const child = fork(join(root, "bin", file), args, {
    cwd: folder,
    env: { WORKFLOWS_DIR: join(folder, "workflows"), ...env } as unknown as NodeJS.ProcessEnv,
    silent: true,
  });
  let printed = "";
  for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (chunk) => (printed += chunk));
  const code = await new Promise((resolve) => child.on("close", resolve));
  return { code, printed };
};

test("the MCP server, driven over stdio by a real client", async () => {
  const { client, use } = await connect(KEY);
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.slice(0, 2), TOOLS);
    assert.deepEqual(tools.slice(2).map(({ name, inputSchema }) => [name, inputSchema.required]), [
      ["prove", ["name", "code"]],
      ["run", ["name"]],
    ]);
    assert.equal((await use("search", { code: "async () => 1" })).text, '{"result":1,"error":null,"logs":[],"latency_ms":1}');
    assert.equal((await use("execute", { code: "async () => 2" })).isError, false);
    assert.deepEqual(fake.seen.slice(-2), ["search", "execute"]);
    const threw = await use("execute", { code: 'async () => { throw new Error("boom"); }' });
    assert.equal(threw.isError, true);
    assert.match(threw.text, /^\{"result":null,"error":"boom"[^\n]*\nThe code failed: boom \(code\)\nFix the code/);
    assert.match((await use("execute", {})).text, /arguments do not fit/);

    const quick = await use("prove", { name: "severe-items", code: QUICK, input: "a", expect: { a: "BLOCK" } });
    assert.equal(quick.isError, false);
    assert.match(quick.text, /^severe-items: NOT PASSED/);
    assert.match(quick.text, /right \d+ \([\d.]+%\), refused \d+ .*, lied \d+/);
    assert.match(quick.text, /Call 1 of 1, osv:get:\/items\/\{id\}.*: got 429/);
    assert.match(quick.text, /It answered: \{"a":"ok"\}/);
    // In the order Produck's search gave them.
    assert.match(
      quick.text,
      /- next to osv:get:\/items\/\{id\}: gitlab:.*needs a login.*\n- next to osv:.*: deps:get:\/items\/\{id\} \(severe items: Look up an item\): works without a login\n  Produck has learned: Include query\.version\./,
    );
    assert.match(quick.text, /Nothing was saved/);

    const wrong = await use("prove", { name: "severe-items", code: CAREFUL, input: "a", expect: { a: "ok" } });
    assert.equal(wrong.isError, true);
    assert.match(wrong.text, /already wrong/);
    assert.equal((await use("prove", { name: "../out", code: CAREFUL, input: "a" })).isError, true);
    assert.equal(existsSync(join(folder, "workflows/severe-items")), false);

    const careful = await use("prove", { name: "severe-items", code: CAREFUL, input: "a", expect: { a: "BLOCK" } });
    assert.match(careful.text, /^severe-items: PASSED[\s\S]*What this does not show/);
    const saved = join(folder, "workflows/severe-items");
    assert.deepEqual((await readdir(saved)).sort(), ["proven.js", "recording.json"]);
    for (const file of await readdir(saved)) assert.ok(!(await readFile(join(saved, file), "utf8")).includes(KEY));
    assert.match((await use("prove", { name: "severe-items", code: CAREFUL, input: "a" })).text, /already exists/);
  } finally {
    await client.close();
  }

  // The saved copy replays without a key or a network.
  const { code, printed } = await command("prove.ts", ["severe-items"]);
  assert.equal(code, 0, printed);
  assert.match(printed, /severe-items\/proven\.js: PASSED[\s\S]*recorded through Produck on 20/);

  const refused = await connect("wrong");
  try {
    assert.deepEqual((await refused.client.listTools()).tools.map(({ name }) => name), ["prove", "run"]);
    const { text, isError } = await refused.use("prove", { name: "other", code: CAREFUL, input: "a" });
    assert.equal(isError, true);
    assert.match(text, /401[\s\S]*PRODUCK_API_KEY/);
  } finally {
    await refused.client.close();
  }
});

test("a proven workflow runs live, and nothing else does", async () => {
  const { client, use } = await connect(KEY);
  const saved = join(folder, "workflows/two-sources");
  const env = { PRODUCK_API_KEY: KEY, PRODUCK_BASE_URL: fake.url };
  try {
    assert.match((await use("prove", { name: "two-sources", code: CAREFUL, input: "a" })).text, /PASSED/);

    const good = await use("run", { name: "two-sources", input: "b" });
    assert.equal(good.isError, false, good.text);
    assert.match(good.text, /answered: \{"b":"BLOCK"\}\nNothing in it is "unknown"\.\nInput: "b", not the one/);
    assert.match(good.text, /Services it called: osv \(1 call\), github \(1 call\)\.\nEvery reply on the way was good/);

    // A real bad moment on the way, and the two services disagree.
    const bad = [
      { status: 429, body: {} },
      { status: 200, body: '{"id":"a","sev', body_truncated: true },
    ];
    fake.service = ({ route_id, path_params }) =>
      route_id.startsWith("osv") ? bad.shift() : { status: 200, body: { ...path_params, severity: "LOW" } };
    const torn = await command("live.ts", ["two-sources"], env);
    assert.equal(torn.code, 0, torn.printed);
    assert.match(torn.printed, /could not tell \("unknown"\): a\nInput: "a", the one it was proven on/);
    assert.match(torn.printed, /really got on the way \(2\).*\n- osv:get.*: answered 429, then answered 200, but the body was cut off/);

    only("osv", { status: 500, body: {} });
    const down = await use("run", { name: "two-sources" });
    assert.equal(down.isError, true);
    assert.match(down.text, /gave no answer: half a reply[\s\S]*osv:get.*answered 500/);
    fake.service = undefined;

    const keyless = await command("live.ts", ["two-sources"], { ...env, PRODUCK_API_KEY: "" });
    assert.equal(keyless.code, 1);
    assert.match(keyless.printed, /PRODUCK_API_KEY is not set/);
    assert.match((await command("live.ts", ["two-sources", "oops"], env)).printed, /input is not JSON/);

    fake.seen.length = 0;
    assert.match((await use("run", { name: "nobody" })).text, /no proven workflow called nobody/);
    await writeFile(join(saved, "proven.js"), QUICK);
    const changed = await use("run", { name: "two-sources" });
    assert.equal(changed.isError, true);
    assert.match(changed.text, /not the code that was proven/);
    assert.equal(fake.seen.length, 0);
  } finally {
    await client.close();
  }
});

test("an example is saved with the calls its quick version needs too", async (t) => {
  process.env.WORKFLOWS_DIR = join(folder, "workflows");
  t.after(() => delete process.env.WORKFLOWS_DIR);
  const example = join(folder, "workflows/example");
  await mkdir(example, { recursive: true });
  await writeFile(join(example, "proven.js"), CAREFUL.replaceAll('"osv"', '"github"'));
  await writeFile(join(example, "quick.js"), QUICK);
  const { quick, proven } = await recordExample(produck(), "example", "a", { a: "BLOCK" });
  assert.match(proven, /^example\/proven\.js: PASSED/);
  assert.match(quick, /^example\/quick\.js: NOT PASSED/);
  const { tape } = JSON.parse(await readFile(join(example, "recording.json"), "utf8"));
  assert.deepEqual(tape.map(({ request }: { request: Request }) => request.route_id.split(":")[0]), ["github", "osv"]);
  assert.equal((await command("prove.ts", ["example"])).code, 0);
  const env = { PRODUCK_API_KEY: KEY, PRODUCK_BASE_URL: fake.url };
  assert.equal((await command("live.ts", ["example"], env)).code, 0);

  await writeFile(join(example, "proven.js"), QUICK);
  await assert.rejects(recordExample(produck(), "example", "a"), /NOT PASSED[\s\S]*Nothing was saved/);
});

test("a run that Produck stops says so", async () => {
  fake.gate = (what, response) =>
    what === "execute" &&
    fail(response, 200, { "Content-Type": "application/json" }, JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      result: { content: [], structuredContent: { result: null, error: "Execution timed out" }, isError: true },
    }));
  await assert.rejects(live(produck(), QUICK, "a", false), (error) => /15 seconds \(timed-out\)\nMake fewer calls/.test(explain(error)));
});

test("a proof that skipped some pairs says so, passed or not", async () => {
  const { report } = await replay(CAREFUL, await recorded(CAREFUL, "a"));
  const text = describe("x", { report: { ...report, capped: true } });
  assert.match(text, /^x: PASSED \(not every pair of bad replies was tried\)/);
  assert.match(text, /it stopped after \d+/);
});
