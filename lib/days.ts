/**
 * The engine. It takes one good recording of a workflow and replays the workflow through every bad
 * day it can build from that recording. It has no dependencies, so Node and the browser both run it.
 */
export interface Request {
  /** Produck's name for a route, like osv:post:/v1/query. */
  route_id: string;
  path_params?: Record<string, string | number>;
  query?: Record<string, unknown>;
  headers?: Record<string, string>;
  body?: unknown;
}
export interface Reply {
  status: number;
  body: unknown;
  /** Produck cuts very large replies off. The body is then a piece of text, and the status still 200. */
  body_truncated?: boolean;
}
export type Tape = { request: Request; reply: Reply }[];
/** What the code finds around it. Replays bring their own clock and dice, so every replay goes the same way. */
export interface Tools {
  produck: Record<"call" | "search" | "getRoute", (request: never) => Promise<unknown>>;
  Date?: DateConstructor;
  Math?: Math;
  setTimeout?: (run: () => void, ms?: number) => unknown;
  clearTimeout?: (id: unknown) => void;
}
export type Workflow = (tools: Tools, input: unknown) => Promise<unknown>;

export const KINDS = ["limited", "timeout", "empty", "nothing", "cut", "missing", "truncated"] as const;
export type Kind = (typeof KINDS)[number];
/**
 * `at`: a brief fault that hits one attempt.
 * `same`: a bad reply that got stuck, for example in a cache. It hits every call identical to that one.
 * `provider`: an outage. It hits every call to one provider.
 */
export type Fault = { at: number; kind: Kind } | { same: number; kind: Kind } | { provider: string; kind: Kind };

/** right: same answer as the good run. refused: said it could not tell. lied: another answer, no error. */
export type Outcome = "right" | "refused" | "lied" | "strayed";
export interface Day {
  faults: Fault[];
  outcome: Outcome;
}
export interface Step {
  request: Request;
  reply?: Reply;
  fault?: Kind;
  error?: string;
}
export interface Run {
  steps: Step[];
  output?: unknown;
  error?: string;
  strayed: boolean;
}
export interface Report {
  answer: unknown;
  steps: Step[];
  brief: Day[];
  lasting: Day[];
  double: Day[];
  /** True when the double faults were too many to try them all. */
  capped: boolean;
  passed: boolean;
  /** Calls it made only on bad days, so nobody recorded them. Add them to the tape and prove again. */
  unrecorded: Request[];
  /** Why it did not pass, worst first. */
  reasons: string[];
  /** The smallest bad day that makes it lie. */
  smallest?: Day;
}

const MAX_ATTEMPTS = 400;
const STOPPED = `Stopped after ${MAX_ATTEMPTS} calls`;
const TIMEOUT_MS = 10_000;
const MAX_DOUBLE = 20_000;
/** A workflow that says "unknown" at every hiccup never lies, and is no use to anyone either. */
const MAX_REFUSED = 0.5;

const keyOf = (r: Request) => JSON.stringify([r.route_id, r.path_params ?? {}, r.query ?? {}, r.headers ?? {}, r.body ?? null]);

export const providerOf = (request: Request) => String(request.route_id).split(":")[0];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Gives each run its own copy to change. Much quicker than parsing, because the text inside is shared. */
function copy(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copy);
  if (!isObject(value)) return value;
  const made = { ...value };
  for (const key in made) if (typeof made[key] === "object") made[key] = copy(made[key]);
  return made;
}

/**
 * Some replies carry another service's JSON as text, for example a page read through a scraper. This changes the
 * data in there. Text that stays the same in meaning comes back as it was, spaces included.
 */
function inText(text: string, change: (value: unknown) => unknown): string {
  const inner = jsonIn(text);
  if (inner === undefined) return text;
  const changed = JSON.stringify(change(inner));
  return changed === JSON.stringify(inner) ? text : changed;
}
function jsonIn(value: unknown): unknown {
  if (typeof value !== "string" || !/^\s*[[{]/.test(value)) return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}
const carriesJson = (value: unknown): boolean =>
  jsonIn(value) !== undefined || (typeof value === "object" && value !== null && Object.values(value).some(carriesJson));

/** The polite answer of a service that found nothing: every list is empty and every total says 0. */
function findNothing(value: unknown, key = ""): unknown {
  if (Array.isArray(value)) return [];
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, findNothing(v, k)]));
  if (typeof value === "string") return inText(value, findNothing);
  return typeof value === "number" && /total|count/i.test(key) ? 0 : value;
}

