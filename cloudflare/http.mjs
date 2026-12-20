// Only adapt the methods used by the shared API. Keep the streaming input
// bound, origin validation and session handling in one implementation.
export async function dispatch(request, handle) {
  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers);
  headers.host = url.host;
  const req = {
    url: url.pathname + url.search,
    method: request.method,
    headers,
    socket: { remoteAddress: headers['cf-connecting-ip'] || 'unknown' },
    async *[Symbol.asyncIterator]() {
      if (request.body) yield* request.body;
    },
  };
  const output = new Headers();
  let status = 200,
    body;
  const res = {
    headersSent: false,
    setHeader: (key, value) => output.set(key, value),
    writeHead(code, fields) {
      status = code;
      for (const [key, value] of Object.entries(fields)) output.set(key, value);
      this.headersSent = true;
    },
    end(value) {
      body = value;
    },
  };
  await handle(req, res);
  return new Response(request.method === 'HEAD' ? null : body, { status, headers: output });
}
