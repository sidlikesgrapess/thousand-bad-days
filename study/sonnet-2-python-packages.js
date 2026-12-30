async (packages) => {
  // "BLOCK" = OSV lists a vulnerability, "ok" = OSV lists none, "unknown" = could not check.
  // The release job should treat "unknown" as not safe to ship.
  const deadline = Date.now() + 13000;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function call(req) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const left = deadline - Date.now();
      if (left <= 0) break;
      try {
        const res = await Promise.race([produck.call(req), sleep(Math.min(left, 5000)).then(() => null)]);
        if (res && res.status !== 429 && res.status < 500) return res;
      } catch (e) {}
      await sleep(300);
    }
    return null;
  }

  async function check(spec) {
    // Only exact pins can be judged. Extras and environment markers are ignored.
    const m = /^\s*([A-Za-z0-9._-]+)\s*(?:\[[^\]]*\])?\s*===?\s*([A-Za-z0-9.+!_-]+)\s*(?:;.*)?$/.exec(spec);
    if (!m) return "unknown";
    const name = m[1].toLowerCase().replace(/[-_.]+/g, "-");
    let page_token;
    do {
      const res = await call({
        route_id: "osv:post:/v1/query",
        headers: { "content-type": "application/json" },
        body: { package: { name, ecosystem: "PyPI" }, version: m[2], ...(page_token && { page_token }) },
      });
      if (!res || res.status !== 200) return "unknown";
      // Only a response with vulnerabilities in it is big enough to be cut off.
      if (res.body_truncated) return "BLOCK";
      if (!res.body || typeof res.body !== "object") return "unknown";
      if ((res.body.vulns || []).some((v) => !v.withdrawn)) return "BLOCK";
      page_token = res.body.next_page_token;
    } while (page_token);
    return "ok";
  }

  const out = {};
  let next = 0;
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (next < packages.length) {
      const spec = packages[next++];
      out[spec] = await check(spec);
    }
  }));
  return out;
}