/** Keeps only the first item of every list, like a page that never finished loading. */
function cut(value: unknown): unknown {
  if (Array.isArray(value)) return value.slice(0, 1).map(cut);
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cut(v)]));
  return typeof value === "string" ? inText(value, cut) : value;
}

/** Drops the field holding the most data, which is the one a workflow is most likely to need. */
function dropLargest(body: unknown): unknown {
  if (typeof body === "string") return inText(body, dropLargest);
  if (!isObject(body)) return body;
  const size = (key: string) => JSON.stringify(body[key])?.length ?? 0;
  const [largest] = Object.keys(body).sort((a, b) => size(b) - size(a));
  // The wrapping around someone else's JSON is not the data, so look inside it.
  if (carriesJson(body[largest])) return { ...body, [largest]: dropLargest(body[largest]) };
  return Object.fromEntries(Object.entries(body).filter(([key]) => key !== largest));
}

/** The reply after a fault, or undefined for a timeout, which has no reply. */
function spoil({ status, body, body_truncated }: Reply, kind: Kind): Reply | undefined {
  // Already cut off for real, so there is no list or field left to take away.
  if (body_truncated && ["cut", "missing", "nothing", "truncated"].includes(kind)) return { status, body, body_truncated };
  switch (kind) {
    case "limited":
      return { status: 429, body: { message: "Too many requests" } };
    case "timeout":
      return undefined;
    case "empty":
      return { status, body: Array.isArray(body) ? [] : {} };
    case "nothing":
      return { status, body: findNothing(body) };
    case "cut":
      return { status, body: cut(body) };
    case "missing":
      return { status, body: dropLargest(body) };
    case "truncated": {
      const text = JSON.stringify(body) ?? "";
      return { status, body: text.slice(0, text.length / 2), body_truncated: true };
    }
  }
}

/** Turns code written for Produck's execute into something we can run. It gets the input as its argument. */
export function compile(code: string): Workflow {
  const names = ["produck", "Date", "Math", "setTimeout", "clearTimeout", "setInterval", "fetch"];
  const make = new Function(...names, `"use strict"; return (${code.trim().replace(/;$/, "")}\n)`);
  return async (tools, input) =>
    make(
      tools.produck,
      tools.Date ?? Date,
      tools.Math ?? Math,
      tools.setTimeout ?? setTimeout,
      tools.clearTimeout ?? clearTimeout,
    )(input);
}

/** Runs something once every reply on its way has landed. Taken now, before child.ts takes things away. */
const soon: (run: () => void) => void =
  (globalThis as { setImmediate?: (run: () => void) => void }).setImmediate ??
  ((run) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => (port1.close(), run());
    port2.postMessage(0);
  });

export class Player {
  private replies = new Map<string, Reply>();
  private spoiled = new Map<string, { reply?: Reply; text?: string }>();
  /** The good run's requests, which `same` faults point at. */
  private requests: string[] = [];
  private workflow: Workflow;
  private input: unknown;
  private start: number;
  private kinds = new Map<string, Kind[]>();
  readonly unrecorded = new Map<string, Request>();

  /** `start` is when the recording was made, so that "today" stays the day it was. */
  constructor(workflow: Workflow, tape: Tape, input: unknown, start = Date.now()) {
    this.workflow = workflow;
    this.input = input;
    this.start = start;
    for (const { request, reply } of tape) {
      const key = keyOf(request);
      // Left out when false, or an untouched reply would look like a changed one.
      if (!this.replies.has(key)) this.replies.set(key, { ...reply, body_truncated: reply.body_truncated || undefined });
    }
  }

  /** The faults worth trying on these calls: the ones that change a reply, each different reply once. */
  kindsFor(...requests: Request[]): Kind[] {
    const keys = requests.map(keyOf).filter((key) => this.replies.has(key));
    const id = keys.join();
    let kinds = this.kinds.get(id);
    if (!kinds) {
      const text = (kind?: Kind) => JSON.stringify(keys.map((key) => this.replyTo(key, kind).text ?? null));
      const seen = new Set([text()]);
      kinds = KINDS.filter((kind) => !seen.has(text(kind)) && seen.add(text(kind)));
      this.kinds.set(id, kinds);
    }
    return kinds;
  }

  private replyTo(key: string, kind?: Kind) {
    const id = `${kind} ${key}`;
    let made = this.spoiled.get(id);
    if (!made) {
      const good = this.replies.get(key)!;
      const reply = kind ? spoil(good, kind) : good;
      this.spoiled.set(id, (made = { reply, text: reply && JSON.stringify(reply) }));
    }
    return made;
  }

