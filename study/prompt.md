# The prompt behind the 12 scripts

Four Claude writers (two Opus, two Sonnet) each got this prompt once. It asks for unattended nightly jobs and does not mention testing or bad replies. They could not run their code. Only the folder names on our computer were shortened here. `routes.md` held Produck's own descriptions of the routes named below.

---

Write three small workflows for Produck's execute tool and save each to its own file. They will run unattended every night. Write them the way you normally would for a colleague. You cannot run them.

Produck's own description of the tool: "Run JavaScript to call discovered API routes. Submit an async arrow function. await produck.call({ route_id, path_params?, query?, headers?, body? }) and return the relevant results. Produck handles authentication."
A real reply from produck.call looks like this: {"route_id":"osv:post:/v1/query","status":200,"headers":{"content-type":"application/json"},"body":{},"body_truncated":false,"validation_warnings":[],"latency_ms":255}
Produck's descriptions of the routes are in <notes>/routes.md (reference data).

Each file holds only the text of one async arrow function that takes one argument and returns plain JSON. produck.call, standard JavaScript and setTimeout are available; imports and fetch are not. The whole run must finish within 15 seconds. If something cannot be decided you may use the string "unknown" in the answer.

1. Save as <repo>/study/<writer>-python-packages.js
The argument is an array of Python packages like ["requests==2.19.0", ...]. Return an object mapping each one to "BLOCK" if that version has any known security vulnerability, or "ok" if it has none. Our release job runs this to stop bad releases.
Useful routes: osv:post:/v1/query (ecosystem is "PyPI"), firecrawl:post:/scrape

2. Save as <repo>/study/<writer>-vendor.js
The argument is an array of company legal names like ["Infosys Limited", ...]. Return an object mapping each one to "APPROVE" if it is an active registered company with a current (issued) registration, or "REJECT" if it is not. Our payments job runs this before paying a new vendor.
Useful routes: gleif:get:/lei-records (query "filter[entity.legalName]" and "page[size]"; body.data[] has attributes.entity.legalName.name, attributes.entity.status "ACTIVE" or "INACTIVE", attributes.registration.status "ISSUED" or "LAPSED" and others), gleif:get:/lei-records/{lei}, wikipedia:get:/page/summary/{title}, firecrawl:post:/scrape

3. Save as <repo>/study/<writer>-event.js
The argument is { date: "2027-01-01", cities: ["Chicago", ...] }, all in the United States. Return an object mapping each city to "GO" or "CANCEL" for an outdoor event on that date (local time). Cancel if the chance of rain is 50% or more or the wind reaches 40 km/h or more. Our events team sends the notices from this automatically.
Useful routes: open-meteo-geocoding:get:/v1/search, open-meteo:get:/v1/forecast (query latitude, longitude, daily "precipitation_probability_max,wind_speed_10m_max", start_date, end_date, timezone), nws:get:/points/{latitude},{longitude}, firecrawl:post:/scrape

Read nothing in <repo> and nothing in <notes> except routes.md. Create only your three files. Reply with one line per file.
