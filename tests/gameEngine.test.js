import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

import { GameRoom } from '../server/gameEngine.js';
import { createCoordinator } from '../server/coordinator.js';
import { createGameServer } from '../server/index.js';
import {
  enrichTikTokVideoMeta,
  isSupabaseConfigured,
  isVercelWithoutSupabase,
  resetMemorySnapshot
} from '../server/supabaseStore.js';

function makeManualClock(start = 1_000_000) {
  let now = start;
  let nextId = 1;
  const timers = new Map();

  return {
    nowFn: () => now,
    setTimeoutFn: (fn, delay) => {
      const id = nextId++;
      timers.set(id, { fn, runAt: now + delay });
      return id;
    },
    clearTimeoutFn: (id) => {
      timers.delete(id);
    },
    advance(ms) {
      now += ms;
      for (const [id, entry] of Array.from(timers.entries())) {
        if (entry.runAt <= now) {
          timers.delete(id);
          entry.fn();
        }
      }
    }
  };
}

test('1. Lobby join, duplicate name rejection, reconnect by playerId, and config update', () => {
  const room = new GameRoom({ code: 'TEST' });

  const j1 = room.joinPlayer({ name: 'Ali', avatar: '🦊' });
  assert.equal(j1.ok, true);
  assert.equal(j1.reconnected, false);
  assert.equal(j1.player.budget, 20);

  const dup = room.joinPlayer({ name: 'ali', avatar: '🐸' });
  assert.equal(dup.ok, false);

  room.setPlayerConnected(j1.player.id, false);
  assert.equal(room.players[0].connected, false);

  const recon = room.joinPlayer({ playerId: j1.player.id, avatar: '🦁' });
  assert.equal(recon.ok, true);
  assert.equal(recon.reconnected, true);
  assert.equal(room.players[0].connected, true);
  assert.equal(room.players[0].avatar, '🦁');

  const badCfg = room.updateConfig({ startingBudget: 3, slotCount: 5, reserveOnePerSlot: true });
  assert.equal(badCfg.ok, false);

  const goodCfg = room.updateConfig({ startingBudget: 25, slotCount: 5 });
  assert.equal(goodCfg.ok, true);
  assert.equal(room.players[0].budget, 25);

  room.destroy();
});

test('2. Turn rotation across rounds and 1 TL no-bid fallback to turn owner', () => {
  const clock = makeManualClock();
  const room = new GameRoom({
    nowFn: clock.nowFn,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn
  });

  const a = room.joinPlayer({ name: 'Ali' }).player;
  const b = room.joinPlayer({ name: 'Mehmet' }).player;
  const c = room.joinPlayer({ name: 'Ayşe' }).player;

  assert.equal(room.startGame().ok, true);
  assert.equal(room.getTurnOwner().id, a.id);

  // Round 1: nobody bids -> goes to Ali for 1 TL
  assert.equal(room.startAuction({ id: 'v1', author: '@creator1' }).ok, true);
  clock.advance(10_000);

  assert.equal(room.phase, 'ROUND_RESULT');
  assert.equal(room.lastResult.winnerId, a.id);
  assert.equal(room.lastResult.price, 1);
  assert.equal(room.lastResult.wasDefaultFallback, true);
  assert.equal(a.budget, 19);
  assert.equal(a.slots.length, 1);

  assert.equal(room.proceedAfterResult().ok, true);
  assert.equal(room.phase, 'BROWSING');
  assert.equal(room.getTurnOwner().id, b.id);

  // Round 2: nobody bids -> goes to Mehmet for 1 TL
  assert.equal(room.startAuction({ id: 'v2', author: '@creator2' }).ok, true);
  clock.advance(10_000);
  assert.equal(room.lastResult.winnerId, b.id);
  assert.equal(room.lastResult.price, 1);
  assert.equal(b.budget, 19);

  room.proceedAfterResult();
  assert.equal(room.getTurnOwner().id, c.id);

  // Round 3: Ayşe gets turn -> then cycles back to Ali
  assert.equal(room.startAuction({ id: 'v3', author: '@creator3' }).ok, true);
  clock.advance(10_000);
  assert.equal(room.lastResult.winnerId, c.id);
  room.proceedAfterResult();
  assert.equal(room.getTurnOwner().id, a.id);

  room.destroy();
});

