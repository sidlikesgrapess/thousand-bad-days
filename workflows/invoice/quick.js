async (input) => {
  const { amount, currency } = input;
  const { status, body } = await produck.call({
    route_id: 'frankfurter:get:/rate/{base}/{quote}',
    path_params: { base: currency, quote: 'USD' },
  });
  if (status !== 200) throw new Error(`rate lookup failed: ${status}`);
  return Math.round(amount * body.rate);
}
