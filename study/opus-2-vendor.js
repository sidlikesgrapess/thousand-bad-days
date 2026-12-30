async (companies) => {
  // "APPROVE" = GLEIF shows the entity ACTIVE with an ISSUED registration, "REJECT" = GLEIF
  // shows it is not, "unknown" = could not be established. Do not pay on "unknown".
  const deadline = Date.now() + 12000;

  // Returns the reply only on HTTP 200, otherwise null. Retries timeouts, 429 and 5xx.
  const call = async (request) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const left = deadline - Date.now();
      if (left < 200) return null;
      let timer;
      try {
        const timeout = new Promise((resolve) => {
          timer = setTimeout(resolve, Math.min(5000, left));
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

  // Every search result for the name, or null if the full list could not be read.
  const search = async (company) => {
    const name = company.replace(/,/g, " ").replace(/\s+/g, " ").trim();
    // Smaller pages are the fallback for replies that come back truncated.
    for (const size of [20, 5]) {
      const records = [];
      for (let page = 1; page <= 5; page++) {
        const reply = await call({
          route_id: "gleif:get:/lei-records",
          query: {
            "filter[entity.legalName]": name,
            "page[size]": String(size),
            "page[number]": String(page),
          },
        });
        if (!reply) return null;
        if (reply.body_truncated) break;
        const data = reply.body?.data;
        const total = reply.body?.meta?.pagination?.total;
        if (!Array.isArray(data) || !Number.isInteger(total)) return null;
        records.push(...data);
        if (records.length >= total) return records;
        if (!data.length) return null;
      }
    }
    return null;
  };

  // Ignores case, spacing and punctuation ("Acme, Inc." = "ACME INC"), nothing more.
  const normalize = (name) =>
    String(name ?? "").normalize("NFKC").toLowerCase().replace(/[.,'’"]/g, "").replace(/\s+/g, " ").trim();

  const judge = (record) => {
    const entity = record.attributes?.entity?.status;
    const registration = record.attributes?.registration?.status;
    if (entity === "ACTIVE" && registration === "ISSUED") return "APPROVE";
    if (entity === "INACTIVE" || (registration && registration !== "ISSUED")) return "REJECT";
    return "unknown";
  };

  const check = async (company) => {
    const wanted = normalize(company);
    if (!wanted) return "unknown";
    const records = await search(company);
    if (!records) return "unknown";

    // The search is loose, so only records carrying this exact name count.
    let matches = records.filter((r) => normalize(r.attributes?.entity?.legalName?.name) === wanted);
    // Duplicate and annulled records are clerical leftovers when a proper record exists.
    const proper = matches.filter(
      (r) => !["DUPLICATE", "ANNULLED"].includes(r.attributes?.registration?.status));
    if (proper.length) matches = proper;

    // No match is "unknown": many genuine companies have never had an LEI.
    // Same-named companies with different verdicts are "unknown": the name cannot tell them apart.
    const verdicts = new Set(matches.map(judge));
    return verdicts.size === 1 ? [...verdicts][0] : "unknown";
  };

  const verdicts = new Map(companies.map((item) => [item, "unknown"]));
  const queue = [...verdicts.keys()];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const item = queue.shift();
      verdicts.set(item, await check(item));
    }
  }));
  return Object.fromEntries(verdicts);
}
