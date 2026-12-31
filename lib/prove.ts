/** `prove`: record, compare with known answers, replay, and save only a pass. And `run`, which uses what was saved. */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { access, constants, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Replay } from "./child.ts";
import { providerOf } from "./days.ts";
import { messageOf, type Produck, ProduckError } from "./produck.ts";
import { callLines, isBad, type Limits, live, record, type Recording, replay, replayAll, short } from "./record.ts";
import { describe } from "./report.ts";

/** In the repo, wherever an agent starts the server from, so that the examples are there and proofs stay together. */
const home = () => resolve(process.env.WORKFLOWS_DIR || join(import.meta.dirname, "../workflows"));

/** Where a workflow lives. The name becomes a path, so only plain lower-case words get through. */
export function folderOf(name: string): string {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64)
    throw new Error("The name must be lower-case letters, digits and single dashes, 64 at most, like npm-advisories");
  return join(home(), name);
}

/** True when everything in `expected` is also in `answer`. Lists must match in full. */
export function holds(expected: unknown, answer: unknown): boolean {
  if (typeof expected !== "object" || expected === null || Array.isArray(expected))
    return isDeepStrictEqual(expected, answer);
  if (typeof answer !== "object" || answer === null || Array.isArray(answer)) return false;
  return Object.entries(expected).every(
    ([key, value]) => Object.hasOwn(answer, key) && holds(value, (answer as Record<string, unknown>)[key]),
  );
}

/** An answer of only "unknown", null or nothing would pass every bad day by saying nothing. */
export const saysSomething = (answer: unknown): boolean =>
  typeof answer === "object" && answer !== null
    ? Object.values(answer).some(saysSomething)
    : answer !== "unknown" && answer !== null;

interface Candidate {
  routeId: string;
  summary: string | null;
  auth_status: "public" | "ready" | "instant" | "connect_required";
  learned_quirks?: { rule: string }[];
}
const LOGIN = {
  public: "works without a login",
  instant: "works without a login of your own",
  ready: "already connected",
};

/** Asks Produck who else does the job, for each route whose lasting trouble makes the workflow lie. */
export async function others(produck: Produck, name: string, { report }: Replay, signal?: AbortSignal) {
  const used = report.steps.map(({ request }) => request);
  const lies = report.lasting.filter((day) => day.outcome === "lied").map((day) => day.faults[0]);
  const weak = new Set(
    used
      .filter((request, i) =>
        lies.some((fault) => ("provider" in fault ? fault.provider === providerOf(request) : "same" in fault && fault.same === i)),
      )
      .map(({ route_id }) => route_id),
  );
  if (!weak.size) return "";
  const advice = `Trying again cannot fix a bad reply that keeps coming back. Check ${[...weak].join(" and ")} against a second service, and answer "unknown" when they disagree.`;
  // Each route's own summary says what the job is better than the workflow's name alone does.
  const look = `async () => {
    const found = await Promise.all(${JSON.stringify([...weak])}.map(async (route) => {
      const { summary } = await produck.getRoute(route);
      const query = ${JSON.stringify(name.replaceAll("-", " "))} + (summary ? ": " + summary : "");
      const { providers } = await produck.search(query);
      return Promise.all(providers
        .filter(({ id }) => !${JSON.stringify([...new Set(used.map(providerOf))])}.includes(id))
        .slice(0, 3)
        .map(async ({ id }) => {
          // The best match, even if it needs a login. A worse route that is open would only mislead.
          return (await produck.search(query, { provider: id })).candidates[0];
        }));
    }));
    return found.map((candidates) => candidates.filter(Boolean).map(({ routeId, summary, auth_status, learned_quirks }) =>
      ({ routeId, summary, auth_status, learned_quirks })));
  }`;
  try {
    const found = await produck.result<Candidate[][]>("search", look, signal);
    // In Produck's own order, best match first.
    const open = (candidate: Candidate) => candidate.auth_status !== "connect_required";
    const closed = [...new Set(found.flat().filter((one) => !open(one)).map(({ routeId }) => routeId))];
    const best = found.flatMap((candidates, i) =>
      candidates.filter(open).map(({ routeId, summary, auth_status, learned_quirks = [] }) => {
        const quirks = learned_quirks.slice(0, 3).map(({ rule }) => `\n  Produck has learned: ${rule}`);
        return `- next to ${[...weak][i]}: ${routeId}${summary ? ` (${summary})` : ""}: ${LOGIN[auth_status as keyof typeof LOGIN] ?? auth_status}${quirks.join("")}`;
      }),
    );
    return [
      advice,
      best.length
        ? `The closest other routes in Produck's search. They may do something else, so check that they fit:\n${best.join("\n")}`
        : "Produck's search found no other service for this that works without a login.",
      ...(closed.length ? [`These need a login, which the person connects in Produck first: ${closed.join(", ")}`] : []),
      ...(used.some((request) => providerOf(request) === "firecrawl")
        ? []
        : ["firecrawl:post:/scrape also works without a login and reads any public page or JSON API, so a service that Produck does not list can be the second one."]),
    ].join("\n");
  } catch (error) {
    signal?.throwIfAborted();
    return `${advice}\nLooking for one failed: ${messageOf(error)}`;
  }
}

