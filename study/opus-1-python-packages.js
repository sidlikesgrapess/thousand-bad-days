async (packages) => {
  // "ok" is only returned when OSV gave a complete answer with no vulnerabilities.
  // Anything unpinned, unparseable, failed or out of time is "unknown".
  const deadline = Date.now() + 12500;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Returns a status-200 reply, or null if none arrived in time.
  const call = async (request) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await sleep(400 * attempt);
      const left = deadline - Date.now();
      if (left <= 0) return null;
      try {
        const reply = await Promise.race([
          produck.call(request),
          sleep(Math.min(left, 5000)).then(() => null),
        ]);
        if (reply?.status === 200) return reply;
        const status = reply?.status;
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) return null;
      } catch {
        // network or tool error: retry
      }
    }
    return null;
  };

  // name[extras]==version+local ; marker  # comment
  const LINE = /^([a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)\s*(?:\[[^\]]*\])?\s*={2,3}\s*v?([^\s;#+]+)(?:\+[a-z0-9._-]+)?\s*(?:[;#].*)?$/i;
  // PEP 440 public version. Rejects wildcards such as 2.*, which OSV would silently match to nothing.
  const VERSION = /^(\d+!)?\d+(\.\d+)*([-_.]?(alpha|beta|preview|pre|rc|a|b|c)[-_.]?\d*)?(-\d+|[-_.]?(post|rev|r)[-_.]?\d*)?([-_.]?dev[-_.]?\d*)?$/i;

  const check = async (line) => {
    const match = LINE.exec(String(line).trim());
    if (!match || !VERSION.test(match[2])) return "unknown";
    const name = match[1].toLowerCase().replace(/[-_.]+/g, "-");

    let pageToken;
    for (let page = 0; page < 10; page++) {
      const reply = await call({
        route_id: "osv:post:/v1/query",
        headers: { "content-type": "application/json" },
        body: {
          package: { name, ecosystem: "PyPI" },
          version: match[2],
          ...(pageToken ? { page_token: pageToken } : {}),
        },
      });
      if (!reply) return "unknown";
      const body = reply.body;

      if (Array.isArray(body?.vulns) && body.vulns.some((v) => v && !v.withdrawn)) return "BLOCK";
      if (reply.body_truncated) {
        // Packages with many advisories give big replies. A cut-off one still proves
        // there are vulnerabilities if the list has started.
        const text = typeof body === "string" ? body : JSON.stringify(body ?? null);
        return /"vulns"\s*:\s*\[\s*\{/.test(text) ? "BLOCK" : "unknown";
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) return "unknown";
      if (body.next_page_token) {
        pageToken = body.next_page_token;
        continue;
      }
      // OSV answers {} when there are no vulnerabilities.
      return Array.isArray(body.vulns) || Object.keys(body).length === 0 ? "ok" : "unknown";
    }
    return "unknown";
  };

  const result = Object.fromEntries(packages.map((p) => [p, "unknown"]));
  const queue = Object.keys(result);
  const worker = async () => {
    while (queue.length && Date.now() < deadline) {
      const line = queue.shift();
      result[line] = await check(line);
    }
  };
  await Promise.all(Array.from({ length: 10 }, worker));
  return result;
}
