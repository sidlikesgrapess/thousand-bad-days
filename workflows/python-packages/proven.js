async (packages) => {
  // Try three times, then give up out loud. `pick` takes what we need from a reply, or throws.
  const get = async (request, pick) => {
    for (let attempt = 0; ; attempt++) {
      try {
        const { status, body, body_truncated } = await produck.call(request);
        if (status !== 200) throw new Error(`${request.route_id} answered ${status}`);
        if (body_truncated) throw new Error(`${request.route_id} was cut off`);
        return pick(body);
      } catch (error) {
        if (attempt === 2) throw error;
        await new Promise((done) => setTimeout(done, 300 * 2 ** attempt));
      }
    }
  };
  // One bad reply can look fine, so believe a list only after seeing it twice.
  const read = async (request, pick) => {
    const seen = new Set();
    for (let i = 0; i < 4; i++) {
      const ids = await get(request, pick);
      const text = ids.sort().join();
      if (seen.has(text)) return ids;
      seen.add(text);
    }
    throw new Error(`${request.route_id} keeps changing its answer`);
  };
  const plain = (version) => version.replace(/(\.0)+$/, "");
  const osv = (name, version) =>
    read(
      { route_id: "osv:post:/v1/query", body: { package: { name, ecosystem: "PyPI" }, version } },
      ({ vulns = [], next_page_token }) => {
        if (next_page_token) throw new Error("osv has more pages");
        return vulns.map(({ id }) => id);
      },
    );
  const depsDev = (name, version) =>
    read(
      {
        route_id: "firecrawl:post:/scrape",
        body: { url: `https://api.deps.dev/v3/systems/pypi/packages/${name}/versions/${version}`, formats: ["rawHtml"] },
      },
      ({ data }) => {
        const page = JSON.parse(data.rawHtml);
        // deps.dev writes 3.7 as 3.7.0, which is the same version.
        if (plain(page.versionKey.version) !== plain(version)) throw new Error("deps.dev sent another version");
        return page.advisoryKeys.map(({ id }) => id);
      },
    );
  // Produck stops a run after 15 seconds and the whole answer is lost, so give up on a slow service before that.
  const inTime = (work) =>
    Promise.race([work, new Promise((_, fail) => setTimeout(() => fail(new Error("Out of time")), 12_000))]);
  // Any known hole blocks. "ok" needs both services to answer, and both to find nothing.
  const verdict = async (spec) => {
    const [name, version] = spec.split("==");
    // Without a version, OSV lists the holes of every version there ever was.
    if (!version) return "unknown";
    const [a, b] = await Promise.allSettled([inTime(osv(name, version)), inTime(depsDev(name, version))]);
    if (a.value?.length || b.value?.length) return "BLOCK";
    return a.value && b.value ? "ok" : "unknown";
  };
  return Object.fromEntries(await Promise.all(packages.map(async (spec) => [spec, await verdict(spec)])));
}