/** `hash` is that of the code that passed. */
interface Saved extends Recording {
  via: "produck";
  hash: string;
}

const hashOf = (code: string) => createHash("sha256").update(code).digest("hex");
const saveRecording = (folder: string, code: string, { at, input, tape }: Recording) =>
  writeFile(join(folder, "recording.json"), JSON.stringify({ via: "produck", at, hash: hashOf(code), input, tape } satisfies Saved));
const readSaved = async (folder: string) =>
  JSON.parse(await readFile(join(folder, "recording.json"), "utf8")) as Saved;

export interface Attempt {
  name: string;
  code: string;
  input?: unknown;
  expect?: unknown;
}

/** A good run to test against. Throws, with a reason to show, when it proves nothing. */
async function recordKnown(produck: Produck, { code, input = null, expect }: Omit<Attempt, "name">, signal?: AbortSignal) {
  const { answer, ...recording } = await record(produck, code, input, signal);
  if (!saysSomething(answer))
    throw new Error(`The live run had nothing to say (${short(answer)}), so no bad day could show a lie. Try another input`);
  if (expect !== undefined && !holds(expect, answer))
    throw new Error(
      `The live run does not match the known answer, so the recording is already wrong.\n` +
        `Known: ${short(expect)}\nIt answered: ${short(answer)}`,
    );
  return { answer, recording: { ...recording, input } };
}

const LIMITS = `What this does not show: other inputs, three or more faults at once, wrong data that looks normal, faults inside plain text such as a news page, and changes the services make later. Cut-off replies do happen for real. The other faults were put in by us, not observed.`;

