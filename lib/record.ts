/** Runs workflows: live inside Produck's execute to record or use them, and offline in a fenced process to replay them. */
import { fork } from "node:child_process";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Script } from "node:vm";
import type { FromChild, Job, Replay } from "./child.ts";
import type { Request, Tape } from "./days.ts";
import { MAX_CODE, messageOf, type Produck, ProduckError } from "./produck.ts";

const DEADLINE_MS = 120_000;
/** For the calls that only bad days lead to. */
const MAX_ROUNDS = 5;
const MAX_EXTRA = 25;
const CHILD = join(import.meta.dirname, "child.ts");

export interface Limits {
  signal?: AbortSignal;
  deadlineMs?: number;
}

/** `at` is when it was made, as ISO time. */
export interface Recording {
  at: string;
  input: unknown;
  tape: Tape;
}

/** Node flags for a process that may read these files and do nothing else outside itself. */
export const fence = (...files: string[]) => [
  "--permission",
  ...files.map((file) => `--allow-fs-read=${file}`),
  "--max-old-space-size=512",
];

export const short = (value: unknown, max = 600) => {
  const text = JSON.stringify(value) ?? "nothing";
  return text.length > max ? `${text.slice(0, max)}...` : text;
};

export const keyOf = (request: unknown) => JSON.stringify(request) ?? "nothing";

/** One call in a few words. It may not be a valid one. */
export function callText(request: unknown): string {
  const { route_id, ...args } = (request ?? {}) as Partial<Request>;
  return `${route_id} ${short(args, 200)}`;
}

/** One call made live. Without a status there was no reply, and `error` says why if it is known. */
export interface LiveCall {
  request: Request;
  status?: number;
  /** Only when recording, and only on the first good reply to each different request. */
  body?: unknown;
  body_truncated?: boolean;
  error?: string;
}
export interface LiveRun {
  answer?: unknown;
  /** Why the code stopped without an answer. */
  error?: string;
  calls: LiveCall[];
}

/**
 * Puts a workflow inside code that notes its calls. The workflow sees no name of ours except produck.
 * Bodies are copied before the workflow can change them.
 */
function wrap(code: string, input: unknown, recording: boolean): string {
  const text = code.trim().replace(/;$/, "");
  // Only a single expression fits between both kinds of brackets, so it cannot end our code early.
  // This reads the code. It does not run it.
  try {
    for (const both of [`(${text}\n)`, `[${text}\n]`]) new Script(`"use strict"; ${both}`);
  } catch (error) {
    throw new ProduckError("code", `The code is not one async arrow function: ${messageOf(error)}`);
  }
  const wrapped = `async () => (async (make, input) => {
  const calls = [], kept = new Set();
  const call = async (request) => {
    const made = { request: JSON.parse(JSON.stringify(request ?? null)) };
    calls.push(made);
    try {
      if (${recording} && /^[^:]*:(put|patch|delete):/i.test(request?.route_id))
        throw new Error("Not sent, because only workflows that read can be proven");
      const reply = await produck.call(request);
      made.status = reply.status;
      if (reply.body_truncated) made.body_truncated = true;
      if (reply.status === undefined)
        made.error = [reply.error, ...(reply.errors ?? []).map((e) => e.field + " " + e.problem)].join(": ");
      const key = JSON.stringify(made.request);
      if (${recording} && reply.status < 400 && !kept.has(key)) {
        kept.add(key);
        made.body = JSON.parse(JSON.stringify(reply.body ?? null));
      }
      return reply;
    } catch (error) {
      made.error = String(error?.message ?? error);
      throw error;
    }
  };
  try {
    return { answer: (await make({ ...produck, call })(input)) ?? null, calls };
  } catch (error) {
    return { error: String(error?.message ?? error), calls };
  }
})((produck) => { "use strict"; return (${text}
); }, ${JSON.stringify(input ?? null)})`;
  if (wrapped.length > MAX_CODE)
    throw new ProduckError(
      "code",
      `With its input and our recorder around it, the code is ${wrapped.length} characters long. Produck takes ${MAX_CODE}`,
    );
  return wrapped;
}

/** One live run inside Produck's execute. */
export const live = (produck: Produck, code: string, input: unknown, recording: boolean, signal?: AbortSignal) =>
  produck.result<LiveRun>("execute", wrap(code, input, recording), signal);

const isGood = ({ status }: LiveCall) => status !== undefined && status < 400;
export const isBad = (call: LiveCall) => !isGood(call) || call.body_truncated === true;

const cameBack = ({ status, body_truncated, error }: LiveCall) => {
  if (status === undefined) return error ?? "no reply yet when the run ended";
  return `answered ${status}${body_truncated ? ", but the body was cut off (body_truncated)" : ""}`;
};

/** One line for each different call, with what came back each time it was made. */
export function callLines(calls: LiveCall[], max: number): string {
  // The text is cut short, so two different calls can share it.
  const lines = Map.groupBy(calls, ({ request }) => keyOf(request));
  const all = [...lines.values()].map((same) => `\n- ${callText(same[0].request)}: ${same.map(cameBack).join(", then ")}`);
  return all.slice(0, max).join("") + (all.length > max ? `\n- and ${all.length - max} more` : "");
}

