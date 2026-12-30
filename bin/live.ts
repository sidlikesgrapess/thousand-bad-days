/** pnpm live <id> [input as JSON]: runs a proven workflow once, live through Produck. */
import { explain, Produck } from "../lib/produck.ts";
import { runProven } from "../lib/prove.ts";

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`The input is not JSON: ${text}\nText needs its own quotes, like '"lodash"'`);
  }
}

try {
  const [id, input] = process.argv.slice(2);
  if (!id) throw new Error("Usage: pnpm live <id> [input as JSON], where <id> is a folder in workflows/");
  const produck = new Produck({ key: process.env.PRODUCK_API_KEY, baseUrl: process.env.PRODUCK_BASE_URL });
  console.log(await runProven(produck, id, input === undefined ? undefined : parse(input)));
} catch (error) {
  console.error(explain(error));
  process.exitCode = 1;
}
