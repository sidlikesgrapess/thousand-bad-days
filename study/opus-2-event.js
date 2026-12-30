async ({ date, cities }) => {
  // "CANCEL" = rain chance >= 50% or wind >= 40 km/h, "GO" = both known and below,
  // "unknown" = no usable forecast or unclear which city is meant. Send no notice on "unknown".
  const MAX_RAIN_PERCENT = 50;
  const MAX_WIND_KMH = 40;
  const deadline = Date.now() + 12000;

  // Returns the body of a complete HTTP 200 reply, otherwise null. Retries timeouts, 429 and 5xx.
  const get = async (route_id, query) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const left = deadline - Date.now();
      if (left < 200) return null;
      let timer;
      try {
        const timeout = new Promise((resolve) => {
          timer = setTimeout(resolve, Math.min(5000, left));
        });
        const reply = await Promise.race([produck.call({ route_id, query }), timeout]);
        if (reply?.status === 200) return reply.body_truncated ? null : reply.body;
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

  const STATES = Object.fromEntries((
    "AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|" +
    "DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|" +
    "KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|" +
    "MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|" +
    "NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|" +
    "PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|" +
    "VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming"
  ).split("|").map((s) => [s.slice(0, 2), s.slice(3)]));

  // "Portland, OR", "Portland OR" and "Portland, Oregon" -> { name: "Portland", state: "Oregon" }
  const parseCity = (city) => {
    const text = city.trim().replace(/\bD\.\s?C\.?$/i, "DC");
    const short = /^(.+?)[,\s]+([A-Z]{2})$/.exec(text);
    if (short && STATES[short[2]]) return { name: short[1], state: STATES[short[2]] };
    const [name, ...rest] = text.split(",");
    return { name: name.trim(), state: rest.join(",").trim() };
  };

  const normalize = (name) =>
    String(name ?? "").toLowerCase().replace(/[.'’]/g, "").replace(/^saint /, "st ")
      .replace(/^new york city$/, "new york").replace(/^washington,? dc$/, "washington")
      .replace(/[\s-]+/g, " ").trim();

  // The places the name may reasonably mean: the largest, plus any at least a tenth its size.
  const locate = async (city) => {
    const { name, state } = parseCity(city);
    const body = await get("open-meteo-geocoding:get:/v1/search", {
      name, count: "50", countryCode: "US", language: "en", format: "json",
    });
    const places = (body?.results ?? []).filter((p) =>
      p.country_code === "US" &&
      String(p.feature_code).startsWith("PPL") &&
      normalize(p.name) === normalize(name) &&
      (!state || normalize(p.admin1) === normalize(state)));
    const largest = Math.max(0, ...places.map((p) => p.population ?? 0));
    return places.filter((p) => (p.population ?? 0) >= largest / 10);
  };

  const judge = async ({ latitude, longitude }) => {
    const body = await get("open-meteo:get:/v1/forecast", {
      latitude: String(latitude),
      longitude: String(longitude),
      daily: "precipitation_probability_max,wind_speed_10m_max",
      wind_speed_unit: "kmh",
      timezone: "auto", // the city's own time zone, so the day is the local day
      start_date: date,
      end_date: date,
    });
    const daily = body?.daily;
    if (daily?.time?.[0] !== date) return "unknown";
    // Values are null when the date is beyond the forecast range; null must not read as 0.
    const rain = daily.precipitation_probability_max?.[0];
    const wind = daily.wind_speed_10m_max?.[0];
    if (Number.isFinite(rain) && rain >= MAX_RAIN_PERCENT) return "CANCEL";
    if (Number.isFinite(wind) && wind >= MAX_WIND_KMH) return "CANCEL";
    return Number.isFinite(rain) && Number.isFinite(wind) ? "GO" : "unknown";
  };

  const check = async (city) => {
    const places = await locate(city);
    if (!places.length || places.length > 6) return "unknown";
    // With several candidate cities, answer only if the verdict is the same for all of them.
    const verdicts = new Set(await Promise.all(places.map(judge)));
    return verdicts.size === 1 ? [...verdicts][0] : "unknown";
  };

  const verdicts = new Map(cities.map((city) => [city, "unknown"]));
  const queue = [...verdicts.keys()];
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const city = queue.shift();
      verdicts.set(city, await check(city));
    }
  }));
  return Object.fromEntries(verdicts);
}