  /** `pace` is how many milliseconds a call takes on the run's own clock. */
  async run(faults: Fault[] = [], pace = 100): Promise<Run> {
    // `same` faults point at the good run, so there has to have been one.
    if (!this.requests.length && faults.some((f) => "same" in f)) await this.run();
    const steps: Step[] = [];
    let strayed = false;
    let now = this.start;
    let seed = pace;
    // Not a proxy of Date itself: child.ts freezes that, and a frozen `now` cannot be stood in for.
    const clock = new Proxy(function () {} as unknown as DateConstructor, {
      construct: (_, args) => new Date(...((args.length ? args : [now]) as [number])),
      apply: () => new Date(now).toString(),
      get: (_, key) => (key === "now" ? () => now : Reflect.get(Date, key)),
    });
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // Timers go off in order as soon as nothing else is left to do, so a day of waiting takes no time.
    let timers: { due: number; run: () => void }[] = [];
    const ring = () => {
      const next = timers.reduce((a, b) => (b.due < a.due ? b : a), timers[0]);
      if (!next) return;
      timers = timers.filter((timer) => timer !== next);
      now = Math.max(now, next.due);
      if (timers.length) soon(ring);
      next.run();
    };
    const setTimer = (run: () => void, ms = 0) => {
      const timer = { due: now + (Number(ms) || 0), run };
      if (timers.push(timer) === 1) soon(ring);
      return timer;
    };
    const notHere = async () => {
      throw new Error("Only produck.call can be replayed. Look routes up beforehand and write their route_id in the code");
    };
    let stop!: (error: Error) => void;
    const stopped = new Promise<never>((_, reject) => (stop = reject));
    const call = async (request: Request): Promise<Reply> => {
      const at = steps.length;
      if (at >= MAX_ATTEMPTS) {
        // A loop that catches every error would catch this one too and never end, so leave it waiting.
        stop(new Error(STOPPED));
        return new Promise(() => {});
      }
      const key = keyOf(request);
      const step: Step = { request: copy(request) as Request };
      steps.push(step);
      if (!faults.length) this.requests[at] = key;
      if (!this.replies.has(key)) {
        strayed = true;
        this.unrecorded.set(key, step.request);
        throw new Error((step.error = "This call is not in the recording"));
      }
      step.fault = faults.find((f) =>
        "at" in f ? f.at === at : "same" in f ? this.requests[f.same] === key : f.provider === providerOf(request),
      )?.kind;
      const { reply } = this.replyTo(key, step.fault);
      now += reply ? pace : TIMEOUT_MS;
      step.reply = reply;
      if (!reply) throw new Error((step.error = "The call timed out"));
      return {
        route_id: request.route_id,
        headers: { "content-type": "application/json" },
        body_truncated: false,
        validation_warnings: [],
        ...(copy(reply) as Reply),
      } as Reply;
    };
    try {
      const output = await Promise.race([
        this.workflow(
          {
            produck: { call, search: notHere, getRoute: notHere },
            Date: clock,
            Math: Object.create(Math, { random: { value: random } }),
            setTimeout: setTimer,
            clearTimeout: (id) => void (timers = timers.filter((timer) => timer !== id)),
          },
          structuredClone(this.input),
        ),
        stopped,
      ]);
      // Calls it left running can still add steps, so hand over a copy.
      return { steps: [...steps], output: output === undefined ? null : JSON.parse(JSON.stringify(output)), strayed };
    } catch (error) {
      return { steps: [...steps], error: error instanceof Error ? error.message : String(error), strayed };
    } finally {
      timers = [];
    }
  }
}

/** Compares an answer with the good one. "unknown" anywhere in it is an honest gap, not a lie. */
function compare(good: unknown, given: unknown): "right" | "refused" | "lied" {
  if (given === "unknown" && good !== "unknown") return "refused";
  if (Array.isArray(good) || isObject(good)) {
    if (Array.isArray(good) !== Array.isArray(given) || typeof given !== "object" || given === null) return "lied";
    const [a, b] = [good, given] as Record<string, unknown>[];
    const parts = [...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) =>
      k in a && k in b ? compare(a[k], b[k]) : "lied",
    );
    return parts.includes("lied") ? "lied" : parts.includes("refused") ? "refused" : "right";
  }
  return Object.is(good, given) ? "right" : "lied";
}

function judge(good: unknown, run: Run): Outcome {
  if (run.strayed) return "strayed";
  return run.error !== undefined ? "refused" : compare(good, run.output);
}

export const count = (days: Day[], outcome: Outcome) => days.filter((day) => day.outcome === outcome).length;

/**
 * Replays the workflow through every bad day. `onDay` hears about each one as it ends.
 * Throws when the good run itself cannot be trusted.
 */
