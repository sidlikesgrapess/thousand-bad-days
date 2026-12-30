async (names) => {
  // Payment gate: APPROVE only when every GLEIF record with exactly this legal name is ACTIVE and ISSUED.
  // Failed or incomplete lookups, and namesakes that disagree, are "unknown".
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
      if (deadline - Date.now() > 1000) await new Promise((r) => setTimeout(r, 1000));
    }
    return null;
  };

  const normalize = (s) => String(s)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/[^\p{L}\p{M}\p{N}&]+/gu, " ")
    .trim();

  const check = async (name) => {
    const wanted = normalize(name);
    if (!wanted) return "unknown";
    // A comma in a GLEIF filter value means "either of these", so it cannot be sent as is.
    const search = name.replace(/,/g, " ").replace(/\s+/g, " ").trim();
    const matches = [];
    for (let page = 1; ; page++) {
      const res = await call({
        route_id: "gleif:get:/lei-records",
        query: { "filter[entity.legalName]": search, "page[size]": 15, "page[number]": page },
      });
      if (!res || res.status !== 200 || res.body_truncated || !Array.isArray(res.body?.data)) return "unknown";
      for (const record of res.body.data) {
        const a = record.attributes;
        // DUPLICATE and ANNULLED records are clerical leftovers, not companies.
        if (normalize(a?.entity?.legalName?.name ?? "") === wanted
          && !["DUPLICATE", "ANNULLED"].includes(a.registration?.status)) matches.push(a);
      }
      const lastPage = res.body.meta?.pagination?.lastPage ?? 1;
      if (page >= lastPage) break;
      if (page >= 5) return "unknown"; // too many candidates to see them all
    }
    // With a comma removed from the search, finding nothing does not prove absence.
    if (!matches.length) return name.includes(",") ? "unknown" : "REJECT";
    const good = matches.filter((a) => a.entity.status === "ACTIVE" && a.registration?.status === "ISSUED").length;
    if (good === matches.length) return "APPROVE";
    return good === 0 ? "REJECT" : "unknown";
  };

  const result = {};
  const queue = [...new Set(names)];
  // GLEIF is rate limited, so keep concurrency low.
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const name = queue.shift();
      result[name] = await check(name);
    }
  }));
  return result;
}
