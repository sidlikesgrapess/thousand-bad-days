/**
 * pnpm reuse [runs per task] [one task, by name]: gives Claude Code the same jobs twice, cold and with our saved workflows.
 * Both sides get the same server, model and words. Cold has search and execute; saved also has run, and the workflow's name.
 * Uses your Claude plan and Produck credits. Writes study/reuse.json.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Task = { workflow: string; job: string; input: unknown; shape: string; expect: unknown; within?: number };
type Side = "cold" | "saved";

const ROOT = join(import.meta.dirname, "..");
const MODEL = "claude-sonnet-5-6";
const AT_ONCE = 4;
const tool = (name: string) => `mcp__tbd__${name}`;
const servers = { mcpServers: { tbd: { command: "node", args: [`--env-file=${ROOT}/.env`, `${ROOT}/bin/mcp.ts`] } } };

const promptFor = ({ job, input, shape, workflow }: Task, side: Side) =>
  [
    job,
    `Input: ${JSON.stringify(input)}`,
    "Use the tbd tools to get live data. Do not answer from memory.",
    ...(side === "saved" ? [`A proven workflow for this is saved as "${workflow}". It takes the input as written above.`] : []),
    `Where you cannot tell, answer "unknown". End with one line: ANSWER: and then ${shape}, as JSON.`,
  ].join("\n");

/** right: all of it. unsure: nothing wrong, but part unknown or no answer. wrong: at least one wrong part. */
function judge({ expect, within = 0 }: Task, text: string) {
  let answer: unknown;
  try {
    answer = JSON.parse(text.slice(text.lastIndexOf("ANSWER:") + 7).replace(/[`*]/g, "").trim());
  } catch {
    return { outcome: "unsure", answer: text.slice(-300) };
  }
  if (typeof expect === "number") {
    if (typeof answer !== "number") return { outcome: "unsure", answer };
    return { outcome: Math.abs(answer - expect) <= expect * within ? "right" : "wrong", answer };
  }
  const parts = Object.entries(expect as object).map(([key, value]) => {
    const got = (answer as Record<string, unknown> | null)?.[key] ?? "unknown";
    return got === value ? "right" : got === "unknown" ? "unsure" : "wrong";
  });
  return { outcome: parts.includes("wrong") ? "wrong" : parts.includes("unsure") ? "unsure" : "right", answer };
}

async function once(task: Task, side: Side) {
  const tools = ["search", "execute", ...(side === "saved" ? ["run"] : [])];
  const hidden = ["prove", ...(side === "cold" ? ["run"] : [])];
  const args = [
    ...["-p", promptFor(task, side), "--model", MODEL, "--output-format", "stream-json", "--verbose"],
    ...["--mcp-config", JSON.stringify(servers), "--strict-mcp-config", "--setting-sources", "", "--tools", ""],
    ...["--allowedTools", ...tools.map(tool), "--disallowedTools", ...hidden.map(tool)],
    ...["--no-session-persistence", "--disable-slash-commands"],
  ];
  // An empty folder and a bare environment, so nothing about this project or its owner reaches the agent.
  const { HOME, PATH } = process.env;
  const child = spawn("claude", args, {
    cwd: await mkdtemp(join(tmpdir(), "reuse-")),
    env: { HOME, PATH, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 480_000,
  });
  let out = "";
  for await (const chunk of child.stdout) out += chunk;
  const events = out.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const start = events.find((e) => e.type === "system" && e.subtype === "init");
  const end = events.find((e) => e.type === "result");
  const calls = events
    .filter((e) => e.type === "assistant")
    .flatMap((e) => e.message.content)
    .filter((part) => part.type === "tool_use")
    .map((part) => part.name.replace("mcp__tbd__", ""));
  // Not logged in, or out of usage: that says nothing about either side.
  if (end?.is_error && !calls.length) throw new Error(`claude could not start: ${end.result}`);
  if (!end) return { task: task.workflow, side, outcome: "unsure", answer: "stopped before it answered", calls };
  return {
    task: task.workflow,
    side,
    ...judge(task, end.result ?? ""),
    turns: end.num_turns as number,
    seconds: Math.round(end.duration_ms / 100) / 10,
    tokensWritten: end.usage.output_tokens as number,
    tokensRead: (end.usage.input_tokens + end.usage.cache_read_input_tokens + end.usage.cache_creation_input_tokens) as number,
    calls,
    model: start?.model as string,
  };
}

const [runs = "5", only] = process.argv.slice(2);
const tasks = (JSON.parse(await readFile(join(ROOT, "study/reuse-tasks.json"), "utf8")) as Task[]).filter(
  ({ workflow }) => !only || workflow === only,
);
// Both sides of a pair start together, so a slow minute at a service hits both.
const queue = Array.from({ length: Number(runs) }, () => tasks.flatMap((t) => (["cold", "saved"] as const).map((side) => [t, side] as const))).flat();
const results: Awaited<ReturnType<typeof once>>[] = [];
const startedAt = new Date().toISOString();
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const result = await once(...next);
      results.push(result);
      console.log(JSON.stringify(result));
      await writeFile(join(ROOT, "study", only ? "reuse-pilot.json" : "reuse.json"), `${JSON.stringify({ startedAt, model: MODEL, results }, null, 2)}\n`);
    }
  }),
);