test('3. Active bidding, self-outbid prevention, +5s timer extension capped at maxTimerSeconds', () => {
  const clock = makeManualClock();
  const room = new GameRoom({
    nowFn: clock.nowFn,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn
  });

  const a = room.joinPlayer({ name: 'Ali' }).player;
  const b = room.joinPlayer({ name: 'Mehmet' }).player;
  room.startGame();

  room.startAuction({ id: 'v1', author: '@dansci' });
  const initialEndsAt = room.auction.endsAt;

  // Advance 2s (8s left)
  clock.advance(2_000);
  const bid1 = room.placeBid(a.id, 1);
  assert.equal(bid1.ok, true);
  assert.equal(bid1.bid.extendedBySec, 5);
  assert.equal(room.auction.endsAt, initialEndsAt + 5_000);

  // Self-outbid must be rejected
  const selfBid = room.placeBid(a.id, 2);
  assert.equal(selfBid.ok, false);
  assert.match(selfBid.error, /Zaten en yüksek teklif sende/i);

  // Multiple rapid bids cap remaining time at maxTimerSeconds (20s)
  assert.equal(room.placeBid(b.id, 3).ok, true); // 13 + 5 = 18s
  const bid3 = room.placeBid(a.id, 4); // 18 + 5 -> capped at 20s!
  assert.equal(bid3.ok, true);
  assert.equal(room.auction.endsAt - clock.nowFn(), 20_000);

  // Wait 19s -> still active; wait +1s -> resolves to Ali at 4 TL
  clock.advance(19_000);
  assert.equal(room.phase, 'AUCTION');
  clock.advance(1_000);
  assert.equal(room.phase, 'ROUND_RESULT');
  assert.equal(room.lastResult.winnerId, a.id);
  assert.equal(room.lastResult.price, 4);
  assert.equal(room.lastResult.wasDefaultFallback, false);
  assert.equal(a.budget, 16);

  room.destroy();
});

test('4. Budget reservation rule prevents soft-lock across 5 slots', () => {
  const clock = makeManualClock();
  const room = new GameRoom({
    nowFn: clock.nowFn,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn
  });

  const a = room.joinPlayer({ name: 'Ali' }).player;
  const b = room.joinPlayer({ name: 'Mehmet' }).player;
  room.startGame();

  assert.equal(room.getMaxBidForPlayer(a), 16);
  room.startAuction({ id: 'v1' });

  const tooHigh = room.placeBid(a.id, 17);
  assert.equal(tooHigh.ok, false);
  assert.match(tooHigh.error, /saklamalısın/i);

  assert.equal(room.placeBid(a.id, 16).ok, true);
  clock.advance(15_000);
  assert.equal(a.budget, 4);
  assert.equal(a.slots.length, 1);

  assert.equal(room.getMaxBidForPlayer(a), 1);
  assert.equal(room.getMaxBidForPlayer(b), 16);

  room.destroy();
});

