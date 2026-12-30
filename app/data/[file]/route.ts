import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { FOLDER, workflowIds } from "../../../components/files.ts";

/** The replay worker and the engine. components/run.ts says why the bundler does not build them. */
const SCRIPTS: Record<string, string> = { "worker.js": "components/worker.ts", "days.js": "lib/days.ts" };

/** Each recording is its own file, so the page itself stays small. */
export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = () => [...Object.keys(SCRIPTS), ...workflowIds().map((id) => `${id}.json`)].map((file) => ({ file }));

export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (file in SCRIPTS) {
    const code = stripTypeScriptTypes(await readFile(SCRIPTS[file], "utf8"));
    return new Response(code.replace('"../lib/days.ts"', '"./days.js"'), { headers: { "Content-Type": "text/javascript" } });
  }
  return new Response(await readFile(`${FOLDER}/${file.replace(/\.json$/, "")}/recording.json`), {
    headers: { "Content-Type": "application/json" },
  });
}
