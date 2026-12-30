import assert from "node:assert/strict";
import { test } from "node:test";
import { agentSession, answerRows, cellSize, liars, opening, placeMarks, replyRows, requestText, share, shareOf, studyGroups } from "./show.ts";

test("a dropped field shows as gone, and answers put what differs first", () => {
  assert.deepEqual(replyRows({ id: "a", vulns: [1] }, { id: "a" }), [
    { field: "id", good: "a", given: "a", same: true },
    { field: "vulns", good: "[1]", given: "not there", same: false },
  ]);
  const [first] = answerRows({ a: "ok", b: { c: "BLOCK" } }, { a: "ok", b: { c: "ok" } });
  assert.deepEqual(first, { field: "b › c", good: "BLOCK", given: "ok", same: false });
});

test("a list that came back empty is one row", () => {
  assert.deepEqual(replyRows([1, 2], []), [{ field: "the whole reply", good: "[1,2]", given: "[]", same: false }]);
  assert.equal(replyRows({ id: 1, name: 2, size: 3 }, { message: "Too many requests" }).length, 1);
});

test("the path is filled in", () => {
  assert.equal(requestText({ route_id: "osv:get:/v/{id}", path_params: { id: "7" } }), "osv:get:/v/7");
  const path_params = { lat: 41.85, lon: 0 };
  assert.equal(requestText({ route_id: "nws:get:/p/{lat},{lon}", path_params }), "nws:get:/p/41.85,0");
});

test("every mark fits in its box, and none overlap", () => {
  for (const n of [1, 52, 855, 9018]) {
    const long = Array.from({ length: n }, (_, i) => i % 3 === 0);
    const size = cellSize(n + long.filter(Boolean).length, 800, 540);
    const columns = Math.floor(800 / size);
    const places = placeMarks(long, columns);
    assert.ok((places.at(-1)!.row + 1) * size <= 540);
    const taken = places.flatMap(({ column, row }, i) => (long[i] ? [`${column} ${row}`, `${column + 1} ${row}`] : [`${column} ${row}`]));
    assert.equal(new Set(taken).size, taken.length);
    assert.ok(places.every(({ column }, i) => column + (long[i] ? 2 : 1) <= columns));
  }
});

test("the agent's log must show a failed try, a pass and a live run", () => {
  const call = (tool: string, out: string, input = {}) => JSON.stringify({ tool, args: { input }, out });
  const failed = call("prove", "x: NOT PASSED\ngot an empty reply, {}\n- It answered: null\n- It should have answered: 1283, or");
  const passed = call("prove", "x: PASSED\n- One bad reply: 10 days. right\n- Two bad replies: 75 days. right");
  const live = call("run", "x answered: 5325\n", { amount: 5000, currency: "EUR" });
  assert.deepEqual(agentSession([failed, passed, live].join("\n")), {
    ...{ gave: "null", shouldBe: 1283, days: 85, answer: 5325 },
    input: { amount: 5000, currency: "EUR" },
  });
  assert.throws(() => agentSession([passed, passed, live].join("\n")));
  assert.throws(() => agentSession([failed, passed].join("\n")));
});

test("each studied script is counted once, by the least that makes it lie", () => {
  const days = (lied: number) => ({ right: 9, refused: 0, lied, strayed: 0 });
  const script = (file: string, brief: number, lasting: number, double: number, passed = false) => ({
    ...{ file, writer: "a", task: "b", calls: 1, passed, reasons: [] },
    ...{ brief: days(brief), lasting: days(lasting), double: days(double) },
  });
  const shy = { ...script("shy", 0, 0, 0), brief: { right: 9, refused: 10, lied: 0, strayed: 0 } };
  const scripts = [script("saved", 0, 0, 0, true), script("two", 0, 0, 1), script("one", 1, 1, 1), shy, script("stuck", 0, 1, 1)];
  const groups = studyGroups(scripts);
  assert.deepEqual(groups.map((group) => group.scripts.map(({ file }) => file)), [["one"], ["stuck"], ["two"], ["shy"], ["saved"]]);
  assert.match(groups[3].words, /unknown more than half the time/);
  assert.doesNotMatch(studyGroups([script("other", 0, 0, 0)])[0].words, /half/);
  assert.equal(studyGroups(scripts.slice(0, 1)).length, 1);
  assert.equal(liars(scripts), 3);
});

test("the opening keeps our script apart from the ones Claude wrote", () => {
  const run = (writer: string, answer: unknown) => ({ file: "x.js", writer, answer });
  const live = {
    checkedAt: "2026-12-30T20:00:00Z",
    package: "tensorflow==2.5.0",
    advisories: 487,
    advisoriesSource: "https://api.deps.dev/v3/x",
    results: [run("opus-1", { "tensorflow==2.5.0": "BLOCK" }), run("opus-2", null), run("plain script, written by us", { "tensorflow==2.5.0": "ok" })],
    proven: { answer: "BLOCK" },
  };
  const told = opening(live);
  assert.deepEqual([told.spec, told.source, told.date, told.ours.word], ["tensorflow 2.5.0", "deps.dev", "30 December 2026", "ok"]);
  assert.deepEqual(told.claude.map(({ writer, word }) => [writer, word]), [["Opus 1", "BLOCK"], ["Opus 2", "no answer"]]);
  assert.equal(told.claudeRight, 1);
  assert.throws(() => opening({ ...live, results: live.results.slice(0, 2) }));
  assert.deepEqual([share(0, 12), share(5, 12), share(12, 12)], ["None", "5", "All 12"]);
  assert.deepEqual([shareOf(0, 4), shareOf(3, 4), shareOf(4, 4)], ["None of the 4", "3 of the 4", "All 4"]);
});