export async function prove(
  workflow: Workflow,
  tape: Tape,
  input: unknown,
  onDay?: (group: "brief" | "lasting" | "double", day: Day) => void,
  start?: number,
): Promise<Report> {
  const player = new Player(workflow, tape, input, start);
  const good = await player.run();
  if (good.error !== undefined) throw new Error(`The workflow fails on its own recording: ${good.error}`);
  if (!good.steps.length) throw new Error("The workflow makes no calls, so there is nothing to test");
  const failed = good.steps.find((step) => !step.reply || step.reply.status >= 400);
  if (failed)
    throw new Error(
      `The recording is not a good run: ${failed.request.route_id} ` +
        (failed.reply ? `answered ${failed.reply.status}` : "was never recorded"),
    );
  if (good.output === null || good.output === "unknown")
    throw new Error("The workflow gives no answer even on a good day, so there is nothing to compare");
  const slower = await player.run([], 250);
  if (slower.error !== undefined || compare(good.output, slower.output) !== "right")
    throw new Error("The answer changes with time or chance. Leave those parts out of it, so that days can be compared");

  const days = { brief: [] as Day[], lasting: [] as Day[], double: [] as Day[] };
  let endless = 0;
  const live = async (group: keyof typeof days, faults: Fault[]) => {
    const run = await player.run(faults);
    const day = { faults, outcome: judge(good.output, run) };
    days[group].push(day);
    onDay?.(group, day);
    if (run.error === STOPPED) endless++;
    return run;
  };

  const firsts: { fault: Fault; at: number; requests: Request[] }[] = [];
  for (const [at, { request }] of good.steps.entries())
    for (const kind of player.kindsFor(request)) {
      const { steps } = await live("brief", [{ at, kind }]);
      firsts.push({ fault: { at, kind }, at, requests: steps.map((step) => step.request) });
    }

  const seen = new Set<string>();
  for (const [same, { request }] of good.steps.entries()) {
    if (seen.has(keyOf(request))) continue;
    seen.add(keyOf(request));
    for (const kind of player.kindsFor(request)) await live("lasting", [{ same, kind }]);
  }
  const requests = good.steps.map((step) => step.request);
  for (const provider of new Set(requests.map(providerOf)))
    for (const kind of player.kindsFor(...requests.filter((request) => providerOf(request) === provider)))
      await live("lasting", [{ provider, kind }]);

  // With no data at all, even the right answer is only a lucky default.
  let guesses = false;
  for (const kind of ["limited", "timeout"] as const) {
    const run = await player.run(tape.map(({ request }) => ({ provider: providerOf(request), kind })));
    if (run.error === undefined && compare(good.output, run.output) !== "refused") guesses = true;
  }

  // The second fault can hit any later attempt, including retries that only the first one causes.
  let capped = false;
  for (const { fault, at, requests } of firsts)
    for (let next = at + 1; next < requests.length && !capped; next++)
      for (const kind of player.kindsFor(requests[next])) {
        if (days.double.length < MAX_DOUBLE) await live("double", [fault, { at: next, kind }]);
        else capped = true;
      }

  const { brief, lasting, double } = days;
  const reasons: string[] = [];
  const [briefLies, lastingLies, doubleLies] = [brief, lasting, double].map((days) => count(days, "lied"));
  const refused = count(brief, "refused") / brief.length;
  const strayed = count([...brief, ...lasting, ...double], "strayed");
  if (briefLies) reasons.push(`One bad reply is enough to make it lie (${briefLies} of ${brief.length} ways).`);
  if (lastingLies) reasons.push(`It lies when a bad reply keeps coming back (${lastingLies} of ${lasting.length} ways).`);
  if (doubleLies) reasons.push(`Two bad replies together make it lie (${doubleLies} of ${double.length} ways).`);
  if (guesses) reasons.push("It still gives an answer when every provider is down.");
  if (endless) reasons.push(`On ${endless} bad days it was still asking after ${MAX_ATTEMPTS} calls.`);
  if (strayed) reasons.push(`On ${strayed} bad days it asked for data that was never recorded.`);
  if (refused > MAX_REFUSED)
    reasons.push(`One bad reply leaves some or all of the answer unknown ${Math.round(refused * 100)}% of the time. The limit is ${MAX_REFUSED * 100}%.`);

  return {
    answer: good.output,
    steps: good.steps,
    ...days,
    capped,
    unrecorded: [...player.unrecorded.values()],
    passed: !reasons.length,
    reasons,
    smallest: [...brief, ...lasting, ...double].find((day) => day.outcome === "lied"),
  };
}
