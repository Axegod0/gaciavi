import { deriveBaseUrl, getCoordinator } from '../server/coordinator.js';
import { corsHeaders, jsonResponse, optionsResponse } from '../server/httpCors.js';

const MAX_STREAM_MS = 260_000;
const HEARTBEAT_MS = 15_000;

export function OPTIONS() {
  return optionsResponse();
}

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const playerId = url.searchParams.get('playerId') || null;
    const baseUrl = deriveBaseUrl(request);
    const coord = getCoordinator();

    const initial = await coord.getStateSnapshot({ playerId, baseUrl });
    const encoder = new TextEncoder();

    let cleanup = () => {};

    const stream = new ReadableStream({
      start(controller) {
        let closed = false;
        let lastVersion = initial.state.version;

        const enqueueRaw = (chunk) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            cleanup();
          }
        };

        const sendFrame = (payload) => {
          enqueueRaw(`data: ${JSON.stringify(payload)}\n\n`);
        };

        sendFrame({
          type: 'state',
          state: initial.state,
          joinInfo: initial.joinInfo
        });

        const unsubscribe = coord.addStreamSubscriber(async ({ events = [] } = {}) => {
          if (closed) return;
          for (const ev of events) {
            sendFrame({ type: 'event', event: ev.event, payload: ev.payload });
          }
          const currentVersion = coord.room.version;
          if (currentVersion !== lastVersion || events.length === 0) {
            lastVersion = currentVersion;
            const joinInfo = await coord.getJoinInfo(baseUrl);
            sendFrame({
              type: 'state',
              state: coord.room.getPublicState(playerId),
              joinInfo
            });
          }
        });

        const heartbeatTimer = setInterval(() => {
          enqueueRaw(': ping\n\n');
        }, HEARTBEAT_MS);

        const maxLifeTimer = setTimeout(() => {
          cleanup();
        }, MAX_STREAM_MS);

        const onAbort = () => {
          cleanup();
        };

        if (request.signal) {
          if (request.signal.aborted) {
            cleanup();
            return;
          }
          request.signal.addEventListener('abort', onAbort, { once: true });
        }

        cleanup = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeatTimer);
          clearTimeout(maxLifeTimer);
          unsubscribe();
          if (request.signal) {
            request.signal.removeEventListener('abort', onAbort);
          }
          try {
            controller.close();
          } catch {
            // already closed
          }
        };
      },
      cancel() {
        cleanup();
      }
    });

    return new Response(stream, {
      status: 200,
      headers: {
        ...corsHeaders({
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no'
        })
      }
    });
  } catch (err) {
    console.error('[api/stream]', err);
    return jsonResponse({ ok: false, error: 'Canlı akış başlatılamadı.' }, 500);
  }
}
