/** Client for Produck's own MCP server. Every outside call goes through its `search` and `execute` tools. */
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { RequestOptions } from "@modelcontextprotocol/sdk/shared/protocol.js";
import { type CallToolResult, ErrorCode, McpError, type Tool } from "@modelcontextprotocol/sdk/types.js";

const BASE_URL = "https://agentic.tryproduck.com";
export const MAX_CODE = 32_000;
const ATTEMPTS = 3;
const MAX_WAIT_MS = 10_000;
/** Failures from before a connection was made, so Produck cannot have run anything. */
const NEVER_SENT = ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"];

/** What to do about each kind of trouble. */
const ADVICE = {
  key: "The person has to set a working PRODUCK_API_KEY in the agent's MCP settings, or in .env for the pnpm commands, then restart the server. Keys come from https://agentic.tryproduck.com/quickstart. Trying again will not help.",
  connect:
    "The code calls a service that needs a login first. The person can connect it under Connections in Produck. Or use search to find a route whose auth_status is public, ready or instant.",
  request: "Use search to find the right route_id, and produck.getRoute(route_id) in it to see what the route needs.",
  "rate-limit": "Wait a little, then try again.",
  unavailable: "Try again later. If the code changes anything, first check whether it already ran.",
  "timed-out": "Make fewer calls, or make them at the same time with Promise.all.",
  code: "Fix the code, then try again.",
  unexpected: "This is not an answer we know. Check the request. If it looks right, the problem is on Produck's side.",
};
export type ErrorKind = keyof typeof ADVICE;

export class ProduckError extends Error {
  readonly kind: ErrorKind;
  /** True when it is certain that no code ran. */
  readonly nothingRan: boolean;
  /** How long Produck asked us to wait. */
  readonly waitMs: number;
  constructor(kind: ErrorKind, message: string, { nothingRan = false, waitMs = 0 } = {}) {
    super(message);
    this.name = "ProduckError";
    this.kind = kind;
    this.nothingRan = nothingRan;
    this.waitMs = waitMs;
  }
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
export const explain = (error: unknown) =>
  error instanceof ProduckError ? `${error.message} (${error.kind})\n${ADVICE[error.kind]}` : messageOf(error);

function failureOf({ status, headers }: Response, said: string): ProduckError {
  // The gate in front of Produck answers in plain JSON. Once a tool has started, the answer is JSON-RPC.
  const started = said.includes('"jsonrpc"');
  const message = `Produck answered ${status}: ${said.slice(0, 300)}`;
  if (status === 401 || status === 403) return new ProduckError(started ? "connect" : "key", message);
  const asked = headers.get("retry-after") ?? "";
  const waitMs = Number(asked) * 1000 || Date.parse(asked) - Date.now() || 0;
  if (status === 429) return new ProduckError("rate-limit", message, { nothingRan: !started, waitMs });
  if (status === 408 || status >= 500) return new ProduckError("unavailable", message, { waitMs });
  return new ProduckError("unexpected", message);
}

/** Code that went wrong still gets a normal reply from Produck, with the trouble inside. */
export function troubleIn({ isError, structuredContent }: CallToolResult): ProduckError | undefined {
  if (!isError) return;
  const said = structuredContent?.error;
  if (said === "Execution timed out") return new ProduckError("timed-out", "Produck stopped the code after 15 seconds");
  if (said === "invalid_code_request")
    return new ProduckError("code", `Produck takes code of 1 to ${MAX_CODE} characters`);
  return new ProduckError("code", `The code failed: ${said}`);
}

export interface Options {
  key: string | undefined;
  baseUrl?: string;
  timeoutMs?: number;
  backoffMs?: number;
}

export class Produck {
  private client?: Promise<Client>;
  private key: string;
  private url: URL;
  private timeoutMs: number;
  private backoffMs: number;

