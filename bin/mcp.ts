/** MCP server over stdio. Sits between an agent and Produck's own MCP server, and adds `prove` and `run`. */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, type CallToolResult, ListToolsRequestSchema, type Tool } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { explain, Produck, ProduckError, troubleIn } from "../lib/produck.ts";
import { proveLive, runProven } from "../lib/prove.ts";

const produck = new Produck({ key: process.env.PRODUCK_API_KEY, baseUrl: process.env.PRODUCK_BASE_URL });

const passed = z.object({ code: z.string() });
const attempt = z.object({
  name: z
    .string()
    .describe("What it does, in lower-case words with dashes, like known-vulnerabilities-for-python-packages. Also used to look for second sources"),
  code: z.string().min(1).describe("The text of one async arrow function, as for execute, that takes the input as its argument"),
  input: z.unknown().optional().describe("Passed to the function. Pick one with a clear answer"),
  expect: z
    .unknown()
    .optional()
    .describe("Optional. A part of the answer you know is right from somewhere else. The live run must match it"),
});
const use = z.object({
  name: z.string().describe("The name it was saved under"),
  input: z.unknown().optional().describe("Passed to the workflow. Without it, the input it was proven on is used"),
});
const schemaOf = (schema: z.ZodType) => z.toJSONSchema(schema) as Tool["inputSchema"];

const OURS: Tool[] = [
  {
    name: "prove",
    description: `Test code for execute before anyone lets it run unattended. It runs live twice through Produck, then offline through every bad day built from that recording: rate limits, timeouts, empty replies, replies that found nothing, lists cut short, missing fields and cut-off replies, once, lasting, and two at a time. It is saved to workflows/<name>/ only if none of them makes it give a wrong answer without an error, and at most half of the single bad replies make it refuse. Then use run. If it fails, you get the smallest bad day that fools it and possible second sources, so you can fix the code and try again.

Only for code that reads. It makes real calls, twice, and also the calls it would make only on a bad day, such as a fallback. So never use it for code that sends, creates or changes anything. Requests, replies and input are saved as they are, so keep secrets out of them.

code is async (input) => { const { status, body, body_truncated } = await produck.call({ route_id, path_params, query, body }); ...; return answer }
- produck.call throws on a timeout. A service's own error comes back as a reply with its status. For very large replies the status is 200, body_truncated is true and body is cut-off text.
- Produck stops a live run after 15 seconds.
- A replay has its own Date, Math.random and setTimeout. produck.search, produck.getRoute, fetch, imports and setInterval are not there, so find routes beforehand and write their route_id in the code.
- Return plain JSON that is the same each time. Throw, or put "unknown" where you cannot tell: that counts as an honest refusal, not a lie.`,
    inputSchema: schemaOf(attempt),
    annotations: { openWorldHint: true },
  },
  {
    name: "run",
    description: `Run a workflow that prove has saved, once, live through Produck. You get its answer, which parts it answered "unknown", the services it called, and any calls that really went wrong on the way. Treat "unknown", and an error, as "could not tell", never as an answer. It refuses a workflow that was not proven, or whose code changed since. The proof was made on one input, so another input is less certain, and the text says so.`,
    inputSchema: schemaOf(use),
    annotations: { openWorldHint: true },
  },
];

/** Produck's reply goes back as it came. When its code went wrong, our advice is added below it. */
async function passOn(name: "search" | "execute", args: unknown, signal: AbortSignal): Promise<CallToolResult> {
  const reply = await produck.tool(name, passed.parse(args).code, signal);
  const trouble = troubleIn(reply);
  return trouble ? { ...reply, content: [...reply.content, { type: "text", text: explain(trouble) }] } : reply;
}

async function answer(name: string, args: unknown, signal: AbortSignal): Promise<CallToolResult> {
  const say = (text: string) => ({ content: [{ type: "text" as const, text }] });
  switch (name) {
    case "search":
    case "execute":
      return passOn(name, args, signal);
    case "prove":
      return say((await proveLive(produck, attempt.parse(args), { signal })).text);
    case "run": {
      const { name, input } = use.parse(args);
      return say(await runProven(produck, name, input, signal));
    }
    default:
      throw new Error(`There is no tool called ${name}`);
  }
}

// The low-level server, because it can hand on Produck's schemas as they are.
const server = new Server({ name: "thousand-bad-days", version: "0.1.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => {
  try {
    return { tools: [...(await produck.tools()), ...OURS] };
  } catch (error) {
    // With only our own tools, the agent can still ask, and be told what is wrong.
    console.error(explain(error));
    return { tools: OURS };
  }
});

server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
  try {
    return await answer(params.name, params.arguments, signal);
  } catch (error) {
    let text = error instanceof z.ZodError ? `These arguments do not fit:\n${z.prettifyError(error)}` : explain(error);
    // Produck does not say which service it was, so at least narrow it down.
    const routes = String(params.arguments?.code).match(/[\w-]+:(?:get|post|put|patch|delete):\/[^\s"'`]*/g);
    if (error instanceof ProduckError && error.kind === "connect" && routes)
      text += `\nIt is one of these: ${[...new Set(routes)].join(", ")}. produck.getRoute in search shows each one's auth_status.`;
    return { content: [{ type: "text", text }], isError: true };
  }
});

await server.connect(new StdioServerTransport());
