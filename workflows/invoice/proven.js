async (input) => {
  const { amount, currency } = input || {};
  if (typeof amount !== 'number' || !Number.isFinite(amount)) throw new Error('amount must be a finite number');
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) throw new Error('currency must be a 3-letter code');
  if (currency === 'USD') return Math.round(amount);

  const DAY = 86400000;
  const positive = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
  const fresh = (ms, maxDays) => Number.isFinite(ms) && Date.now() - ms < maxDays * DAY && ms - Date.now() < 2 * DAY;

  // Try twice; a reply counts only if every check passes.
  const attempt = async (name, fn) => {
    let last;
    for (let i = 0; i < 2; i++) {
      try { return await fn(); } catch (e) { last = e; }
    }
    throw new Error(`could not tell: ${name}: ${last && last.message}`);
  };

  const primary = attempt('frankfurter', async () => {
    const { status, body, body_truncated } = await produck.call({
      route_id: 'frankfurter:get:/rate/{base}/{quote}',
      path_params: { base: currency, quote: 'USD' },
    });
    if (status !== 200 || body_truncated || !body) throw new Error(`bad reply ${status}`);
    if (body.base !== currency || body.quote !== 'USD' || !positive(body.rate)) throw new Error('wrong or missing fields');
    if (!fresh(Date.parse(body.date), 5)) throw new Error('stale or missing date');
    return body.rate;
  });

  // Independent source. Asked with base USD and inverted, so weak currencies keep their digits.
  const second = attempt('exchangerate-api', async () => {
    const { status, body, body_truncated } = await produck.call({
      route_id: 'firecrawl:post:/scrape',
      body: { url: 'https://open.er-api.com/v6/latest/USD', formats: ['rawHtml'], maxAge: 0 },
    });
    if (status !== 200 || body_truncated || body?.data?.metadata?.statusCode !== 200) throw new Error(`bad reply ${status}`);
    const r = JSON.parse(body.data.rawHtml);
    if (r.result !== 'success' || r.base_code !== 'USD' || !positive(r.rates?.[currency])) throw new Error('wrong or missing fields');
    if (!fresh(r.time_last_update_unix * 1000, 3)) throw new Error('stale or missing date');
    return 1 / r.rates[currency];
  });

  const [a, b] = await Promise.all([primary, second]);
  if (Math.abs(a - b) / b > 0.005) throw new Error(`could not tell: sources disagree (${a} vs ${b})`);
  return Math.round(amount * a);
}