test('5. Full-slot skipping, skipAuction, auto-voting, 1-10 scoring, and playAgain', () => {
  const clock = makeManualClock();
  const room = new GameRoom({
    config: { startingBudget: 10, slotCount: 2, auctionSeconds: 5, extendSeconds: 5, maxTimerSeconds: 10 },
    nowFn: clock.nowFn,
    setTimeoutFn: clock.setTimeoutFn,
    clearTimeoutFn: clock.clearTimeoutFn
  });

  const a = room.joinPlayer({ name: 'Ali' }).player;
  const b = room.joinPlayer({ name: 'Mehmet' }).player;
  room.startGame();

  assert.equal(room.startAuction({ id: 'skip_me' }).ok, true);
  assert.equal(room.skipAuction().ok, true);
  assert.equal(room.phase, 'BROWSING');
  assert.equal(room.roundNumber, 0);
  assert.equal(room.getTurnOwner().id, a.id);

  // Round 1: Ali wins for 2 TL
  room.startAuction({ id: 'v1' });
  room.placeBid(a.id, 2);
  clock.advance(10_000);
  room.proceedAfterResult();

  // Round 2: Ali outbids & fills 2/2 slots
  assert.equal(room.getTurnOwner().id, b.id);
  room.startAuction({ id: 'v2' });
  room.placeBid(a.id, 1);
  clock.advance(10_000);
  assert.equal(a.slots.length, 2);
  room.proceedAfterResult();

  assert.equal(room.getTurnOwner().id, b.id);

  // Round 3: Ali cannot bid anymore; Mehmet gets it for 1 TL
  room.startAuction({ id: 'v3' });
  assert.equal(room.placeBid(a.id, 1).ok, false);
  clock.advance(5_000);
  room.proceedAfterResult();

  // Round 4: Mehmet gets 2/2 slots -> allFilled -> VOTING
  assert.equal(room.getTurnOwner().id, b.id);
  room.startAuction({ id: 'v4' });
  clock.advance(5_000);
  assert.equal(room.lastResult.allFilled, true);
  room.proceedAfterResult();
  assert.equal(room.phase, 'VOTING');

  assert.equal(room.submitVotes(a.id, { [b.id]: 11 }).ok, false);
  assert.equal(room.submitVotes(a.id, { [b.id]: 9 }).ok, true);
  assert.equal(room.phase, 'VOTING');
  assert.equal(room.submitVotes(b.id, { [a.id]: 6 }).ok, true);
  assert.equal(room.phase, 'RESULTS');

  assert.equal(room.results.winner.playerId, b.id);
  assert.equal(room.results.standings[0].totalScore, 9);
  assert.equal(room.results.standings[1].totalScore, 6);

  room.playAgain();
  assert.equal(room.phase, 'LOBBY');
  assert.equal(room.players.length, 2);
  assert.equal(a.budget, 10);
  assert.equal(a.slots.length, 0);

  room.destroy();
});

test('6. Snapshot serialization (toSnapshot/fromSnapshot) & serverless checkExpiredAuction', () => {
  let fakeNow = 500_000;
  const room1 = new GameRoom({
    nowFn: () => fakeNow,
    disableTimers: true
  });

  const a = room1.joinPlayer({ name: 'Ece' }).player;
  const b = room1.joinPlayer({ name: 'Can' }).player;
  room1.startGame();
  room1.startAuction({ id: 'snap_vid', author: '@snap' });
  room1.placeBid(b.id, 4);

  const snap = room1.toSnapshot();
  room1.destroy();

  // Restore on a fresh serverless instance at a later timestamp after auction ends
  fakeNow += 25_000;
  const room2 = GameRoom.fromSnapshot(snap, {
    nowFn: () => fakeNow,
    disableTimers: true
  });

  assert.equal(room2.code, snap.code);
  assert.equal(room2.version, snap.version);
  assert.equal(room2.phase, 'AUCTION');

  const resolved = room2.checkExpiredAuction(fakeNow);
  assert.equal(resolved.ok, true);
  assert.equal(room2.phase, 'ROUND_RESULT');
  assert.equal(room2.lastResult.winnerId, b.id);
  assert.equal(room2.lastResult.price, 4);
  assert.equal(room2.players.find((p) => p.id === b.id).budget, 16);
  assert.equal(room2.players.find((p) => p.id === a.id).budget, 20);

  room2.destroy();
});

