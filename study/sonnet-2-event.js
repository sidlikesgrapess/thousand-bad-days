async ({ date, cities }) => {
  // "CANCEL" if precipitation chance >= 50% or max sustained wind >= 40 km/h on the local date.
  // "unknown" if the city is ambiguous or there is no forecast; no notice should be sent for it.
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
      await sleep(300);
    }
    return null;
  }

  const states = Object.fromEntries(("AL:Alabama,AK:Alaska,AZ:Arizona,AR:Arkansas,CA:California,CO:Colorado,CT:Connecticut," +
    "DE:Delaware,DC:District of Columbia,FL:Florida,GA:Georgia,HI:Hawaii,ID:Idaho,IL:Illinois,IN:Indiana,IA:Iowa,KS:Kansas," +
    "KY:Kentucky,LA:Louisiana,ME:Maine,MD:Maryland,MA:Massachusetts,MI:Michigan,MN:Minnesota,MS:Mississippi,MO:Missouri," +
    "MT:Montana,NE:Nebraska,NV:Nevada,NH:New Hampshire,NJ:New Jersey,NM:New Mexico,NY:New York,NC:North Carolina," +
    "ND:North Dakota,OH:Ohio,OK:Oklahoma,OR:Oregon,PA:Pennsylvania,RI:Rhode Island,SC:South Carolina,SD:South Dakota," +
    "TN:Tennessee,TX:Texas,UT:Utah,VT:Vermont,VA:Virginia,WA:Washington,WV:West Virginia,WI:Wisconsin,WY:Wyoming")
    .split(",").map((s) => s.split(":")));

  async function locate(city) {
    // Accepts "Chicago" or "Springfield, IL" / "Springfield, Illinois".
    const [name, state] = city.split(",").map((s) => s.trim());
    const res = await call({
      route_id: "open-meteo-geocoding:get:/v1/search",
      query: { name, count: 20, countryCode: "US" },
    });
    if (!res || res.status !== 200 || res.body_truncated) return null;
    let hits = (res.body?.results || []).filter((r) => r.country_code === "US");
    if (state) {
      const full = (states[state.toUpperCase()] || state).toLowerCase();
      // Results are ranked, so the first one in the state is the main one.
      return hits.find((r) => r.admin1?.toLowerCase() === full) || null;
    }
    hits = hits.sort((a, b) => (b.population || 0) - (a.population || 0));
    if (hits.length < 2) return hits[0] || null;
    // Without a state, only accept a city that clearly dwarfs its namesakes.
    return (hits[0].population || 0) >= 4 * (hits[1].population || 1) ? hits[0] : null;
  }

  async function check(city) {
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
    const daily = res?.status === 200 && !res.body_truncated ? res.body?.daily : null;
    if (!daily || daily.time?.[0] !== date) return "unknown";
    const rain = daily.precipitation_probability_max?.[0];
    const wind = daily.wind_speed_10m_max?.[0];
    if (rain >= 50 || wind >= 40) return "CANCEL";
    return typeof rain === "number" && typeof wind === "number" ? "GO" : "unknown";
  }

  const out = {};
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < cities.length) {
      const city = cities[next++];
      out[city] = await check(city);
    }
  }));
  return out;
}
