/** A small local stand-in for Produck's MCP server, so the tests need no key and no network. */
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Request } from "../lib/days.ts";

export const KEY = "test-key";
export const TOOLS = ["search", "execute"].map((name) => ({
  name,
  description: `Produck's own words about ${name}`,
  inputSchema: {
    type: "object",
    properties: { code: { type: "string", minLength: 1, maxLength: 32000 } },
    required: ["code"],
    additionalProperties: false,
  },
}));

/** Answers a whole HTTP request itself when it returns true. `what` is the MCP method, or the tool's name. */
type Gate = (what: string, response: ServerResponse) => boolean | void;
/** Answers one produck.call. Without an answer, the usual one is given. */
type Service = (request: Request) => unknown;

/** What the real one throws out the whole run for, even when the code catches it. */
const needsLogin = new Error("login");
const ITEM = { severity: "HIGH", notes: ["first", "second"] };

export async function standIn() {
  const state = {
    gate: undefined as Gate | undefined,
    service: undefined as Service | undefined,
    seen: [] as string[],
    calls: [] as Request[],
    url: "",
    close: () => {},
  };

  async function run(code: string) {
    let locked = false;
    const produck = {
      call: async (request: Request) => {
        state.calls.push(structuredClone(request));
        const made = await state.service?.(request);
        if (made) return made;
        const [, service] = /^(osv|github):get:\/items\/\{id\}$/.exec(request.route_id) ?? [];
        if (request.route_id.startsWith("locked:")) throw ((locked = true), needsLogin);
        if (!service) return { error: "route_not_found" };
        const id = request.path_params?.id;
        if (id === undefined) return { error: "preflight_failed", errors: [{ field: "path_params.id", problem: "missing" }] };
        return { route_id: request.route_id, status: 200, headers: {}, body: { id, ...ITEM, notes: [...ITEM.notes] }, body_truncated: false };
      },
      getRoute: async () => ({ summary: "Look up an item" }),
      search: async (query: string, options?: { provider: string }) =>
        options
          ? {
              candidates: [
                {
                  routeId: `${options.provider}:get:/items/{id}`,
                  summary: query,
                  auth_status: options.provider === "gitlab" ? "connect_required" : "public",
                  learned_quirks: options.provider === "deps" ? [{ rule: "Include query.version." }] : [],
                },
              ],
            }
          : { providers: ["osv", "gitlab", "deps"].map((id) => ({ id })) },
    };
    let result: unknown = null;
    let error: string | null = null;
    try {
      result = (await new Function("produck", `return (${code}\n)`)(produck)()) ?? null;
    } catch (thrown) {
      error = (thrown as Error).message;
    }
    return locked ? undefined : { result, error, logs: [], latency_ms: 1 };
  }

  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const send = (status: number, json?: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(json && JSON.stringify(json));
    };
    if (request.url !== "/mcp" || request.method !== "POST") return send(405);
    const { id, method, params } = JSON.parse(text);
    const what: string = method === "tools/call" ? params.name : method;
    state.seen.push(what);
    if (request.headers.authorization !== `Bearer ${KEY}`) return send(401, { error: "unauthorized" });
    if (state.gate?.(what, response)) return;
    const reply = (result: unknown) => send(200, { jsonrpc: "2.0", id, result });
    if (id === undefined) return send(202);
    if (method === "initialize")
      return reply({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } });
    if (method === "tools/list") return reply({ tools: TOOLS });
    const { code } = params.arguments;
    const made = code.length > 32000 ? { error: "invalid_code_request" } : await run(code);
    if (!made) return send(401, { jsonrpc: "2.0", id, error: { code: -32000, message: "access denied, not authenticated" } });
    reply({
      content: [{ type: "text", text: JSON.stringify(made) }],
      structuredContent: made,
      ...(made.error ? { isError: true } : {}),
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  state.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  state.close = () => {
    server.close();
    server.closeAllConnections();
  };
  return state;
}

export const fail = (response: ServerResponse, status: number, headers = {}, text = '{"error":"no"}') => {
  response.writeHead(status, headers).end(text);
  return true;
};

/** Trusts the first reply it gets. */
export const QUICK = `async (id) => {
  const { body } = await produck.call({ route_id: "osv:get:/items/{id}", path_params: { id } });
  return { [id]: body.severity === "HIGH" ? "BLOCK" : "ok" };
}`;

/** Asks each service up to `tries` times until a reply looks whole. */
const GET = (tries: number) => `const get = async (service) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const { status, body, body_truncated } =
          await produck.call({ route_id: service + ":get:/items/{id}", path_params: { id } });
        if (status !== 200 || body_truncated || body.id !== id || !body.severity) throw new Error("half a reply");
        return body.severity;
      } catch (error) {
        if (attempt === ${tries}) throw error;
        await new Promise((done) => setTimeout(done, 1));
      }
    }
  };`;

/** Needs two services to agree. */
export const CAREFUL = `async (id) => {
  ${GET(4)}
  const [a, b] = [await get("osv"), await get("github")];
  return { [id]: a !== b ? "unknown" : a === "HIGH" ? "BLOCK" : "ok" };
}`;

/** Asks the second service only when the first one fails. */
export const FALLBACK = `async (id) => {
  ${GET(3)}
  return { [id]: (await get("osv").catch(() => get("github"))) === "HIGH" ? "BLOCK" : "ok" };
}`;