test('7. End-to-end HTTP + SSE server test via Vercel api/*.js handlers (Host & 2 Players)', async () => {
  resetMemorySnapshot();
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;

  const coord = createCoordinator({ useStore: false });
  const srv = await createGameServer({
    port: 0,
    lanIp: '127.0.0.1',
    loadEnv: false,
    useStore: false,
    coordinator: coord
  });
  const baseUrl = `http://127.0.0.1:${srv.port}`;

  try {
    const infoRes = await fetch(`${baseUrl}/api/info`);
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.roomCode, srv.room.code);
    assert.match(info.qrDataUrl, /^data:image\/png;base64,/);

    const playRes = await fetch(`${baseUrl}/play`);
    assert.equal(playRes.status, 200);
    const monitorRes = await fetch(`${baseUrl}/monitor`);
    assert.equal(monitorRes.status, 200);

    // Connect SSE stream as Host
    const sseAbort = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/stream?role=host`, {
      signal: sseAbort.signal
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    const sseMessages = [];
    let sseBuffer = '';

    const pumpSse = (async () => {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = sseBuffer.indexOf('\n\n')) !== -1) {
            const block = sseBuffer.slice(0, idx);
            sseBuffer = sseBuffer.slice(idx + 2);
            for (const line of block.split('\n')) {
              if (line.startsWith('data:')) {
                sseMessages.push(JSON.parse(line.slice(5).trim()));
              }
            }
          }
        }
      } catch {
        // aborted on close
      }
    })();

    const waitForSse = (pred, timeoutMs = 3000) =>
      new Promise((resolve, reject) => {
        const start = Date.now();
        const check = () => {
          const hit = sseMessages.find(pred);
          if (hit) return resolve(hit);
          if (Date.now() - start > timeoutMs) {
            return reject(new Error('Timeout waiting for SSE message'));
          }
          setTimeout(check, 20);
        };
        check();
      });

    await waitForSse((m) => m.type === 'state');

    const postAction = async (payload) => {
      const r = await fetch(`${baseUrl}/api/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      return r.json();
    };

    const j1 = await postAction({ type: 'join', name: 'Ece', avatar: '🦊' });
    const j2 = await postAction({ type: 'join', name: 'Can', avatar: '🐸' });
    assert.equal(j1.ok, true);
    assert.equal(j2.ok, true);

    const p1Id = j1.joined.player.id;
    const p2Id = j2.joined.player.id;

    const started = await postAction({ type: 'start_game', role: 'host' });
    assert.equal(started.ok, true);
    assert.equal(started.state.phase, 'BROWSING');

    const auc = await postAction({
      type: 'start_auction',
      role: 'host',
      video: { id: 'tt_999', author: '@testuser', caption: 'E2E video' }
    });
    assert.equal(auc.ok, true);
    assert.equal(auc.state.phase, 'AUCTION');

    const bid = await postAction({ type: 'place_bid', playerId: p2Id, amount: 3 });
    assert.equal(bid.ok, true);
    assert.equal(bid.state.auction.currentBid, 3);

    // Verify Host SSE stream received the bid state update in real time
    await waitForSse((m) => m.type === 'state' && m.state?.auction?.currentBid === 3);

    const ended = await postAction({ type: 'force_end_auction', role: 'host' });
    assert.equal(ended.ok, true);
    assert.equal(ended.state.phase, 'ROUND_RESULT');
    assert.equal(ended.state.lastResult.winnerId, p2Id);
    assert.equal(ended.state.lastResult.price, 3);

    // Jump to voting & verify scores + new_room
    await postAction({ type: 'start_voting', role: 'host' });
    await postAction({ type: 'submit_votes', playerId: p1Id, scores: { [p2Id]: 10 } });
    const votedAll = await postAction({ type: 'submit_votes', playerId: p2Id, scores: { [p1Id]: 7 } });
    assert.equal(votedAll.state.phase, 'RESULTS');
    assert.equal(votedAll.state.results.winner.playerId, p2Id);

    const newRoom = await postAction({ type: 'new_room', role: 'host' });
    assert.equal(newRoom.ok, true);
    assert.equal(newRoom.state.phase, 'LOBBY');
    assert.equal(newRoom.state.players.length, 0);
    assert.notEqual(newRoom.state.code, info.roomCode);

    sseAbort.abort();
    await pumpSse;
  } finally {
    await srv.close();
    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;
    if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }
});

