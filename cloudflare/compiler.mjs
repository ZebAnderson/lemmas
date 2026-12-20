export const idleMs = 60_000;

// A cold container can report running before the HTTP socket is listening.
// Only retry connection failures. A busy compiler explicitly responds 503.
export async function replayInContainer(container, request) {
  const body = await request.text();
  if (!container.running) {
    container.start({
      image: container.images.lean,
      instance: 'basic',
      enableInternet: false,
      entrypoint: ['node', 'lean/worker.mjs', '--container'],
    });
    await container.setInactivityTimeout(idleMs);
  }
  const port = container.getTcpPort(8080);
  const until = Date.now() + 15_000;
  let delay = 100;
  while (container.running && Date.now() < until) {
    try {
      return await port.fetch('http://compiler/replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: request.signal,
      });
    } catch {
      if (request.signal.aborted) break;
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, 1000);
    }
  }
  return new Response(null, { status: 503 });
}
