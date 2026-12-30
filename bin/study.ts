/** pnpm study: replays the 12 workflows of the study offline and checks the numbers in study/results.json. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { count } from "../lib/days.ts";
import { replay } from "../lib/record.ts";

const STUDY = join(import.meta.dirname, "../study");
const read = (...path: string[]) => readFile(join(STUDY, ...path), "utf8");
const { scripts } = JSON.parse(await read("results.json"));

let wrong = 0;
for (const { file, passed, ...expected } of scripts) {
  const { report } = await replay(await read(file), JSON.parse(await read("recordings", `${file}on`)));
  const same = (["brief", "lasting", "double"] as const).every((group) =>
    isDeepStrictEqual(
      Object.fromEntries((["right", "refused", "lied", "strayed"] as const).map((o) => [o, count(report[group], o)])),
      expected[group],
    ),
  );
  if (!same || report.passed !== passed) wrong++;
  const lies = [...report.brief, ...report.lasting, ...report.double].filter((day) => day.outcome === "lied").length;
  console.log(`${file}: ${report.passed ? "PASSED" : "NOT PASSED"}, ${lies} lies${same ? "" : ". NOT the numbers in results.json"}`);
  console.log(`  On a good day: ${JSON.stringify(report.answer)}`);
}
console.log(wrong ? `\n${wrong} do not match study/results.json` : "\nAll of them match study/results.json");
if (wrong) process.exitCode = 1;
