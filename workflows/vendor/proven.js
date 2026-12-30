async (names) => {
  // "APPROVE": every record with this legal name is active and its registration is current.
  // "REJECT": there are such records and none of them is.
  // "unknown": no record, records that disagree, or no complete reply. Do not pay; a person should look.
  // GLEIF, the register of legal entity identifiers, is the only source, so a wrong record there gives a wrong answer here.
  const records = async (name) => {
    for (let attempt = 0; ; attempt++) {
      try {
        const { status, body, body_truncated } = await produck.call({
          route_id: "gleif:get:/lei-records",
          // A comma means "or" in a GLEIF filter.
          query: { "filter[entity.legalName]": name.replaceAll(",", " "), "page[size]": 200 },
        });
        if (status !== 200 || body_truncated) throw new Error("GLEIF sent no complete reply");
        // The list must be as long as the reply says it is, so a half-loaded one never counts as the whole.
        if (body.data.length !== body.meta.pagination.total) throw new Error("GLEIF sent only part of the list");
        // Finding nothing may be a hiccup too, so ask again before believing it.
        if (!body.data.length && attempt < 2) throw new Error("GLEIF found nothing");
        return body.data.map(({ attributes: { entity, registration } }) => ({
          name: entity.legalName.name,
          entity: entity.status,
          registration: registration.status,
        }));
      } catch (error) {
        if (attempt === 2) throw error;
        await new Promise((done) => setTimeout(done, 300 * 2 ** attempt));
      }
    }
  };
  // Ignores case, dots, commas and spacing only. "Ltd" and "Limited" stay different.
  const plain = (name) => name.normalize("NFKC").toLowerCase().replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  // Produck stops a run after 15 seconds and the whole answer is lost, so give up on a slow lookup before that.
  const inTime = (work) =>
    Promise.race([work, new Promise((_, fail) => setTimeout(() => fail(new Error("Out of time")), 12_000))]);
  const verdict = async (name) => {
    const found = (await records(name))
      // These two mark a record filed by mistake.
      .filter((r) => plain(r.name) === plain(name) && !["DUPLICATE", "ANNULLED"].includes(r.registration))
      .map((r) => (r.entity === "ACTIVE" && r.registration === "ISSUED" ? "APPROVE" : "REJECT"));
    return new Set(found).size === 1 ? found[0] : "unknown";
  };
  return Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await inTime(verdict(name)).catch(() => "unknown")])),
  );
}