const tapeOf = (calls: LiveCall[]): Tape =>
  calls
    .filter((call) => "body" in call)
    // body_truncated is left out when false, or the engine would count untouched replies as changed ones.
    .map(({ request, status, body, body_truncated }) => ({ request, reply: { status: status!, body, body_truncated } }));

/** Records one good run. Runs it twice, because an answer that changes by itself cannot be tested. */
export async function record(produck: Produck, code: string, input: unknown, signal?: AbortSignal) {
  const good = async () => {
    const { answer, error, calls } = await live(produck, code, input, true, signal);
    const fine = new Set(calls.filter(isGood).map(({ request }) => keyOf(request)));
    const failed = calls.filter((c) => (c.status ?? c.error) !== undefined && !fine.has(keyOf(c.request)));
    if (error === undefined && !failed.length) return { answer, tape: tapeOf(calls) };
    const refused = failed.some(({ error }) => /^(route_not_found|preflight_failed)/.test(error ?? ""));
    const down = failed.some(({ status = 0 }) => status === 429 || status >= 500);
    throw new ProduckError(
      refused ? "request" : down ? "unavailable" : "code",
      `The live run was not a good one${error === undefined ? "" : `. The code stopped: ${error}`}` +
        (failed.length ? `. These calls failed:${callLines(failed, 5)}` : ""),
    );
  };
  const at = new Date().toISOString();
  const first = await good();
  const second = await good();
  if (!isDeepStrictEqual(first.answer, second.answer))
    throw new Error(
      `Two live runs gave different answers, so there is no steady answer to test against.\n` +
        `First: ${short(first.answer)}\nSecond: ${short(second.answer)}`,
    );
  return { ...first, at };
}

/** Runs every bad day offline, in a process of its own that cannot reach anything. */
export function replay(code: string, { at, input, tape }: Recording, limits: Limits = {}): Promise<Replay> {
  const { signal, deadlineMs = DEADLINE_MS } = limits;
  signal?.throwIfAborted();
  if (!process.allowedNodeEnvironmentFlags.has("--allow-net"))
    return Promise.reject(new Error(`This needs Node 25 or newer, because older ones cannot keep a workflow off the network. This is ${process.version}`));
  return new Promise((resolve, reject) => {
    const child = fork(CHILD, [], {
      execArgv: fence(CHILD, join(import.meta.dirname, "days.ts")),
      // The same clock everywhere, so that "today" does not change with the computer it is replayed on.
      env: { TZ: "UTC" } as unknown as NodeJS.ProcessEnv,
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    const end = (settle: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      child.kill("SIGKILL");
      settle();
    };
    const fail = (error: unknown) => end(() => reject(error));
    const cancel = () => fail(signal!.reason);
    const timer = setTimeout(
      () => fail(new Error(`The replay was stopped after ${deadlineMs / 1000} seconds`)),
      deadlineMs,
    );
    signal?.addEventListener("abort", cancel, { once: true });
    child.on("error", fail);
    child.on("exit", () => fail(new Error("The replay's process stopped by itself, perhaps out of memory")));
    child.on("message", (message: FromChild) =>
      "error" in message ? fail(new Error(message.error)) : end(() => resolve(message.result)),
    );
    child.send({ code, input, tape, start: Date.parse(at) } satisfies Job, () => {});
  });
}

/**
 * Some calls are made only on bad days, such as a fallback, so the good run never recorded them.
 * This replays, fetches those live, and replays again until none are left. `lost` says why some could not be had.
 */
export async function replayAll(produck: Produck, code: string, recording: Recording, limits: Limits = {}) {
  const tape = [...recording.tape];
  const lost = new Map<string, string>();
  let extra = 0;
  for (let round = 0; ; round++) {
    const result = await replay(code, { ...recording, tape }, limits);
    const wanted = result.report.unrecorded.filter((request) => !lost.has(keyOf(request)));
    const before = tape.length;
    const fetchOne = async (request: Request) => {
      try {
        if (round === MAX_ROUNDS) throw new Error(`not tried, because new calls kept coming after ${MAX_ROUNDS} rounds`);
        if (++extra > MAX_EXTRA) throw new Error(`not tried, because the limit is ${MAX_EXTRA} extra calls`);
        // Each in a run of its own, because one that needs a login spoils the whole run.
        const { calls } = await live(produck, "(request) => produck.call(request).then(() => 0)", request, true, limits.signal);
        if (!isGood(calls[0])) throw new Error(cameBack(calls[0]));
        tape.push(...tapeOf(calls));
      } catch (error) {
        limits.signal?.throwIfAborted();
        lost.set(keyOf(request), messageOf(error));
      }
    };
    await Promise.all(wanted.map(fetchOne));
    if (tape.length === before) return { result, tape, lost };
  }
}
