import { deriveBaseUrl, getCoordinator } from '../server/coordinator.js';
import { corsHeaders, jsonResponse, optionsResponse } from '../server/httpCors.js';
import { isVercelWithoutSupabase } from '../server/supabaseStore.js';

const MAX_STREAM_MS = 260_000;
const HEARTBEAT_MS = 15_000;
const SYNC_POLL_MS = 2_000;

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
        let lastCode = initial.state.code;
        let syncing = false;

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
          const currentCode = coord.room.code;
          if (currentVersion !== lastVersion || currentCode !== lastCode || events.length === 0) {
            lastVersion = currentVersion;
            lastCode = currentCode;
            const joinInfo = await coord.getJoinInfo(baseUrl);
            const publicState = coord.room.getPublicState(playerId);
            publicState.missingCloudEnv = isVercelWithoutSupabase();
            sendFrame({
              type: 'state',
              state: publicState,
              joinInfo
            });
          }
        });

        const syncTimer = setInterval(async () => {
          if (closed || syncing) return;
          syncing = true;
          try {
            const snap = await coord.getStateSnapshot({
              playerId,
              baseUrl,
              forceHydrate: true
            });
            if (
              !closed &&
              (snap.state.code !== lastCode || snap.state.version !== lastVersion)
            ) {
              lastCode = snap.state.code;
              lastVersion = snap.state.version;
              sendFrame({
                type: 'state',
                state: snap.state,
                joinInfo: snap.joinInfo
              });
            }
          } catch {
            // ignore transient sync error
          } finally {
            syncing = false;
          }
        }, SYNC_POLL_MS);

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
          clearInterval(syncTimer);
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
