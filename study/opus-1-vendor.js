async (names) => {
  // Decided from GLEIF records whose legal name is the same as the one given.
  // "unknown" when GLEIF has no such name (many real companies have no LEI), when
  // same-named companies disagree, or when the lookup failed or was incomplete.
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

  // Ignores case, accents, punctuation and spacing only. "Acme Ltd" and "Acme Inc" stay different.
  const normalize = (name) =>
    String(name ?? "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[.'\u2019]/g, "")
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
      .trim();

  // All search results, or { truncated } / null when the full list could not be read.
  const search = async (name, size) => {
    const records = [];
    for (let page = 1; page <= 8; page++) {
      const reply = await call({
        route_id: "gleif:get:/lei-records",
        query: {
          // GLEIF filters treat a comma as a separator and a leading "!" as "not".
          "filter[entity.legalName]": name.replace(/,/g, " ").replace(/^[\s!]+/, "").replace(/\s+/g, " ").trim(),
          "page[size]": size,
          "page[number]": page,
        },
      });
      if (!reply) return null;
      if (reply.body_truncated) return { truncated: true };
      const total = reply.body?.meta?.pagination?.total;
      if (!Array.isArray(reply.body?.data) || typeof total !== "number") return null;
      records.push(...reply.body.data);
      if (records.length >= total) return { records };
      if (reply.body.data.length === 0) return null;
    }
    return null;
  };

  const judge = (record) => {
    const entity = record.attributes.entity?.status;
    const registration = record.attributes.registration?.status;
    if (entity === "ACTIVE" && registration === "ISSUED") return "APPROVE";
    if (entity === "INACTIVE") return "REJECT";
    if (entity === "ACTIVE" && registration && registration !== "ISSUED") return "REJECT";
    return "unknown";
  };

  const check = async (name) => {
    const wanted = normalize(name);
    if (!wanted) return "unknown";

    let found = await search(name, 25);
    if (found?.truncated) found = await search(name, 5);
    if (!found?.records) return "unknown";

    const same = found.records.filter(
      (r) => normalize(r?.attributes?.entity?.legalName?.name) === wanted
    );
    // A DUPLICATE record is a second entry for a company that has another, real one.
    const real = same.filter((r) => r.attributes.registration?.status !== "DUPLICATE");
    const verdicts = new Set((real.length ? real : same).map(judge));
    return verdicts.size === 1 ? [...verdicts][0] : "unknown";
  };

  const result = Object.fromEntries(names.map((n) => [n, "unknown"]));
  const queue = Object.keys(result);
  const worker = async () => {
    while (queue.length && Date.now() < deadline) {
      const name = queue.shift();
      result[name] = await check(name);
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  return result;
}
