import type { Day, Outcome } from "../lib/days.ts";
import { count } from "../lib/days.ts";
import type { Ask, Group, Recording, Tell } from "./worker.ts";

export const GROUPS: Group[] = ["brief", "lasting", "double"];

/** An endless loop never finishes a day, and nothing inside the worker could stop it. */
const STALL_MS = 10_000;
const DEADLINE_MS = 180_000;

export interface Result {
  state: "loading" | "running" | "done" | "stopped" | "failed";
  days: Record<Group, Day[]>;
  passed?: boolean;
  capped?: boolean;
  reasons: string[];
  error?: string;
  missing?: Extract<Tell, { type: "failed" }>["missing"];
}
export const EMPTY: Result = { state: "loading", days: { brief: [], lasting: [], double: [] }, reasons: [] };

export const tally = (days: Day[]) =>
  Object.fromEntries((["right", "refused", "lied", "strayed"] as const).map((o) => [o, count(days, o)])) as Record<
    Outcome,
    number
  >;

/** Where the page keeps its files. It is empty unless the page is served from a folder. */
const DATA = `${process.env.BASE_PATH}/data`;

const recordings = new Map<string, Promise<Recording>>();
export function loadRecording(id: string): Promise<Recording> {
  let recording = recordings.get(id);
  if (!recording) {
    recording = fetch(`${DATA}/${id}.json`).then((reply) => {
      if (!reply.ok) throw new Error(`The recording could not be loaded (${reply.status}). Reload the page to try again.`);
      return reply.json();
    });
    recordings.set(id, recording);
    recording.catch(() => recordings.delete(id));
  }
  return recording;
}

/**
 * A worker loaded from a file would bring its own network rules, and a static host sends none. One that
 * starts from a blob gets the rules of this page, so its code can reach nothing but the page's own files.
 */
let boot: string | undefined;
function bootUrl() {
  const script = JSON.stringify(new URL(`${DATA}/worker.js`, location.href));
  const code = `onmessage = (message) => import(${script}).then(() => onmessage(message), reportError)`;
  return (boot ??= URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
}

/** Runs one request in its own worker. Returns a way to stop it. */
export function ask(message: Ask, onTell: (told: Tell) => void): () => void {
  const worker = new Worker(bootUrl(), { type: "module" });
  const stop = () => {
    worker.terminate();
    clearTimeout(stall);
    clearTimeout(deadline);
  };
  const giveUp = (error: string) => {
    stop();
    onTell({ type: "failed", error });
  };
  const stalled = () => giveUp("Stopped: nothing finished for 10 seconds. Look for a loop that never ends.");
  let stall = setTimeout(stalled, STALL_MS);
  const deadline = setTimeout(() => giveUp("Stopped: it was still going after 3 minutes."), DEADLINE_MS);
  worker.onmessage = ({ data }: MessageEvent<Tell>) => {
    clearTimeout(stall);
    if (data.type === "days") stall = setTimeout(stalled, STALL_MS);
    else stop();
    onTell(data);
  };
  worker.onerror = () => giveUp("The browser could not start the replay. Reload the page to try again.");
  worker.postMessage(message);
  return stop;
}
