/** pnpm prove <id>: replays a saved workflow offline, without a key. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { folderOf, proveSaved } from "../lib/prove.ts";

try {
  const [id] = process.argv.slice(2);
  if (!id) throw new Error("Usage: pnpm prove <id>, where <id> is a folder in workflows/");
  if (!existsSync(folderOf(id))) throw new Error(`There is no workflow called ${id} in workflows/`);
  // The quick version is there to show what goes wrong, so only the proven one decides the exit code.
  if (existsSync(join(folderOf(id), "quick.js"))) console.log(`${(await proveSaved(id, "quick")).text}\n`);
  const { at, passed, text } = await proveSaved(id, "proven");
  console.log(`${text}\n\nReplayed offline from one run recorded through Produck on ${at.slice(0, 10)}.`);
  if (!passed) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
