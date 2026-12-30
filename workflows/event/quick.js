async ({ date, cities }) => {
  // "unknown" when the city cannot be pinned down, the date has no forecast yet
  // (Open-Meteo covers about 16 days ahead), or a lookup failed.
  const MAX_RAIN_PERCENT = 50;
  const MAX_WIND_KMH = 40;

  const deadline = Date.now() + 12500;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Returns a complete status-200 reply body, or null if none arrived in time.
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
        if (reply?.status === 200) return reply.body_truncated ? null : reply.body;
        const status = reply?.status;
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) return null;
      } catch {
        // network or tool error: retry
      }
    }
    return null;
  };

  const STATES = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
    CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia",
    HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas",
    KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts",
    MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
    NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico",
    NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma",
    OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
    SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
    WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  };

  const normalize = (text) =>
    String(text ?? "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f.'\u2019]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .replace(/^saint /, "st ")
      .replace(/^ft /, "fort ");

  // "Portland", "Portland, OR", "Portland OR", "Portland, Oregon, USA" -> { name, state }
  const parse = (city) => {
    const text = city.trim().replace(/,\s*(USA|U\.S\.A\.|US|U\.S\.|United States)$/i, "").replace(/\bD\.C\.?$/i, "DC");
    const match = /^(.+?)\s*,\s*([^,]+)$/.exec(text) ?? /^(.+?)\s+([A-Z]{2})$/.exec(text);
    let name = match ? match[1] : text;
    if (/^(new york city|nyc)$/i.test(name)) name = "New York";
    const state = match ? STATES[match[2].toUpperCase()] ?? match[2] : null;
    return { name, state };
  };

  // Places the city could mean: the largest match, plus any at least a tenth its size.
  const locate = async (city) => {
    const { name, state } = parse(city);
    const body = await call({
      route_id: "open-meteo-geocoding:get:/v1/search",
      query: { name, count: 20, language: "en", countryCode: "US" },
    });
    const matches = (Array.isArray(body?.results) ? body.results : []).filter(
      (p) =>
        p.country_code === "US" &&
        String(p.feature_code).startsWith("PPL") &&
        normalize(p.name) === normalize(name) &&
        (!state || normalize(p.admin1) === normalize(state)) &&
        Number.isFinite(p.latitude) &&
        Number.isFinite(p.longitude)
    );
    const largest = Math.max(0, ...matches.map((p) => p.population ?? 0));
    return matches.filter((p) => (p.population ?? 0) >= largest / 10);
  };

  const decide = async (place) => {
    const body = await call({
      route_id: "open-meteo:get:/v1/forecast",
      query: {
        latitude: String(place.latitude),
        longitude: String(place.longitude),
        daily: "precipitation_probability_max,wind_speed_10m_max",
        wind_speed_unit: "kmh",
        timezone: "auto", // the place's own local day
        start_date: date,
        end_date: date,
      },
    });
    const daily = body?.daily;
    const day = Array.isArray(daily?.time) ? daily.time.indexOf(date) : -1;
    if (day < 0) return "unknown";
    const rain = daily.precipitation_probability_max?.[day];
    const wind = daily.wind_speed_10m_max?.[day];
    // Number.isFinite also rejects null, which Open-Meteo sends when it has no value.
    if (Number.isFinite(rain) && rain >= MAX_RAIN_PERCENT) return "CANCEL";
    if (Number.isFinite(wind) && wind >= MAX_WIND_KMH) return "CANCEL";
    return Number.isFinite(rain) && Number.isFinite(wind) ? "GO" : "unknown";
  };

  const check = async (city) => {
    const places = await locate(city);
    if (places.length === 0 || places.length > 8) return "unknown";
    // For a name like "Springfield", answer only if every candidate gives the same answer.
    const verdicts = new Set(await Promise.all(places.map(decide)));
    return verdicts.size === 1 ? [...verdicts][0] : "unknown";
  };

  const result = Object.fromEntries(cities.map((c) => [c, "unknown"]));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return result;
  const queue = Object.keys(result);
  const worker = async () => {
    while (queue.length && Date.now() < deadline) {
      const city = queue.shift();
      result[city] = await check(city);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return result;
}
