import QRCode from 'qrcode';
import { GameRoom } from './gameEngine.js';
import { getLanIp } from './network.js';
import {
  broadcastRealtimeUpdate,
  enrichTikTokVideoMeta,
  isSupabaseConfigured,
  isVercelWithoutSupabase,
  loadRoomSnapshot,
  saveRoomSnapshot,
  subscribeRealtimeUpdates,
  uploadThumbnailIfNeeded
} from './supabaseStore.js';

export function deriveBaseUrl(requestOrOrigin, fallbackPort = 3456) {
  if (typeof requestOrOrigin === 'string' && requestOrOrigin.trim()) {
    return requestOrOrigin.trim().replace(/\/+$/, '');
  }

  if (requestOrOrigin && typeof requestOrOrigin.headers?.get === 'function') {
    const h = requestOrOrigin.headers;
    const forwardedHost = h.get('x-forwarded-host');
    const host = (forwardedHost || h.get('host') || '').split(',')[0].trim();
    const proto = (h.get('x-forwarded-proto') || '').split(',')[0].trim() ||
      (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');

    if (host) {
      return `${proto}://${host}`;
    }

    try {
      const u = new URL(requestOrOrigin.url);
      return `${u.protocol}//${u.host}`;
    } catch {
      // fall through
    }
  }

  return `http://${getLanIp()}:${fallbackPort}`;
}

export function createCoordinator(options = {}) {
  const useStore = options.useStore ?? true;
  let hydrated = false;
  let lastLoadedAt = 0;
  let cachedQrUrl = '';
  let cachedQrDataUrl = '';

  let inAction = false;
  let pendingEvents = [];
  let stateChangedInAction = false;

  const streamSubscribers = new Set();
  let realtimeUnsubscribe = null;
  let lockChain = Promise.resolve();

  function withLock(fn) {
    const next = lockChain.then(fn, fn);
    lockChain = next.catch(() => {});
    return next;
  }

  function notifyLocalSubscribers(events = []) {
    for (const listener of streamSubscribers) {
      try {
        listener({ events });
      } catch {
        // ignore broken subscriber
      }
    }
  }

  const room = new GameRoom({
    ...(options.roomOptions || {}),
    onChange: () => {
      if (inAction) {
        stateChangedInAction = true;
        return;
      }
      // Fired from internal auction timeout on a warm instance
      const snap = room.toSnapshot();
      const events = pendingEvents;
      pendingEvents = [];
      notifyLocalSubscribers(events);
      if (useStore) {
        void saveRoomSnapshot(snap)
          .then(() =>
            broadcastRealtimeUpdate({
              version: room.version,
              snapshot: snap,
              events
            })
          )
          .catch((err) => {
            console.error('[coordinator] timer persist failed:', err?.message || err);
          });
      }
    },
    onEvent: (event, payload) => {
      pendingEvents.push({ event, payload });
    }
  });

  async function ensureQrDataUrl(joinUrl) {
    if (cachedQrUrl === joinUrl && cachedQrDataUrl) {
      return cachedQrDataUrl;
    }
    try {
      cachedQrDataUrl = await QRCode.toDataURL(joinUrl, {
        width: 280,
        margin: 1,
        color: {
          dark: '#0B0D14',
          light: '#FFFFFF'
        }
      });
      cachedQrUrl = joinUrl;
    } catch {
      cachedQrDataUrl = '';
    }
    return cachedQrDataUrl;
  }

  async function getJoinInfo(baseUrl) {
    const cleanBase = deriveBaseUrl(baseUrl);
    const joinUrl = `${cleanBase}/play?room=${room.code}`;
    const qrDataUrl = await ensureQrDataUrl(joinUrl);
    return {
      roomCode: room.code,
      joinUrl,
      publicBaseUrl: cleanBase,
      isPublic: cleanBase.startsWith('https://'),
      mode: isSupabaseConfigured() ? 'supabase-cloud' : 'local',
      missingCloudEnv: isVercelWithoutSupabase(),
      qrDataUrl
    };
  }

  async function ensureHydrated(force = false) {
    if (!useStore || !isSupabaseConfigured()) {
      hydrated = true;
      return;
    }

    const now = Date.now();
    if (hydrated && !force && now - lastLoadedAt < 400) {
      return;
    }

    const snap = await loadRoomSnapshot();
    lastLoadedAt = Date.now();

    if (snap) {
      if (!hydrated || snap.code !== room.code || (snap.version || 0) > room.version) {
        room.hydrateFromSnapshot(snap);
      }
    } else if (!hydrated) {
      await saveRoomSnapshot(room.toSnapshot());
    }
    hydrated = true;
  }

  async function getStateSnapshot({ playerId = null, baseUrl, forceHydrate = false } = {}) {
    return withLock(async () => {
      await ensureHydrated(forceHydrate);
      inAction = true;
      pendingEvents = [];
      stateChangedInAction = false;

      try {
        const exp = room.checkExpiredAuction();
        const events = pendingEvents;
        pendingEvents = [];
        const changed = stateChangedInAction || Boolean(exp?.ok);

        if (changed) {
          const snap = room.toSnapshot();
          if (useStore && isSupabaseConfigured()) {
            await saveRoomSnapshot(snap);
            void broadcastRealtimeUpdate({
              version: room.version,
              snapshot: snap,
              events
            });
          }
          notifyLocalSubscribers(events);
        }

        const publicState = room.getPublicState(playerId);
        publicState.missingCloudEnv = isVercelWithoutSupabase();
        return {
          state: publicState,
          joinInfo: await getJoinInfo(baseUrl)
        };
      } finally {
        inAction = false;
        pendingEvents = [];
        stateChangedInAction = false;
      }
    });
  }

  async function performAction(msg = {}, { baseUrl } = {}) {
    return withLock(async () => {
      await ensureHydrated(true);

      // Enrich missing metadata via oEmbed and upload thumbnail to Supabase Storage CDN
      let videoPayload = msg.video;
      if (msg.type === 'start_auction' && videoPayload) {
        videoPayload = await enrichTikTokVideoMeta(videoPayload);
        videoPayload = await uploadThumbnailIfNeeded(videoPayload);
      }

      inAction = true;
      pendingEvents = [];
      stateChangedInAction = false;

      try {
        // First settle any auction that timed out while instance was cold/idle
        room.checkExpiredAuction();

        const role = msg.role === 'host' ? 'host' : 'player';
        let activePlayerId = role === 'host' ? null : (msg.playerId || null);
        let actionResult = { ok: true };
        let joinedMeta = null;

        switch (msg.type) {
          case 'join':
          case 'rejoin': {
            actionResult = room.joinPlayer({
              name: msg.name,
              avatar: msg.avatar,
              playerId: msg.playerId
            });
            if (actionResult.ok) {
              activePlayerId = actionResult.player.id;
              joinedMeta = {
                player: actionResult.player,
                reconnected: actionResult.reconnected,
                roomCode: room.code
              };
            } else {
              actionResult.code = msg.type === 'rejoin' ? 'REJOIN_FAILED' : 'JOIN_FAILED';
            }
            break;
          }
          case 'place_bid':
            if (!activePlayerId) {
              actionResult = { ok: false, error: 'Teklif vermek için önce odaya katılmalısın.' };
            } else {
              actionResult = room.placeBid(activePlayerId, msg.amount);
            }
            break;
          case 'submit_votes':
            if (!activePlayerId) {
              actionResult = { ok: false, error: 'Oy vermek için önce odaya katılmalısın.' };
            } else {
              actionResult = room.submitVotes(activePlayerId, msg.scores);
            }
            break;
          case 'resolve_if_expired':
            // Expired auctions already checked above; idempotent success
            actionResult = { ok: true };
            break;

          // Host actions
          case 'update_config':
          case 'kick_player':
          case 'shuffle_players':
          case 'start_game':
          case 'start_auction':
          case 'skip_auction':
          case 'force_end_auction':
          case 'proceed_after_result':
          case 'start_voting':
          case 'finalize_voting':
          case 'play_again':
          case 'new_room': {
            if (role !== 'host') {
              actionResult = {
                ok: false,
                error: 'Bu işlem sadece oyun yöneticisi (Host) tarafından yapılabilir.'
              };
              break;
            }
            if (msg.type === 'update_config') actionResult = room.updateConfig(msg.config);
            else if (msg.type === 'kick_player') actionResult = room.removePlayer(msg.targetPlayerId || msg.playerId);
            else if (msg.type === 'shuffle_players') actionResult = room.shuffleTurnOrder();
            else if (msg.type === 'start_game') actionResult = room.startGame();
            else if (msg.type === 'start_auction') actionResult = room.startAuction(videoPayload);
            else if (msg.type === 'skip_auction') actionResult = room.skipAuction();
            else if (msg.type === 'force_end_auction') actionResult = room.resolveAuction();
            else if (msg.type === 'proceed_after_result') actionResult = room.proceedAfterResult();
            else if (msg.type === 'start_voting') actionResult = room.startVoting();
            else if (msg.type === 'finalize_voting') actionResult = room.finalizeVoting();
            else if (msg.type === 'play_again') actionResult = room.playAgain();
            else if (msg.type === 'new_room') actionResult = room.resetRoom();
            break;
          }
          default:
            actionResult = { ok: false, error: `Bilinmeyen komut: ${msg.type}` };
        }

        const events = pendingEvents;
        pendingEvents = [];

        if (stateChangedInAction) {
          const snap = room.toSnapshot();
          if (useStore && isSupabaseConfigured()) {
            await saveRoomSnapshot(snap);
            void broadcastRealtimeUpdate({
              version: room.version,
              snapshot: snap,
              events
            });
          }
          notifyLocalSubscribers(events);
        }

        const joinInfo = await getJoinInfo(baseUrl);
        const publicState = room.getPublicState(activePlayerId);
        publicState.missingCloudEnv = isVercelWithoutSupabase();
        return {
          ok: Boolean(actionResult?.ok),
          error: actionResult?.error || null,
          code: actionResult?.code || null,
          joined: joinedMeta,
          state: publicState,
          joinInfo,
          events
        };
      } finally {
        inAction = false;
        pendingEvents = [];
        stateChangedInAction = false;
      }
    });
  }

  function ensureRealtimeSubscribed() {
    if (!useStore || !isSupabaseConfigured() || realtimeUnsubscribe) return;
    realtimeUnsubscribe = subscribeRealtimeUpdates((payload) => {
      if (!payload) return;
      const snap = payload.snapshot;
      if (snap && (snap.code !== room.code || (snap.version || 0) > room.version)) {
        room.hydrateFromSnapshot(snap);
        lastLoadedAt = Date.now();
        notifyLocalSubscribers(Array.isArray(payload.events) ? payload.events : []);
      }
    });
  }

  function addStreamSubscriber(listener) {
    streamSubscribers.add(listener);
    ensureRealtimeSubscribed();
    return () => {
      streamSubscribers.delete(listener);
      if (streamSubscribers.size === 0 && realtimeUnsubscribe) {
        realtimeUnsubscribe();
        realtimeUnsubscribe = null;
      }
    };
  }

  function destroy() {
    room.destroy();
    if (realtimeUnsubscribe) {
      realtimeUnsubscribe();
      realtimeUnsubscribe = null;
    }
    streamSubscribers.clear();
  }

  return {
    room,
    getJoinInfo,
    getStateSnapshot,
    performAction,
    addStreamSubscriber,
    destroy
  };
}

let sharedCoordinator = null;

export function getCoordinator() {
  if (!sharedCoordinator) {
    sharedCoordinator = createCoordinator({ useStore: true });
  }
  return sharedCoordinator;
}

export function setCoordinator(coord) {
  if (sharedCoordinator && sharedCoordinator !== coord) {
    sharedCoordinator.destroy();
  }
  sharedCoordinator = coord;
}

export function resetCoordinator() {
  if (sharedCoordinator) {
    sharedCoordinator.destroy();
    sharedCoordinator = null;
  }
}
