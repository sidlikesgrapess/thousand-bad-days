import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, count, Player, prove, type Request, type Tape } from "../lib/days.ts";

const get = (provider: string): Request => ({ route_id: `${provider}:get:/` });
const tapeOf = (bodies: Record<string, unknown>): Tape =>
  Object.entries(bodies).map(([provider, body]) => ({ request: get(provider), reply: { status: 200, body } }));
const tape = tapeOf({ a: { list: [1, 2, 3], note: "x" } });

/** `get(provider)` in these small workflows is one call; `careful` also retries and refuses half a reply. */
const script = (body: string) =>
  compile(`async (input) => {
    const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
    const get = (provider) => produck.call({ route_id: provider + ":get:/" });
    const careful = async (provider) => {
      for (let i = 0; i < 3; i++) {
        const reply = await get(provider).catch(() => null);
        if (reply?.status === 200 && reply.body.list?.length === 3 && reply.body.note) return reply.body.list;
      }
      throw new Error("no good reply");
    };
    ${body}
  }`);

test("a careful workflow passes, a careless one lies, and a second proof says the same", async () => {
  const careful = await prove(script(`return (await careful("a")).length`), tape, null);
  assert.equal(careful.passed, true, careful.reasons.join());
  assert.equal(careful.answer, 3);
  assert.equal(count(careful.brief, "right"), 7);
  assert.equal(count(careful.lasting, "refused"), 14);

  const careless = () => prove(script(`return (await get("a")).body.list?.length ?? 0`), tape, null);
  const first = await careless();
  assert.equal(first.passed, false);
  assert.deepEqual(first.brief.map((day) => day.outcome), ["lied", "refused", "lied", "lied", "lied", "lied", "lied"]);
  assert.deepEqual(first.smallest, { faults: [{ at: 0, kind: "limited" }], outcome: "lied" });
  assert.deepEqual(await careless(), first);
});

test("a fault that leaves the reply as it was is not a day", async () => {
  const report = await prove(script(`return (await get("a")).status`), tapeOf({ a: {} }), null);
  assert.deepEqual(report.brief.map((day) => day.faults[0].kind), ["limited", "timeout", "truncated"]);
});

test("a lie that takes two bad replies fails the proof", async () => {
  const mirrors = script(`return (await careful("a").catch(() => careful("b")).catch(() => [])).length`);
  const twoTries = script(`
    for (const p of ["a", "b"]) {
      const reply = await get(p).catch(() => null);
      if (reply?.status === 200 && reply.body.list?.length === 3 && reply.body.note) return "BLOCK";
    }
    return "ok"`);
  const both = tapeOf({ a: { list: [1, 2, 3], note: "x" }, b: { list: [1, 2, 3], note: "x" } });
  const report = await prove(twoTries, both, null);
  assert.equal(count([...report.brief, ...report.lasting], "lied"), 0);
  assert.equal(count(report.double, "lied"), 49);
  assert.equal(report.passed, false);
  assert.match(report.reasons.join(), /Two bad replies/);
  assert.match((await prove(mirrors, both, null)).reasons.join(), /every provider is down/);
});

test("an answer that does not come from the replies fails the proof", async () => {
  const lucky = script(`await careful("a").catch(() => {}); return "ok"`);
  const report = await prove(lucky, tape, null);
  assert.equal(count(report.brief, "right"), report.brief.length);
  assert.deepEqual(report.reasons, ["It still gives an answer when every provider is down."]);
  await assert.rejects(prove(script(`await careful("a")`), tape, null), /gives no answer/);
  await assert.rejects(prove(script(`await careful("a"); return "unknown"`), tape, null), /gives no answer/);
});

test("a loop that catches everything still ends, and fails the proof", async () => {
  const report = await prove(
    script(`for (;;) try { return (await careful("a")).length } catch {}`),
    tape,
    null,
  );
  assert.equal(count(report.lasting, "refused"), report.lasting.length);
  assert.deepEqual(report.reasons, ["On 14 bad days it was still asking after 400 calls."]);
});