/** Tests one workflow. Throws, with a reason to show, when it could not be tested at all. */
export async function proveLive(
  produck: Produck,
  attempt: Attempt,
  limits: Limits = {},
): Promise<{ passed: boolean; text: string }> {
  const { name, expect } = attempt;
  const code = `${attempt.code.trim()}\n`;
  const folder = folderOf(name);
  if (existsSync(folder)) throw new Error(`${folder} already exists. Pick another name, or remove it first`);
  // Before the live runs, so that nobody waits for a proof that cannot be kept.
  try {
    await mkdir(home(), { recursive: true });
    await access(home(), constants.W_OK);
  } catch (error) {
    throw new Error(`${home()} cannot be written to, so nothing was tried. Set WORKFLOWS_DIR to another folder: ${messageOf(error)}`);
  }

  const { answer, recording } = await recordKnown(produck, attempt, limits.signal);
  const { result, tape, lost } = await replayAll(produck, code, recording, limits);
  if (!isDeepStrictEqual(result.report.answer, answer))
    throw new Error(
      `Replaying the recording gives another answer than the live run, so it depends on more than its input ` +
        `and the replies, such as the time.\nLive: ${short(answer)}\nReplayed: ${short(result.report.answer)}`,
    );

  const text = describe(name, result, lost);
  if (!result.report.passed)
    return {
      passed: false,
      text: [text, await others(produck, name, result, limits.signal), "Nothing was saved."].filter(Boolean).join("\n\n"),
    };

  limits.signal?.throwIfAborted();
  // Fails if someone else made the folder meanwhile, so nothing gets overwritten.
  await mkdir(folder);
  try {
    await writeFile(join(folder, "proven.js"), code);
    await saveRecording(folder, code, { ...recording, tape });
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
  const known = expect === undefined ? "\nNo known answer was given, so the good run itself could be wrong." : "";
  return { passed: true, text: `${text}\n\n${LIMITS}${known}\n\nSaved to ${folder}. Use run with the name ${name}.` };
}

/**
 * Records a shipped example: workflows/<id>/ with quick.js and proven.js in it. Writes recording.json, with the calls
 * both versions need on good and bad days, once proven.js has passed on it. Gives the text to show for each version.
 */
export async function recordExample(produck: Produck, id: string, input: unknown, expect?: unknown, limits: Limits = {}) {
  const folder = folderOf(id);
  const [quick, proven] = await Promise.all(
    ["quick.js", "proven.js"].map((file) => readFile(join(folder, file), "utf8")),
  );
  const { recording } = await recordKnown(produck, { code: proven, input, expect }, limits.signal);
  const own = await replayAll(produck, proven, recording, limits);
  const provenText = describe(`${id}/proven.js`, own.result, own.lost);
  if (!own.result.report.passed) throw new Error(`${provenText}\n\nNothing was saved.`);
  // The engine uses the first reply to each request, so what quick.js adds changes nothing for proven.js.
  const { tape } = await record(produck, quick, input, limits.signal);
  const both = await replayAll(produck, quick, { ...recording, tape: [...own.tape, ...tape] }, limits);
  await saveRecording(folder, proven, { ...recording, tape: both.tape });
  return { quick: describe(`${id}/quick.js`, both.result, both.lost), proven: provenText };
}

/** Replays a saved workflow offline. */
export async function proveSaved(id: string, version: "quick" | "proven") {
  const folder = folderOf(id);
  const recording = await readSaved(folder);
  const result = await replay(await readFile(join(folder, `${version}.js`), "utf8"), recording);
  return { at: recording.at, passed: result.report.passed, text: describe(`${id}/${version}.js`, result) };
}

/** Where an answer says "unknown", as paths like `lodash.risk`. */
export function unknowns(answer: unknown, path = ""): string[] {
  if (answer === "unknown") return [path || "the whole answer"];
  if (typeof answer !== "object" || answer === null) return [];
  return Object.entries(answer).flatMap(([key, value]) => unknowns(value, path ? `${path}.${key}` : key));
}

/** Runs a saved workflow once, live. Throws, with a reason to show, when there is no answer. */
export async function runProven(produck: Produck, name: string, input: unknown, signal?: AbortSignal): Promise<string> {
  const folder = folderOf(name);
  if (!existsSync(join(folder, "proven.js")))
    throw new Error(`There is no proven workflow called ${name} in ${home()}. Prove it first`);
  const code = await readFile(join(folder, "proven.js"), "utf8");
  const saved = await readSaved(folder);
  // This catches edits, not cheats: whoever can change the code can change the hash too.
  if (saved.hash !== hashOf(code))
    throw new Error(`${name}/proven.js is not the code that was proven, so it was not run. Put the old code back, or prove this code under a new name`);

  const used = input === undefined ? saved.input : input;
  const { answer, error, calls } = await live(produck, code, used, false, signal);
  const services = Object.entries(Object.groupBy(calls, ({ request }) => providerOf(request)));
  const bad = calls.filter(isBad);
  const same = isDeepStrictEqual(used, saved.input);
  const context = [
    `Input: ${short(used)}, ${same ? "the one it was proven on." : "not the one it was proven on. The proof covers how the code takes bad replies: right or \"unknown\", never wrong. It does not cover this input."}`,
    `Services it called: ${services.map(([id, made]) => `${id} (${made!.length} ${made!.length === 1 ? "call" : "calls"})`).join(", ") || "none"}.`,
    bad.length
      ? `Calls that really went wrong on the way (${bad.length}). Nobody put these in${error === undefined ? ", and the answer above is what the code gave after them" : ""}:${callLines(bad, 40)}`
      : "Every reply on the way was good.",
  ].join("\n");
  if (error !== undefined) throw new ProduckError(bad.length ? "unavailable" : "code", `${name} gave no answer: ${error}\n${context}`);
  const gaps = unknowns(answer);
  return [
    `${name} answered: ${JSON.stringify(answer)}`,
    gaps.length ? `It could not tell ("unknown"): ${gaps.join(", ")}` : `Nothing in it is "unknown".`,
    context,
  ].join("\n");
}
