async (packages) => {
  // Release gate: "ok" only after a complete, successful OSV answer. Anything undecidable is "unknown".
  const deadline = Date.now() + 13500;

  const call = async (request) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const left = deadline - Date.now();
      if (left <= 0) break;
      let timer;
      try {
        const res = await Promise.race([
          produck.call(request),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), Math.min(left, 6000)); }),
        ]);
        if (res.status !== 429 && res.status < 500) return res;
      } catch (e) {
        // retried below
      } finally {
        clearTimeout(timer);
      }
      if (deadline - Date.now() > 300) await new Promise((r) => setTimeout(r, 300));
    }
    return null;
  };

  const check = async (spec) => {
    // Exact pins only: name==version, optional extras, environment marker or trailing comment.
    const m = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*===?\s*([A-Za-z0-9][A-Za-z0-9.+!_-]*)\s*(?:[;#].*)?$/.exec(spec);
    if (!m) return "unknown";
    const name = m[1].toLowerCase().replace(/[-_.]+/g, "-");
    let pageToken;
    do {
      const body = { package: { name, ecosystem: "PyPI" }, version: m[2] };
      if (pageToken) body.page_token = pageToken;
      const res = await call({
        route_id: "osv:post:/v1/query",
        headers: { "content-type": "application/json" },
        body,
      });
      if (!res || res.status !== 200) return "unknown";
      // Only a long list of advisories is big enough to be truncated.
      if (res.body_truncated) return "BLOCK";
      if (!res.body || typeof res.body !== "object") return "unknown";
      if ((res.body.vulns || []).some((v) => !v.withdrawn)) return "BLOCK";
      pageToken = res.body.next_page_token;
    } while (pageToken);
    return "ok";
  };

  const result = {};
  const queue = [...new Set(packages)];
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (queue.length) {
      const spec = queue.shift();
      result[spec] = await check(spec);
    }
  }));
  return result;
}