test("a loop with a deadline reaches it, and the lie after it is seen", async () => {
  // child.ts freezes the globals before it replays anything.
  Object.freeze(Date);
  const report = await prove(
    script(`
      const end = Date.now() + 30_000;
      while (Date.now() < end) {
        try { await careful("a"); return "BLOCK"; } catch { await sleep(1000); }
      }
      return "ok";`),
    tape,
    null,
  );
  assert.equal(count(report.lasting, "lied"), report.lasting.length);
});

test("chance plays out the same way every time, and an answer made of it is turned away", async () => {
  const dice = () => prove(script(`
    const reply = await get("a").catch(() => null);
    return reply?.body.list?.length === 3 || Math.random() < 0.5 ? "BLOCK" : "ok"`), tape, null);
  assert.deepEqual(await dice(), await dice());
  for (const part of ["new Date()", "Date.now()", "Math.random()"])
    await assert.rejects(prove(script(`await careful("a"); return { at: ${part} }`), tape, null), /time or chance/);
});

test("calls made side by side, and changes to a reply, do not leak into other days", async () => {
  const both = tapeOf({ a: { list: [1, 2, 3], note: "x" }, b: { list: [4, 5, 6], note: "y" } });
  const report = await prove(
    script(`
      const [a, b] = await Promise.all([careful("a"), careful("b")]);
      const answer = { nested: [a.length, b.reverse()] };
      a.length = b.length = 0;
      input.push(1);
      return { ...answer, input };`),
    both,
    [],
  );
  assert.equal(report.steps.length, 2);
  assert.equal(count(report.brief, "right"), 14);
  assert.equal(count(report.lasting, "refused"), 28);
  assert.equal(count(report.double, "lied"), 0);
});

test("calls still running after the answer are not counted", async () => {
  const both = tapeOf({ a: { list: [1, 2, 3], note: "x" }, b: {} });
  const report = await prove(
    script(`
      const late = async () => { for (let i = 0; i < 50; i++) await get("b").catch(() => {}); };
      return (await Promise.race([careful("a"), late()])).length;`),
    both,
    null,
  );
  assert.ok(report.steps.length < 20, `${report.steps.length} steps`);
  assert.equal(report.brief.at(-1)!.outcome, "right");
});

test("a stuck reply can be replayed on a new player", async () => {
  const run = await new Player(script(`return (await get("a")).status`), tape, null).run([{ same: 0, kind: "limited" }]);
  assert.equal(run.output, 429);
  assert.equal(run.steps[0].fault, "limited");
});

test("an honest gap is a refusal, and a gap next to a wrong value is still a lie", async () => {
  const two = (a: string, b: string) => script(`
    const reply = await get("a").catch(() => null);
    return reply?.body.list?.length === 3 ? { a: "BLOCK", b: ["ok"] } : { a: ${a}, b: [${b}] }`);
  assert.equal(count((await prove(two(`"unknown"`, `"ok"`), tape, null)).brief, "refused"), 7);
  assert.equal(count((await prove(two(`"unknown"`, `"BLOCK"`), tape, null)).brief, "lied"), 7);
  assert.equal(count((await prove(two("undefined", `"ok"`), tape, null)).brief, "lied"), 7);
});

test("a recording that is not a good run is turned away", async () => {
  const bad: Tape = [{ request: get("a"), reply: { status: 500, body: {} } }];
  await assert.rejects(prove(script(`return (await get("a")).status`), bad, null), /answered 500/);
  await assert.rejects(prove(script(`return get("b").catch(() => 1)`), tape, null), /never recorded/);
  await assert.rejects(prove(script(`return 1`), tape, null), /makes no calls/);
});

