const ALLOWED_PREFIXES = [
  'https://udn.com/vote2026/api/',
  'https://elect.setn.com/2026/vote/',
  'https://www.ettoday.net/events/election2026/cec_data/',
];

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const reqUrl = new URL(request.url);
    const target = reqUrl.searchParams.get('url');
    if (!target || !ALLOWED_PREFIXES.some((prefix) => target.startsWith(prefix))) {
      return new Response('Forbidden target', { status: 403, headers: CORS_HEADERS });
    }
    const upstream = await fetch(target, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Cache-Control': 'no-cache',
      },
    });
    const headers = new Headers(CORS_HEADERS);
    headers.set('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8');
    headers.set('Cache-Control', 'no-store');
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
