async (companies) => {
  // "APPROVE" = GLEIF record with this legal name is ACTIVE and ISSUED.
  // "REJECT" = no such record, or it is inactive or not current.
  // "unknown" = lookup failed or the name is ambiguous; the payments job must not pay on it.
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
      await sleep(500);
    }
    return null;
  }

  // Exact legal name, ignoring case, punctuation and common abbreviations.
  const short = { ltd: "limited", pvt: "private", inc: "incorporated", corp: "corporation", co: "company" };
  const norm = (s) => String(s)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[.'’]/g, "")
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => (Object.hasOwn(short, w) ? short[w] : w))
    .join(" ");

  // The search is not an exact match, so read pages and compare names ourselves.
  async function search(name) {
    const records = [];
    let size = 20;
    for (let page = 1; page <= 5; page++) {
      const res = await call({
        route_id: "gleif:get:/lei-records",
        // A comma means OR in GLEIF filters ("Acme, Inc." would match every "Inc.").
        query: { "filter[entity.legalName]": name.replace(/,/g, " "), "page[size]": size, "page[number]": page },
      });
      if (!res || res.status !== 200) return null;
      if (res.body_truncated || !Array.isArray(res.body?.data)) {
        if (size === 5) return null;
        size = 5;
        records.length = 0;
        page = 0;
        continue;
      }
      records.push(...res.body.data);
      const last = res.body.meta?.pagination?.lastPage ?? 1;
      if (page >= last) return { records, complete: true };
    }
    return { records, complete: false };
  }

  async function check(company) {
    const want = norm(company);
    if (!want) return "unknown";
    const found = await search(company);
    if (!found) return "unknown";
    const matches = found.records
      .map((r) => r.attributes)
      .filter((a) => a?.entity && a.registration && norm(a.entity.legalName?.name) === want)
      .filter((a) => !["DUPLICATE", "ANNULLED"].includes(a.registration.status));
    const good = matches.filter((a) => a.entity.status === "ACTIVE" && a.registration.status === "ISSUED");
    // Unread pages could hold the real record or a conflicting namesake.
    if (!found.complete) return "unknown";
    if (!good.length) return "REJECT";
    // A different live company with the same name but no current registration: we can't tell which one we pay.
    const places = new Set(good.map((a) => a.entity.jurisdiction));
    const namesake = matches.some((a) => a.entity.status === "ACTIVE" && !places.has(a.entity.jurisdiction));
    return namesake ? "unknown" : "APPROVE";
  }

  const out = {};
  let next = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (next < companies.length) {
      const company = companies[next++];
      out[company] = await check(company);
    }
  }));
  return out;
}