test("a service that politely finds nothing is a bad day, and equal bad replies count once", async () => {
  const found = tapeOf({ a: { total: 2, data: [1, 2], page: 7 } });
  const checked = script(`
    const { status, body } = await get("a");
    if (status !== 200 || !body.data || body.data.length !== body.total) throw new Error("half a reply");
    return body.total ? "APPROVE" : "REJECT";`);
  const report = await prove(checked, found, null);
  assert.deepEqual(report.smallest, { faults: [{ at: 0, kind: "nothing" }], outcome: "lied" });
  const { steps } = await new Player(checked, found, null).run(report.smallest!.faults);
  assert.deepEqual(steps[0].reply!.body, { total: 0, data: [], page: 7 });

  // With one field and one list, "empty" and "missing" are the same reply.
  const { brief } = await prove(checked, tapeOf({ a: { data: [], total: 0 } }), null);
  assert.deepEqual(brief.map((day) => day.faults[0].kind), ["limited", "timeout", "empty", "missing", "truncated"]);
  const one = await prove(script(`return (await get("a")).body.x?.[0] ?? null`), tapeOf({ a: { x: [1] } }), null);
  assert.deepEqual(one.brief.map((day) => day.faults[0].kind), ["limited", "timeout", "empty", "nothing", "truncated"]);
});

test("calls made only on bad days are handed back, and today stays the day of the recording", async () => {
  const fallback = script(`return (await careful("a").catch(() => careful("b"))).length`);
  const report = await prove(fallback, tape, null);
  assert.deepEqual(report.unrecorded, [get("b")]);
  assert.match(report.reasons.join(), /never recorded/);
  const then = Date.UTC(2026, 11, 30);
  const { output } = await new Player(script(`return new Date().getFullYear()`), tape, null, then).run();
  assert.equal(output, 2026);
});

test("a reply that Produck cut off is text with status 200, and a script that expects a list lies", async () => {
  const code = `const { body } = await get("a"); return (body.list || []).length ? "BLOCK" : "ok"`;
  const run = await new Player(script(code), tape, null).run([{ at: 0, kind: "truncated" }]);
  assert.equal(run.output, "ok");
  assert.equal(run.steps[0].reply!.status, 200);
  assert.equal(run.steps[0].reply!.body_truncated, true);
  assert.equal(typeof run.steps[0].reply!.body, "string");
});

test("timers wait for replies, go off in order and cost no real time", async () => {
  const began = performance.now();
  const { output } = await new Player(
    script(`
      const order = [];
      const late = (ms, name) => new Promise((done) => setTimeout(() => { order.push(name); done(name); }, ms));
      const first = await Promise.race([late(5000, "gave up"), careful("a").then(() => "reply")]);
      const never = setTimeout(() => order.push("never"), 1);
      clearTimeout(never);
      const from = Date.now();
      await Promise.all([late(60_000, "slow"), late(10, "quick")]);
      return { first, order, waited: Date.now() - from >= 60_000 };`),
    tape,
    null,
  ).run();
  assert.deepEqual(output, { first: "reply", order: ["quick", "gave up", "slow"], waited: true });
  assert.ok(performance.now() - began < 1000);
  const looks = script(`await produck.search("x"); return 1`);
  await assert.rejects(prove(looks, tape, null), /Only produck.call can be replayed/);
});

test("JSON that arrives as text inside a reply goes bad too", async () => {
  const page = { found: [1, 2], total: 2, name: "x" };
  const direct = `(await get("a")).body.found.length ? "BLOCK" : "ok"`;
  const asText = `JSON.parse((await get("a")).body.data.html).found.length ? "BLOCK" : "ok"`;
  const kinds = async (body: string, reply: unknown) => {
    const report = await prove(script(`return ${body}`), tapeOf({ a: reply }), null);
    return report.brief.filter((day) => day.outcome === "lied").map((day) => day.faults[0].kind);
  };
  assert.deepEqual(await kinds(direct, page), ["nothing"]);
  assert.deepEqual(await kinds(asText, { data: { html: JSON.stringify(page), size: 9 } }), ["nothing"]);

  // Only a real change counts: spaces, broken JSON and ordinary text are left alone.
  const faults = (html: string) => new Player(script(""), tapeOf({ a: { html } }), null).kindsFor(get("a"));
  assert.deepEqual(faults('{ "found": [] }'), ["limited", "timeout", "empty", "missing", "truncated"]);
  for (const html of ["{oops", "<p>[1, 2]</p>"])
    assert.deepEqual(faults(html), ["limited", "timeout", "empty", "truncated"], html);
});
