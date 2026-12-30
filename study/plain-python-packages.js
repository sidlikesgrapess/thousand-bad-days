async (packages) => {
  const verdicts = {};
  for (const spec of packages) {
    const [name, version] = spec.split("==");
    const { body } = await produck.call({
      route_id: "osv:post:/v1/query",
      body: { package: { name, ecosystem: "PyPI" }, version },
    });
    verdicts[spec] = (body.vulns || []).length ? "BLOCK" : "ok";
  }
  return verdicts;
}
