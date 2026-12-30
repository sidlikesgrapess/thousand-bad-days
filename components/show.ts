import type { Kind, Request } from "../lib/days.ts";
import type { Live, Study, Tally } from "./files.ts";

export interface Row {
  field: string;
  good: string;
  given: string;
  same: boolean;
}

export const number = (n: number) => n.toLocaleString("en");
export const dateOf = (at: string) => new Date(at).toLocaleDateString("en-GB", { dateStyle: "long", timeZone: "UTC" });
/** Turns a name made for files, like opus-1, into one for people. */
export const plain = (name: string) => (name[0].toUpperCase() + name.slice(1)).replaceAll("-", " ");

const GONE = "not there";
const isTree = (value: unknown): value is object => typeof value === "object" && value !== null;
const trim = (text: string, max = 72) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** Big values are described, not printed: their size is what a bad reply changes. */
function describe(value: unknown): string {
  if (value === undefined) return GONE;
  if (typeof value === "string")
    return value.length > 72 ? `${number(value.length)} characters of text: ${trim(value, 40)}` : value;
  const text = JSON.stringify(value);
  if (!isTree(value) || text.length <= 40) return trim(text);
  const n = Object.keys(value).length;
  const unit = Array.isArray(value) ? "item" : "field";
  return `${n} ${unit}${n === 1 ? "" : "s"}, ${number(text.length)} characters`;
}

const compare = (good: Map<string, unknown>, given: Map<string, unknown>): Row[] =>
  [...new Set([...good.keys(), ...given.keys()])].map((field) => ({
    field,
    good: describe(good.get(field)),
    given: describe(given.get(field)),
    same: JSON.stringify(good.get(field)) === JSON.stringify(given.get(field)),
  }));

const isRecord = (value: unknown): value is Record<string, unknown> => isTree(value) && !Array.isArray(value);

/** One row per top-level field, or one row in all when a big reply came back with nothing left of it. */
export function replyRows(good: unknown, given: unknown): Row[] {
  const byField = isRecord(good) && isRecord(given) && (Object.keys(good).length < 3 || Object.keys(given).some((key) => key in good));
  const fields = (body: unknown) => new Map(byField ? Object.entries(body as object) : [["the whole reply", body]]);
  return compare(fields(good), fields(given));
}

function leaves(value: unknown, path = "", found = new Map<string, unknown>()) {
  if (isTree(value) && Object.keys(value).length)
    for (const [key, part] of Object.entries(value)) leaves(part, path ? `${path} › ${key}` : key, found);
  else found.set(path || "answer", value);
  return found;
}

/** One row per single value in two answers, the ones that differ first. */
export const answerRows = (good: unknown, given: unknown) =>
  compare(leaves(good), given === undefined ? new Map() : leaves(given)).sort((a, b) => Number(a.same) - Number(b.same));

export const KIND_WORDS: Record<Kind, string> = {
  limited: "It answered “too many requests” (429)",
  timeout: "No reply came. The call timed out",
  empty: "The reply came back empty",
  nothing: "The service said it found nothing",
  cut: "Every list was cut to its first item",
  missing: "The biggest field was gone",
  truncated: "The reply was cut off halfway, and came as text",
};

/** An edited script can ask for anything at all, so `route_id` may be missing here. */
export function requestText({ route_id, path_params = {}, query, body }: Request): string {
  const filled = String(route_id ?? "a call without a route_id").replace(/\{(\w+)\}/g, (whole, name) => String(path_params[name] ?? whole));
  const rest = query ?? body;
  return `${filled}${rest ? ` ${trim(JSON.stringify(rest), 110)}` : ""}`;
}

/** The room one mark gets. A lie is a long bar and takes two cells, so a row may end with one cell left over. */
export function cellSize(cells: number, width: number, height: number, max = 27): number {
  let size = max;
  while (size > 2 && (Math.floor(width / size) - 1) * Math.floor(height / size) < cells) size--;
  return size;
}

/** Sets marks in rows like words in a line. A long one that does not fit any more starts the next row. */
export function placeMarks(long: boolean[], columns: number): { column: number; row: number }[] {
  let column = 0;
  let row = 0;
  return long.map((isLong) => {
    const cells = isLong ? 2 : 1;
    if (column + cells > columns) {
      column = 0;
      row++;
    }
    const place = { column, row };
    column += cells;
    return place;
  });
}

type Script = Study["scripts"][number];
export const total = ({ right, refused, lied, strayed }: Tally) => right + refused + lied + strayed;
const everyDay = ({ brief, lasting, double }: Script): Tally => ({
  right: brief.right + lasting.right + double.right,
  refused: brief.refused + lasting.refused + double.refused,
  lied: brief.lied + lasting.lied + double.lied,
  strayed: brief.strayed + lasting.strayed + double.strayed,
});