  constructor({ key, baseUrl, timeoutMs = 60_000, backoffMs = 400 }: Options) {
    this.key = key?.trim() ?? "";
    this.url = new URL("/mcp", baseUrl || BASE_URL);
    this.timeoutMs = timeoutMs;
    this.backoffMs = backoffMs;
  }

  /** Produck's tools with its own descriptions and schemas. */
  async tools(): Promise<Tool[]> {
    return (await this.use((client, options) => client.listTools(undefined, options), true)).tools;
  }

  /** Passes code on to one of Produck's tools, and its reply back as it came. */
  tool(name: "search" | "execute", code: string, signal?: AbortSignal): Promise<CallToolResult> {
    const ask = (client: Client, options: RequestOptions) =>
      client.callTool({ name, arguments: { code } }, undefined, options) as Promise<CallToolResult>;
    // Code in execute may change something, and then running it twice would do that twice.
    return this.use(ask, name === "search", signal);
  }

  /** The same, but gives what the code returned, and throws when it went wrong. */
  async result<T>(name: "search" | "execute", code: string, signal?: AbortSignal): Promise<T> {
    const reply = await this.tool(name, code, signal);
    const trouble = troubleIn(reply);
    if (trouble) throw trouble;
    if (!reply.structuredContent) throw new ProduckError("unexpected", `Produck's ${name} gave no result`);
    return reply.structuredContent.result as T;
  }

  private async use<T>(
    ask: (client: Client, options: RequestOptions) => Promise<T>,
    mayRepeat: boolean,
    signal?: AbortSignal,
  ): Promise<T> {
    if (!this.key) throw new ProduckError("key", "PRODUCK_API_KEY is not set");
    for (let attempt = 0; ; attempt++) {
      let asked = false;
      try {
        const client = await (this.client ??= this.connect());
        signal?.throwIfAborted();
        asked = true;
        return await ask(client, { signal, timeout: this.timeoutMs });
      } catch (error) {
        this.client = undefined;
        signal?.throwIfAborted();
        const failure = this.understand(error);
        const waitMs = Math.max(failure.waitMs, this.backoffMs * 2 ** attempt);
        const passing = failure.kind === "rate-limit" || failure.kind === "unavailable";
        const safe = mayRepeat || !asked || failure.nothingRan;
        if (!passing || !safe || attempt + 1 === ATTEMPTS || waitMs > MAX_WAIT_MS) throw failure;
        await sleep(waitMs, undefined, { signal });
      }
    }
  }

  private async connect(): Promise<Client> {
    const client = new Client({ name: "thousand-bad-days", version: "0.1.0" });
    const requestInit = { headers: { Authorization: `Bearer ${this.key}` } };
    const transport = new StreamableHTTPClientTransport(this.url, { requestInit, fetch: this.fetch });
    await client.connect(transport, { timeout: this.timeoutMs });
    return client;
  }

  private understand(error: unknown): ProduckError {
    if (error instanceof ProduckError) return error;
    if (error instanceof McpError && error.code === ErrorCode.RequestTimeout)
      return new ProduckError("unavailable", `Produck did not answer within ${this.timeoutMs / 1000} seconds`);
    return new ProduckError("unexpected", messageOf(error).replaceAll(this.key, "[key]"));
  }

  /** Every reply passes here, so this is where failures get their kind and the key is taken out of the text. */
  private fetch = async (url: string | URL, init?: RequestInit): Promise<Response> => {
    try {
      const response = await fetch(url, init);
      if (init?.method !== "POST") return response;
      const text = (await response.text()).replaceAll(this.key, "[key]");
      if (!response.ok) throw failureOf(response, text);
      return new Response(text || null, response);
    } catch (error) {
      if (error instanceof ProduckError) throw error;
      const { code } = ((error as Error).cause ?? {}) as { code?: string };
      const message = `Produck could not be reached, or stopped halfway${code ? ` (${code})` : ""}`;
      throw new ProduckError("unavailable", message, { nothingRan: NEVER_SENT.includes(code ?? "") });
    }
  };
}
