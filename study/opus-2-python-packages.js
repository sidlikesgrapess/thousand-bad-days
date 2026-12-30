async (packages) => {
  // "BLOCK" = OSV lists a vulnerability, "ok" = the release exists and OSV lists none,
  // "unknown" = could not be established. A release gate must not treat "unknown" as "ok".
  const deadline = Date.now() + 12000;

  // Returns the reply only on HTTP 200, otherwise null. Retries timeouts, 429 and 5xx.
  const call = async (request, timeoutMs) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const left = deadline - Date.now();
      if (left < 200) return null;
      let timer;
      try {
        const timeout = new Promise((resolve) => {
          timer = setTimeout(resolve, Math.min(timeoutMs, left));
        });
        const reply = await Promise.race([produck.call(request), timeout]);
        if (reply?.status === 200) return reply;
        if (reply?.status < 500 && ![408, 429].includes(reply.status)) return null;
      } catch {
        // retry
      } finally {
        clearTimeout(timer);
      }
      await new Promise((resolve) => setTimeout(resolve, 300 * 2 ** attempt));
    }
    return null;
  };

  // true = has vulnerabilities, false = has none, null = undecided
  const isVulnerable = async (name, version) => {
    let pageToken;
    for (let page = 0; page < 5; page++) {
      const reply = await call({
        route_id: "osv:post:/v1/query",
        headers: { "content-type": "application/json" },
        body: {
          package: { name, ecosystem: "PyPI" },
          version,
          ...(pageToken && { page_token: pageToken }),
        },
      }, 5000);
      const body = reply?.body;
      if (!body) return null;
      // A long list may arrive cut off as text; one listed entry is enough to block.
      if (typeof body === "string") return /"vulns"\s*:\s*\[\s*\{/.test(body) ? true : null;
      if (Array.isArray(body.vulns) && body.vulns.some((v) => !v.withdrawn)) return true;
      // OSV answers {} when it has nothing. Any other shape is not a clean result.
      const expected = ["vulns", "next_page_token"];
      if (reply.body_truncated || Object.keys(body).some((key) => !expected.includes(key))) return null;
      if (!body.next_page_token) return false;
      pageToken = body.next_page_token;
    }
    return null;
  };

  // OSV also answers {} for misspelled packages and versions that do not exist,
  // so an empty answer only counts once PyPI confirms the release.
  const existsOnPyPI = async (name, version) => {
    const reply = await call({
      route_id: "firecrawl:post:/scrape",
      headers: { "content-type": "application/json" },
      body: {
        url: `https://pypi.org/pypi/${name}/${encodeURIComponent(version)}/json`,
        formats: ["rawHtml"],
        onlyMainContent: false,
      },
    }, 9000);
    // A release document starts with {"info":{...}; a missing one is {"message":"Not Found"}.
    return /info(?:\\*"|&quot;)\s*:\s*\{/.test(JSON.stringify(reply?.body ?? ""));
  };

  const check = async (requirement) => {
    // name[extras]==version ; marker. Ranges and wildcards do not name one version.
    const match = /^\s*([a-z0-9][a-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*={2,3}\s*(\d[a-z0-9._!+-]*)\s*(?:;.*)?$/i
      .exec(requirement);
    if (!match) return "unknown";
    const name = match[1].toLowerCase().replace(/[-_.]+/g, "-");
    const version = match[2];

    const vulnerable = await isVulnerable(name, version);
    if (vulnerable) return "BLOCK";
    if (vulnerable === null) return "unknown";
    return (await existsOnPyPI(name, version)) ? "ok" : "unknown";
  };

  const verdicts = new Map(packages.map((item) => [item, "unknown"]));
  const queue = [...verdicts.keys()];
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (queue.length) {
      const item = queue.shift();
      verdicts.set(item, await check(item));
    }
  }));
  return Object.fromEntries(verdicts);
}
