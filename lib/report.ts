/** Turns a report into plain text, for an agent or a person. */
import { isDeepStrictEqual } from "node:util";
import type { Replay } from "./child.ts";
import { count, type Day, type Fault, type Report, type Step } from "./days.ts";
import { callText, keyOf, short } from "./record.ts";

function percent(part: number, whole: number) {
  const value = (part / whole) * 100;
  if (part && value < 0.1) return "under 0.1%";
  if (part < whole && value > 99.9) return "over 99.9%";
  return `${Number(value.toFixed(1))}%`;
}

function tally(name: string, days: Day[]) {
  if (!days.length) return `- ${name}: none to try`;
  const parts = (["right", "refused", "lied"] as const).map((outcome) => {
    const n = count(days, outcome);
    return `${outcome} ${n} (${percent(n, days.length)})`;
  });
  const strayed = count(days, "strayed");
  if (strayed) parts.push(`asked for data that was never recorded ${strayed}`);
  return `- ${name}: ${days.length} days. ${parts.join(", ")}`;
}

const tallies = ({ brief, lasting, double, capped }: Report) =>
  [
    "Right means the same answer as the good run. Refused means it said it could not tell. Lied means another answer and no error. Bad replies that come out the same are counted once.",
    tally("One bad reply", brief),
    tally("A bad reply that keeps coming back, or an outage", lasting),
    tally("Two bad replies", double),
    ...(capped
      ? [`Not every pair of bad replies was tried. There were too many, so it stopped after ${double.length}. A lie in the rest would not show here.`]
      : []),
  ].join("\n");

const faultName = (fault: Fault, steps: Step[]) => {
  if ("provider" in fault) return `every call to ${fault.provider} goes wrong`;
  if ("at" in fault) return `call ${fault.at + 1} goes wrong once`;
  return `call ${fault.same + 1} (${steps[fault.same].request.route_id}) goes wrong every time it is made`;
};

function cameBack({ request, reply, fault }: Step, good: Step[]) {
  switch (fault) {
    case "limited":
      return "429 Too many requests";
    case "timeout":
      return "nothing, it timed out";
    case "empty":
      return `an empty reply, ${short(reply?.body)}`;
    case "nothing":
      return "a tidy reply that found nothing, with every list empty and every total 0";
    case "cut":
      return "a reply with every list cut down to its first item";
    case "missing": {
      const full = good.find((step) => isDeepStrictEqual(step.request, request))?.reply?.body;
      const lost = Object.keys(full ?? {}).find((key) => !(key in (reply?.body as object)));
      // A call made only on bad days is not in the good run, so its full reply is not at hand.
      return `a reply without its ${lost ? `"${lost}"` : "biggest"} field`;
    }
    case "truncated":
      return "status 200 with body_truncated: true, and a body that is cut-off text. This one also happens for real: Produck marks very large replies this way";
  }
}

/** The smallest bad day that makes it lie, told in order. */
export function story({ report, smallest }: Replay): string {
  if (!report.smallest || !smallest) return "";
  const total = smallest.steps.length;
  const bad = smallest.steps.flatMap((step, i) => {
    if (!step.fault) return [];
    return `- Call ${i + 1} of ${total}, ${callText(step.request)}: got ${cameBack(step, report.steps)}`;
  });
  return [
    `Smallest bad day that makes it lie: ${report.smallest.faults.map((f) => faultName(f, report.steps)).join(", then ")}.`,
    ...bad.slice(0, 6),
    ...(bad.length > 6 ? [`- and ${bad.length - 6} more bad replies like these`] : []),
    `- It answered: ${short(smallest.output)}`,
    `- It should have answered: ${short(report.answer)}, or "unknown" where it could not tell`,
  ].join("\n");
}

/** `lost` says why some calls could not be recorded, by their keyOf. */
export function describe(name: string, replay: Replay, lost = new Map<string, string>()): string {
  const { report } = replay;
  const unrecorded = report.unrecorded.slice(0, 10).map((request) => {
    const why = lost.get(keyOf(request));
    return `- ${callText(request)}${why ? `: ${why}` : ""}`;
  });
  if (report.unrecorded.length > 10) unrecorded.push(`- and ${report.unrecorded.length - 10} more`);
  return [
    `${name}: ${report.passed ? "PASSED" : "NOT PASSED"}${report.capped ? " (not every pair of bad replies was tried)" : ""}`,
    tallies(report),
    report.reasons.length ? `Why it did not pass:\n${report.reasons.map((r) => `- ${r}`).join("\n")}` : "",
    unrecorded.length
      ? `Calls it makes only on bad days, which are not in the recording:\n${unrecorded.join("\n")}`
      : "",
    story(replay),
  ]
    .filter(Boolean)
    .join("\n\n");
}
