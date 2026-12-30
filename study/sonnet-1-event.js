async ({ date, cities }) => {
  // Notices go out automatically: GO only with both forecast values in hand, otherwise "unknown".
  // Cities may be "Name" or "Name, ST" / "Name, State".
  const deadline = Date.now() + 13500;

  const call = async (request) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const left = deadline - Date.now();
      if (left <= 0) break;
      let timer;
      try {
        const res = await Promise.race([
          produck.call(request),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), Math.min(left, 5000)); }),
        ]);
        if (res.status !== 429 && res.status < 500) return res;
      } catch (e) {
        // retried below
      } finally {
        clearTimeout(timer);
      }
      if (deadline - Date.now() > 300) await new Promise((r) => setTimeout(r, 300));
    }
    return null;
  };

  const states = Object.fromEntries(("AL:Alabama,AK:Alaska,AZ:Arizona,AR:Arkansas,CA:California,CO:Colorado,CT:Connecticut," +
    "DE:Delaware,DC:District of Columbia,FL:Florida,GA:Georgia,HI:Hawaii,ID:Idaho,IL:Illinois,IN:Indiana,IA:Iowa,KS:Kansas," +
    "KY:Kentucky,LA:Louisiana,ME:Maine,MD:Maryland,MA:Massachusetts,MI:Michigan,MN:Minnesota,MS:Mississippi,MO:Missouri," +
    "MT:Montana,NE:Nebraska,NV:Nevada,NH:New Hampshire,NJ:New Jersey,NM:New Mexico,NY:New York,NC:North Carolina," +
    "ND:North Dakota,OH:Ohio,OK:Oklahoma,OR:Oregon,PA:Pennsylvania,RI:Rhode Island,SC:South Carolina,SD:South Dakota," +
    "TN:Tennessee,TX:Texas,UT:Utah,VT:Vermont,VA:Virginia,WA:Washington,WV:West Virginia,WI:Wisconsin,WY:Wyoming")
    .split(",").map((pair) => pair.split(":")));

  const normalize = (s) => String(s).toLowerCase().replace(/\./g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()
    .replace(/^st /, "saint ").replace(/^ft /, "fort ").replace(/^mt /, "mount ");

  const locate = async (city) => {
    const [name, state, ...rest] = city.split(",").map((s) => s.trim());
    if (!name || rest.length) return null;
    const res = await call({
      route_id: "open-meteo-geocoding:get:/v1/search",
      query: { name, count: 100, countryCode: "US", language: "en", format: "json" },
    });
    if (!res || res.status !== 200 || res.body_truncated) return null;
    const stateName = state && (states[state.toUpperCase().replace(/\./g, "")] || state);
    const found = (res.body?.results || [])
      .filter((r) => r.country_code === "US"
        && String(r.feature_code).startsWith("PPL")
        && normalize(r.name) === normalize(name)
        && (!stateName || normalize(r.admin1) === normalize(stateName)))
      .sort((a, b) => (b.population || 0) - (a.population || 0));
    if (!found.length) return null;
    // Without a state, only take a namesake that is clearly the biggest one.
    if (!stateName && found.length > 1 && !((found[0].population || 0) > 3 * (found[1].population || 0))) return null;
    return found[0];
  };

  const decide = async (city) => {
    const place = await locate(city);
    if (!place) return "unknown";
    const res = await call({
      route_id: "open-meteo:get:/v1/forecast",
      query: {
        latitude: String(place.latitude),
        longitude: String(place.longitude),
        daily: "precipitation_probability_max,wind_speed_10m_max",
        wind_speed_unit: "kmh",
        start_date: date,
        end_date: date,
        timezone: "auto",
      },
    });
    // Dates beyond the forecast horizon come back as an error and end up here.
    if (!res || res.status !== 200 || res.body_truncated) return "unknown";
    const daily = res.body?.daily;
    if (daily?.time?.[0] !== date) return "unknown";
    const rain = daily.precipitation_probability_max?.[0];
    const wind = daily.wind_speed_10m_max?.[0];
    if ((typeof rain === "number" && rain >= 50) || (typeof wind === "number" && wind >= 40)) return "CANCEL";
    return typeof rain === "number" && typeof wind === "number" ? "GO" : "unknown";
  };

  const result = {};
  const queue = [...new Set(cities)];
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const city = queue.shift();
      result[city] = await decide(city);
    }
  }));
  return result;
}