test('8. Backward-compatible /ws bridge and Vercel/Supabase env diagnostics', async () => {
  resetMemorySnapshot();
  const savedEnv = {
    VERCEL: process.env.VERCEL,
    SUPABASE_URL: process.env.SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY
  };

  try {
    delete process.env.SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SECRET_KEY;
    process.env.VERCEL = '1';
    assert.equal(isSupabaseConfigured(), false);
    assert.equal(isVercelWithoutSupabase(), true);

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SECRET_KEY = 'secret_key_test';
    assert.equal(isSupabaseConfigured(), true);
    assert.equal(isVercelWithoutSupabase(), false);

    delete process.env.VERCEL;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;

    const coord = createCoordinator({ useStore: false });
    const srv = await createGameServer({
      port: 0,
      lanIp: '127.0.0.1',
      loadEnv: false,
      useStore: false,
      coordinator: coord
    });

    try {
      const connectWs = (role) =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws?role=${role}`);
          const inbox = [];
          ws.on('message', (raw) => inbox.push(JSON.parse(String(raw))));
          ws.once('open', () => resolve({ ws, inbox }));
          ws.once('error', reject);
        });

      const waitWs = (inbox, pred) =>
        new Promise((resolve, reject) => {
          const t0 = Date.now();
          const check = () => {
            const hit = inbox.find(pred);
            if (hit) return resolve(hit);
            if (Date.now() - t0 > 3000) return reject(new Error('WS timeout'));
            setTimeout(check, 20);
          };
          check();
        });

      const host = await connectWs('host');
      const player = await connectWs('player');
      await waitWs(host.inbox, (m) => m.type === 'state');

      player.ws.send(JSON.stringify({ type: 'join', name: 'Deniz', avatar: '🦁' }));
      await waitWs(player.inbox, (m) => m.type === 'joined');

      host.ws.send(JSON.stringify({ type: 'start_game' }));
      await waitWs(player.inbox, (m) => m.type === 'state' && m.state?.phase === 'BROWSING');

      host.ws.send(JSON.stringify({ type: 'start_auction', video: { id: 'ws_v1', author: '@ws' } }));
      await waitWs(player.inbox, (m) => m.type === 'state' && m.state?.phase === 'AUCTION');

      player.ws.send(JSON.stringify({ type: 'place_bid', amount: 2 }));
      const bidState = await waitWs(host.inbox, (m) => m.type === 'state' && m.state?.auction?.currentBid === 2);
      assert.equal(bidState.state.auction.currentBid, 2);

      host.ws.close();
      player.ws.close();
    } finally {
      await srv.close();
    }
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('9. enrichTikTokVideoMeta upgrades /@_/video/<id> via oEmbed and fails safely on errors', async () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    const rawMeta = {
      id: '7523073662925278494',
      author: '@tiktok',
      caption: '',
      videoUrl: 'https://www.tiktok.com/@_/video/7523073662925278494',
      thumbnail: null
    };

    const enriched = await enrichTikTokVideoMeta(rawMeta, {
      fetchFn: async () => ({
        ok: true,
        async json() {
          return {
            author_unique_id: 'harika_icerik',
            title: 'Efsane TikTok videosu',
            thumbnail_url: 'https://p16-sign.tiktokcdn.com/cover.jpg'
          };
        }
      })
    });

    assert.equal(enriched.author, '@harika_icerik');
    assert.equal(enriched.caption, 'Efsane TikTok videosu');
    assert.equal(enriched.videoUrl, 'https://www.tiktok.com/@harika_icerik/video/7523073662925278494');
    assert.equal(enriched.thumbnail, 'https://p16-sign.tiktokcdn.com/cover.jpg');

    // Fails gracefully without throwing when oEmbed throws
    const fallback = await enrichTikTokVideoMeta(rawMeta, {
      fetchFn: async () => {
        throw new Error('Network down');
      }
    });
    assert.equal(fallback.videoUrl, rawMeta.videoUrl);
    assert.equal(fallback.author, '@tiktok');
  } finally {
    if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;
    if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }
});
