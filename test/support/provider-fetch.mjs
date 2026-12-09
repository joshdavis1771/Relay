let accepted = 0;
const rejected = new Set();

globalThis.fetch = async (url, options) => {
  if (url !== 'https://example.invalid/reply') throw new Error('Unexpected provider request');
  const { text, requestId } = JSON.parse(options.body);
  if (options.headers['Idempotency-Key'] !== requestId) return new Response(null, { status: 400 });
  if (text === 'Unknown delivery') return new Response(null, { status: 503 });
  if (text === 'Retry after rejection' && !rejected.has(requestId)) {
    rejected.add(requestId);
    return new Response(null, { status: 403 });
  }
  return Response.json({ ok: true, messageId: 'outbound-' + ++accepted });
};
