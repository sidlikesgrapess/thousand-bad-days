/** pnpm start: serves the built page from out/, on this computer only. */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const ROOT = join(import.meta.dirname, "../out");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".mp4": "video/mp4",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};
const port = Number(process.env.PORT) || 3000;

if (!existsSync(join(ROOT, "index.html"))) {
  console.error("There is nothing to serve yet. Run pnpm build first");
  process.exit(1);
}
createServer(async ({ url = "/" }, response) => {
  try {
    // The leading slash makes normalize drop every "..", so nothing outside out/ can be asked for.
    const path = normalize(`/${decodeURIComponent(url.split("?")[0])}`);
    const file = join(ROOT, path.endsWith("/") ? `${path}index.html` : path);
    const body = await readFile(file);
    response.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    response.writeHead(404, { "Content-Type": TYPES[".html"] }).end(await readFile(join(ROOT, "404.html")).catch(() => "Not found"));
  }
})
  .on("error", (error) => {
    console.error(`Could not start: ${error.message}`);
    process.exit(1);
  })
  .listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
