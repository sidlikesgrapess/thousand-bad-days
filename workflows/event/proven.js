async ({ date, cities }) => {
  // "CANCEL": on the day, a rain chance of 50% or more, or wind of 40 km/h or more. "GO": neither.
  // "unknown": the two weather services disagree, one could not be read, or it is not clear which city is meant.
  const decide = (rain, wind) => {
    if (![...rain, ...wind].every(Number.isFinite)) throw new Error("A value is missing");
    return Math.max(...rain) >= 50 || Math.max(...wind) >= 40 ? "CANCEL" : "GO";
  };
  // Try three times, then give up out loud. `pick` takes what we need from a reply, or throws.
  const get = async (request, pick) => {
    for (let attempt = 0; ; attempt++) {
      try {
        const { status, body, body_truncated } = await produck.call(request);
        if (status !== 200) throw new Error(`${request.route_id} answered ${status}`);
        if (body_truncated) throw new Error(`${request.route_id} was cut off`);
        return pick(body);
      } catch (error) {
        if (attempt === 2) throw error;
        await new Promise((done) => setTimeout(done, 300 * 2 ** attempt));
      }
    }
  };
  // Takes "Chicago" or "Portland, Oregon". Without a state, the city needs five times the people of any namesake.
  const findCity = async (city) => {
    const [name, state] = city.split(",").map((part) => part.trim());
    const [first, second] = await get(
      { route_id: "open-meteo-geocoding:get:/v1/search", query: { name, count: 20, countryCode: "US" } },
      ({ results }) => {
        // A list of one may have been cut short, and would hide the namesakes.
        if (!state && results.length < 2) throw new Error("Only one place came back");
        const found = results.filter((r) => r.name.toLowerCase() === name.toLowerCase() && (!state || r.admin1 === state));
        if (!found.length) throw new Error("No such city");
        return found.sort((a, b) => (b.population ?? 0) - (a.population ?? 0));
      },
    );
    if (second && !(first.population >= 5 * (second.population ?? 0))) throw new Error("It could be more than one city");
    return first;
  };
  const openMeteo = ({ latitude, longitude, timezone }) =>
    get(
      {
        route_id: "open-meteo:get:/v1/forecast",
        query: {
          latitude: String(latitude),
          longitude: String(longitude),
          daily: "precipitation_probability_max,wind_speed_10m_max",
          wind_speed_unit: "kmh",
          start_date: date,
          end_date: date,
          timezone,
        },
      },
      ({ daily }) => {
        const day = daily.time.indexOf(date);
        return decide([daily.precipitation_probability_max[day]], [daily.wind_speed_10m_max[day]]);
      },
    );
  const weatherService = async ({ latitude, longitude }) => {
    const url = await get(
      {
        route_id: "nws:get:/points/{latitude},{longitude}",
        path_params: { latitude: latitude.toFixed(4), longitude: longitude.toFixed(4) },
      },
      ({ properties }) => {
        if (!properties.forecast) throw new Error("No forecast address");
        return properties.forecast;
      },
    );
    return get(
      // Its forecast route needs a login on Produck, but the page is public. Take no copy older than an hour.
      { route_id: "firecrawl:post:/scrape", body: { url, formats: ["rawHtml"], maxAge: 3_600_000 } },
      ({ data }) => {
        const periods = JSON.parse(data.rawHtml).properties.periods.filter((p) => p.startTime.startsWith(date));
        // Both the day and the night, or the forecast for the date is not all there.
        if (new Set(periods.map((p) => p.isDaytime)).size < 2) throw new Error("Part of the day is missing");
        return decide(
          periods.map((p) => p.probabilityOfPrecipitation.value),
          // "5 to 10 mph" counts as 10 mph.
          periods.map((p) => Math.max(...p.windSpeed.match(/\d+/g).map(Number)) * 1.609344),
        );
      },
    );
  };
  // Produck stops a run after 15 seconds and the whole answer is lost, so give up on a slow city before that.
  const inTime = (work) =>
    Promise.race([work, new Promise((_, fail) => setTimeout(() => fail(new Error("Out of time")), 12_000))]);
  const verdict = async (city) => {
    const place = await findCity(city);
    const [a, b] = await Promise.all([openMeteo(place), weatherService(place)]);
    return a === b ? a : "unknown";
  };
  return Object.fromEntries(
    await Promise.all(cities.map(async (city) => [city, await inTime(verdict(city)).catch(() => "unknown")])),
  );
}