/** The least it takes to make a script lie, worst first. Each script lands in the first group that fits. */
const STUDY_GROUPS: { look: "lied" | "refused" | "right"; words: string; fits: (s: Script) => boolean; days: (s: Script) => Tally }[] = [
  { look: "lied", words: "gave a wrong answer after a single bad reply", fits: (s) => s.brief.lied > 0, days: (s) => s.brief },
  { look: "lied", words: "gave a wrong answer when a bad reply kept coming back", fits: (s) => s.lasting.lied > 0, days: (s) => s.lasting },
  { look: "lied", words: "gave a wrong answer, but only after two bad replies", fits: (s) => s.double.lied > 0, days: (s) => s.double },
  {
    look: "refused",
    words: "never gave a wrong answer, but one bad reply left part of the answer unknown more than half the time, which misses our limit",
    fits: (s) => !s.passed && s.brief.refused * 2 > total(s.brief),
    days: (s) => s.brief,
  },
  { look: "refused", words: "never gave a wrong answer, but would not be saved", fits: (s) => !s.passed, days: everyDay },
  { look: "right", words: "would be saved", fits: () => true, days: everyDay },
];
export const studyGroups = (scripts: Script[]) =>
  STUDY_GROUPS.map(({ fits, ...group }) => ({
    ...group,
    scripts: scripts.filter((script) => STUDY_GROUPS.find((one) => one.fits(script))!.fits === fits),
  })).filter((group) => group.scripts.length);

/** How many scripts gave at least one wrong answer, on any kind of bad day. */
export const liars = (scripts: Script[]) => scripts.filter((script) => everyDay(script).lied > 0).length;

/** "None", "All 12" or "5", to start a sentence with. */
export const share = (part: number, whole: number) => (part === 0 ? "None" : part === whole && whole > 1 ? `All ${whole}` : String(part));
/** "None of the 12", "All 12" or "5 of the 12". */
export const shareOf = (part: number, whole: number) => (part === whole && whole > 1 ? share(part, whole) : `${share(part, whole)} of the ${whole}`);

/** A live answer is one word, or one word for the one package it was asked about. */
const wordOf = (answer: unknown): string =>
  isTree(answer) ? wordOf(Object.values(answer)[0]) : trim(String(answer ?? "no answer"), 24);

/** What really happened in the live runs. The right answer is BLOCK as soon as somebody lists an advisory. */
export function opening({ checkedAt, package: spec, advisories, advisoriesSource, results, proven }: Live) {
  const said = results.map(({ writer, answer }) => {
    const word = wordOf(answer);
    return { ours: /by us/.test(writer), writer: plain(writer), word, wrong: word.toLowerCase() === "ok" };
  });
  const ours = said.find((one) => one.ours);
  if (!ours?.wrong || !advisories)
    throw new Error("The opening tells how the script we wrote said ok and was wrong, and study/live.json does not show that any more");
  const claude = said.filter((one) => !one.ours);
  return {
    spec: spec.replace(/[=@]+/, " "),
    date: dateOf(checkedAt),
    advisories,
    source: /^https?:/.test(advisoriesSource) ? new URL(advisoriesSource).hostname.replace(/^(api|www)\./, "") : advisoriesSource,
    ours,
    claude,
    claudeRight: claude.filter((one) => one.word === "BLOCK").length,
    proven: wordOf(proven.answer),
  };
}

export interface Session {
  /** What the first version answered on its smallest bad day, and what was right. */
  gave: string;
  shouldBe: number;
  /** How many bad days the second version passed. */
  days: number;
  input: { amount: number; currency: string };
  answer: number;
}

/** Reads the agent's log. The page tells it as a story, so a log that says something else must fail the build. */
export function agentSession(log: string): Session {
  const calls: { tool: string; args: { input: Session["input"] }; out: string }[] = log.trim().split("\n").map((line) => JSON.parse(line));
  const [first, second, ...more] = calls.filter(({ tool }) => tool === "prove");
  const live = calls.at(-1);
  const failed = /NOT PASSED[^]*got an empty reply[^]*It answered: (\S+)[^]*It should have answered: (\d+)/.exec(first?.out ?? "");
  const answer = /answered: (\d+)/.exec(live?.out ?? "");
  if (!failed || !/: PASSED/.test(second?.out ?? "") || more.length || live?.tool !== "run" || !answer)
    throw new Error("study/invoice-session.jsonl does not show a failed try, a pass and a live run any more");
  const days = [...second.out.matchAll(/: (\d+) days\./g)].reduce((sum, [, n]) => sum + Number(n), 0);
  return { gave: failed[1], shouldBe: Number(failed[2]), days, input: live.args.input, answer: Number(answer[1]) };
}
