import { existsSync, readdirSync, readFileSync } from "node:fs";
import { agentSession, plain } from "./show.ts";
import type { Recording } from "./worker.ts";

/** Everything here runs at build time only. */
export const FOLDER = "workflows";
const STUDY = "study/results.json";
const LIVE = "study/live.json";

export interface Example {
  id: string;
  title: string;
  question?: string;
  /** Where the quick version comes from, as a sentence. */
  quickFrom?: string;
  via: string;
  at: string;
  quick: string;
  proven: string;
}
export interface Tally {
  right: number;
  refused: number;
  lied: number;
  strayed: number;
}
export interface Study {
  scripts: {
    file: string;
    writer: string;
    task: string;
    calls: number;
    brief: Tally;
    lasting: Tally;
    double: Tally;
    passed: boolean;
    reasons: string[];
  }[];
  notRecorded?: { file: string; reason: string }[];
  /** A sentence or two of context. */
  note?: string;
}

/** One question that every script answered live, through Produck, with nothing faked. */
export interface Live {
  checkedAt: string;
  package: string;
  /** How many advisories that version really has, and who says so. */
  advisories: number;
  advisoriesSource: string;
  results: { file: string; writer: string; answer: unknown }[];
  proven: { answer: unknown };
}

/** A missing file fails the build, so the page can never show numbers that nobody measured. */
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));

/** `quickFrom` in workflow.json is the name of a study file, or a sentence already. */
function origin(from?: string) {
  if (!from || !/^\S+\.js$/.test(from)) return from;
  const file = from.split("/").at(-1);
  const script = readStudy().scripts.find((one) => one.file === file);
  return `The quick version is study/${file}${script ? `, written by Claude (${plain(script.writer)})` : ""}.`;
}

/** A folder that `prove` saved has no quick version, so the page leaves it out. */
export const workflowIds = () =>
  readdirSync(FOLDER, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(`${FOLDER}/${entry.name}/quick.js`))
    .map((entry) => entry.name)
    .sort();

export function readExample(id: string): Example {
  const words = json(`${FOLDER}/${id}/workflow.json`);
  const { via, at }: Recording = json(`${FOLDER}/${id}/recording.json`);
  return {
    id,
    title: words.title ?? plain(id),
    question: words.question,
    quickFrom: origin(words.quickFrom),
    via,
    at,
    quick: readFileSync(`${FOLDER}/${id}/quick.js`, "utf8"),
    proven: readFileSync(`${FOLDER}/${id}/proven.js`, "utf8"),
  };
}

export const readLive = (): Live => json(LIVE);
export const readSession = () => agentSession(readFileSync("study/invoice-session.jsonl", "utf8"));
export const readStudy = (): Study => json(STUDY);
/** The demo video and its first picture, when somebody has put them in public/. */
export const demoFile = (name: string) => (existsSync(`public/${name}`) ? `${process.env.BASE_PATH}/${name}` : undefined);
