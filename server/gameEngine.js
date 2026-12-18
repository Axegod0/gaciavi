import crypto from 'node:crypto';

export const DEFAULT_CONFIG = Object.freeze({
  startingBudget: 20,
  slotCount: 5,
  auctionSeconds: 10,
  extendSeconds: 5,
  maxTimerSeconds: 20,
  reserveOnePerSlot: true
});

export const PLAYER_COLORS = Object.freeze([
  '#25F4EE', // TikTok Cyan
  '#FE2C55', // TikTok Magenta
  '#FFD166', // Gold
  '#A855F7', // Neon Purple
  '#22C55E', // Emerald
  '#FF8A00', // Tangerine
  '#38BDF8', // Sky
  '#F472B6', // Pink
  '#C084FC', // Lavender
  '#FACC15'  // Yellow
]);

export const PLAYER_AVATARS = Object.freeze([
  '🦊', '🐸', '🦁', '🐼', '🦄', '🐙', '🐯', '👽', '🤠', '😈'
]);

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 4) {
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += ROOM_CODE_CHARS[crypto.randomInt(0, ROOM_CODE_CHARS.length)];
  }
  return code;
}

function sanitizeVideoMeta(videoMeta = {}) {
  const id = typeof videoMeta.id === 'string' && videoMeta.id.trim()
    ? videoMeta.id.trim().slice(0, 80)
    : `vid_${crypto.randomBytes(4).toString('hex')}`;
  const authorRaw = typeof videoMeta.author === 'string' ? videoMeta.author.trim() : '';
  const author = authorRaw
    ? (authorRaw.startsWith('@') ? authorRaw : `@${authorRaw}`).slice(0, 48)
    : '@tiktok';
  const caption = typeof videoMeta.caption === 'string'
    ? videoMeta.caption.trim().slice(0, 140)
    : '';
  const videoUrl = typeof videoMeta.videoUrl === 'string' && /^https?:\/\//i.test(videoMeta.videoUrl.trim())
    ? videoMeta.videoUrl.trim().slice(0, 400)
    : '';
  const thumbnail = typeof videoMeta.thumbnail === 'string' &&
    (videoMeta.thumbnail.startsWith('data:image/') || /^https?:\/\//i.test(videoMeta.thumbnail))
    ? videoMeta.thumbnail
    : null;

  return { id, author, caption, videoUrl, thumbnail };
}

export class GameRoom {
  constructor(options = {}) {
    this.code = options.code || generateRoomCode();
    this.version = options.version ?? 0;
    this.config = { ...DEFAULT_CONFIG, ...(options.config || {}) };
    this.phase = 'LOBBY';
    this.players = [];
    this.turnIndex = 0;
    this.roundNumber = 0;
    this.auction = null;
    this.lastResult = null;
    this.votes = new Map();
    this.results = null;

    this._onChange = typeof options.onChange === 'function' ? options.onChange : null;
    this._onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;
    this._now = typeof options.nowFn === 'function' ? options.nowFn : () => Date.now();
    this.updatedAt = this._now();
    this._setTimeout = typeof options.setTimeoutFn === 'function' ? options.setTimeoutFn : setTimeout;
    this._clearTimeout = typeof options.clearTimeoutFn === 'function' ? options.clearTimeoutFn : clearTimeout;
    this._disableTimers = Boolean(options.disableTimers);
    this._auctionTimer = null;
  }

  _emitChange() {
    this.version += 1;
    this.updatedAt = this._now();
    if (this._onChange) {
      this._onChange(this);
    }
  }

  _emitEvent(event, payload = {}) {
    if (this._onEvent) {
      this._onEvent(event, payload, this);
    }
  }

  _clearAuctionTimer() {
    if (this._auctionTimer !== null) {
      this._clearTimeout(this._auctionTimer);
      this._auctionTimer = null;
    }
  }

  _scheduleAuctionTimer(endsAt, now = this._now()) {
    this._clearAuctionTimer();
    if (this._disableTimers) return;
    const delayMs = Math.max(0, endsAt - now);
    this._auctionTimer = this._setTimeout(() => {
      this._auctionTimer = null;
      if (this.phase === 'AUCTION') {
        this.resolveAuction(this._now());
      }
    }, delayMs);
  }

  checkExpiredAuction(now = this._now()) {
    if (this.phase === 'AUCTION' && this.auction && now >= this.auction.endsAt) {
      return this.resolveAuction(now);
    }
    return { ok: false, expired: false };
  }

  destroy() {
    this._clearAuctionTimer();
  }

  updateConfig(patch = {}) {
    if (this.phase !== 'LOBBY') {
      return { ok: false, error: 'Ayarlar sadece lobideyken değiştirilebilir.' };
    }

    const next = { ...this.config };
    if (patch.startingBudget !== undefined) {
      const val = Number(patch.startingBudget);
      if (!Number.isInteger(val) || val < 1 || val > 500) {
        return { ok: false, error: 'Başlangıç bütçesi 1 ile 500 TL arasında tam sayı olmalıdır.' };
      }
      next.startingBudget = val;
    }
    if (patch.slotCount !== undefined) {
      const val = Number(patch.slotCount);
      if (!Number.isInteger(val) || val < 1 || val > 12) {
        return { ok: false, error: 'Slot sayısı 1 ile 12 arasında tam sayı olmalıdır.' };
      }
      next.slotCount = val;
    }
    if (patch.auctionSeconds !== undefined) {
      const val = Number(patch.auctionSeconds);
      if (!Number.isInteger(val) || val < 3 || val > 60) {
        return { ok: false, error: 'İhale süresi 3 ile 60 saniye arasında olmalıdır.' };
      }
      next.auctionSeconds = val;
    }
    if (patch.extendSeconds !== undefined) {
      const val = Number(patch.extendSeconds);
      if (!Number.isInteger(val) || val < 1 || val > 30) {
        return { ok: false, error: 'Uzatma süresi 1 ile 30 saniye arasında olmalıdır.' };
      }
      next.extendSeconds = val;
    }
    if (patch.maxTimerSeconds !== undefined) {
      const val = Number(patch.maxTimerSeconds);
      if (!Number.isInteger(val) || val < next.auctionSeconds || val > 90) {
        return { ok: false, error: 'Maksimum süre, ihale süresinden küçük ve 90 saniyeden büyük olamaz.' };
      }
      next.maxTimerSeconds = val;
    }
    if (patch.reserveOnePerSlot !== undefined) {
      next.reserveOnePerSlot = Boolean(patch.reserveOnePerSlot);
    }

    if (next.maxTimerSeconds < next.auctionSeconds) {
      next.maxTimerSeconds = next.auctionSeconds;
    }

    if (next.reserveOnePerSlot && next.startingBudget < next.slotCount) {
      return {
        ok: false,
        error: `Slot rezervi açıkken başlangıç bütçesi (${next.startingBudget}₺) en az slot sayısı (${next.slotCount}) kadar olmalıdır.`
      };
    }

    this.config = next;
    for (const p of this.players) {
      p.budget = next.startingBudget;
    }
    this._emitChange();
    return { ok: true, config: { ...this.config } };
  }

  joinPlayer({ name, avatar, playerId } = {}) {
    if (playerId) {
      const existing = this.players.find((p) => p.id === playerId);
      if (existing) {
        existing.connected = true;
        if (avatar && typeof avatar === 'string' && avatar.trim()) {
          existing.avatar = avatar.trim().slice(0, 8);
        }
        this._emitChange();
        return { ok: true, player: existing, reconnected: true };
      }
    }

    if (this.phase !== 'LOBBY') {
      return { ok: false, error: 'Oyun şu an devam ediyor. Yeni oyuncular sadece lobide katılabilir.' };
    }

    const cleanName = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
    if (!cleanName || cleanName.length < 1 || cleanName.length > 18) {
      return { ok: false, error: 'İsim 1 ile 18 karakter arasında olmalıdır.' };
    }

    const duplicate = this.players.find((p) => p.name.toLowerCase() === cleanName.toLowerCase());
    if (duplicate) {
      return { ok: false, error: `"${cleanName}" ismi zaten alınmış. Başka bir isim seç!` };
    }

    if (this.players.length >= 16) {
      return { ok: false, error: 'Oda dolu (maksimum 16 oyuncu).' };
    }

    const idx = this.players.length;
    const player = {
      id: `p_${crypto.randomBytes(5).toString('hex')}`,
      name: cleanName,
      color: PLAYER_COLORS[idx % PLAYER_COLORS.length],
      avatar: (typeof avatar === 'string' && avatar.trim()) ? avatar.trim().slice(0, 8) : PLAYER_AVATARS[idx % PLAYER_AVATARS.length],
      budget: this.config.startingBudget,
      slots: [],
      connected: true
    };

    this.players.push(player);
    this._emitChange();
    return { ok: true, player, reconnected: false };
  }

  setPlayerConnected(playerId, connected) {
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return false;
    if (player.connected === connected) return true;
    player.connected = Boolean(connected);
    this._emitChange();
    return true;
  }

  removePlayer(playerId) {
    const idx = this.players.findIndex((p) => p.id === playerId);
    if (idx === -1) {
      return { ok: false, error: 'Oyuncu bulunamadı.' };
    }

    if (this.phase === 'LOBBY') {
      this.players.splice(idx, 1);
      // Re-index colors neatly in lobby
      this.players.forEach((p, i) => {
        p.color = PLAYER_COLORS[i % PLAYER_COLORS.length];
      });
      if (this.turnIndex >= this.players.length) {
        this.turnIndex = 0;
      }
      this._emitChange();
      return { ok: true, removed: true };
    }

    // During an active game, mark disconnected or remove if host kicks
    const removedPlayer = this.players[idx];
    this.players.splice(idx, 1);

    if (this.players.length === 0) {
      this._clearAuctionTimer();
      this.auction = null;
      this.phase = 'LOBBY';
      this.turnIndex = 0;
      this._emitChange();
      return { ok: true, removed: true };
    }

    if (idx < this.turnIndex) {
      this.turnIndex -= 1;
    } else if (this.turnIndex >= this.players.length) {
      this.turnIndex = 0;
    }

    if (this.phase === 'AUCTION' && this.auction) {
      if (this.auction.highestBidderId === removedPlayer.id) {
        this.auction.highestBidderId = null;
        this.auction.currentBid = 0;
      }
      if (this.auction.turnOwnerId === removedPlayer.id) {
        const nextIdx = this.findNextEligibleIndex(this.turnIndex);
        if (nextIdx === -1) {
          this._clearAuctionTimer();
          this.auction = null;
          this.startVoting();
          return { ok: true, removed: true };
        }
        this.turnIndex = nextIdx;
        this.auction.turnOwnerId = this.players[nextIdx].id;
      }
    }

    this._emitChange();
    return { ok: true, removed: true };
  }

  shuffleTurnOrder() {
    if (this.phase !== 'LOBBY') {
      return { ok: false, error: 'Sıralama sadece lobideyken karıştırılabilir.' };
    }
    for (let i = this.players.length - 1; i > 0; i -= 1) {
      const j = crypto.randomInt(0, i + 1);
      [this.players[i], this.players[j]] = [this.players[j], this.players[i]];
    }
    this._emitChange();
    return { ok: true };
  }

  startGame() {
    if (this.players.length < 1) {
      return { ok: false, error: 'Oyunu başlatmak için en az 1 oyuncu katılmalıdır.' };
    }
    this._clearAuctionTimer();
    this.roundNumber = 0;
    this.turnIndex = 0;
    this.auction = null;
    this.lastResult = null;
    this.votes = new Map();
    this.results = null;

    for (const p of this.players) {
      p.budget = this.config.startingBudget;
      p.slots = [];
    }

    this.phase = 'BROWSING';
    this._emitChange();
    return { ok: true };
  }

  isPlayerEligible(player) {
    return Boolean(player && player.slots.length < this.config.slotCount && player.budget >= 1);
  }

  findNextEligibleIndex(fromIndex = 0) {
    if (this.players.length === 0) return -1;
    const len = this.players.length;
    const start = ((fromIndex % len) + len) % len;
    for (let step = 0; step < len; step += 1) {
      const idx = (start + step) % len;
      if (this.isPlayerEligible(this.players[idx])) {
        return idx;
      }
    }
    return -1;
  }

  getTurnOwner() {
    if (this.players.length === 0) return null;
    const player = this.players[this.turnIndex];
    if (this.isPlayerEligible(player)) return player;
    const nextIdx = this.findNextEligibleIndex(this.turnIndex);
    if (nextIdx === -1) return null;
    this.turnIndex = nextIdx;
    return this.players[nextIdx];
  }

  getMaxBidForPlayer(player) {
    if (!player) return 0;
    const remainingEmpty = this.config.slotCount - player.slots.length;
    if (remainingEmpty <= 0) return 0;
    if (this.config.reserveOnePerSlot) {
      return Math.max(0, player.budget - (remainingEmpty - 1));
    }
    return player.budget;
  }

  startAuction(videoMeta = {}, now = this._now()) {
    if (this.phase !== 'BROWSING' && this.phase !== 'ROUND_RESULT') {
      return { ok: false, error: 'Şu an yeni bir ihale başlatılamaz.' };
    }

    const turnOwner = this.getTurnOwner();
    if (!turnOwner) {
      this.startVoting();
      return { ok: false, error: 'Tüm oyuncuların slotları doldu! Oylamaya geçiliyor.' };
    }

    this.lastResult = null;
    this.roundNumber += 1;

    const durationMs = this.config.auctionSeconds * 1000;
    const endsAt = now + durationMs;

    this.phase = 'AUCTION';
    this.auction = {
      roundNumber: this.roundNumber,
      video: sanitizeVideoMeta(videoMeta),
      turnOwnerId: turnOwner.id,
      currentBid: 0,
      highestBidderId: null,
      bidHistory: [],
      startedAt: now,
      endsAt,
      durationMs,
      lastExtensionAt: null
    };

    this._scheduleAuctionTimer(endsAt, now);
    this._emitEvent('auction_start', {
      roundNumber: this.roundNumber,
      turnOwnerId: turnOwner.id,
      turnOwnerName: turnOwner.name,
      video: this.auction.video
    });
    this._emitChange();
    return { ok: true, auction: this.auction };
  }

  placeBid(playerId, amount, now = this._now()) {
    if (this.phase !== 'AUCTION' || !this.auction) {
      return { ok: false, error: 'Şu an aktif bir ihale yok.' };
    }
    if (now >= this.auction.endsAt) {
      return { ok: false, error: 'İhale süresi doldu!' };
    }

    const player = this.players.find((p) => p.id === playerId);
    if (!player) {
      return { ok: false, error: 'Oyuncu bulunamadı.' };
    }
    if (player.slots.length >= this.config.slotCount) {
      return { ok: false, error: 'Tüm slotların dolu! Daha fazla video alamazsın.' };
    }
    if (this.auction.highestBidderId === player.id) {
      return { ok: false, error: 'Zaten en yüksek teklif sende!' };
    }

    const parsedAmount = Number(amount);
    const minRequired = this.auction.currentBid === 0 ? 1 : this.auction.currentBid + 1;
    if (!Number.isInteger(parsedAmount) || parsedAmount < minRequired) {
      return { ok: false, error: `En az ${minRequired}₺ teklif vermelisin.` };
    }

    const maxAllowed = this.getMaxBidForPlayer(player);
    if (parsedAmount > maxAllowed) {
      const remainingEmpty = this.config.slotCount - player.slots.length;
      if (this.config.reserveOnePerSlot && remainingEmpty > 1 && parsedAmount <= player.budget) {
        return {
          ok: false,
          error: `Kalan ${remainingEmpty - 1} boş slotun için en az ${remainingEmpty - 1}₺ saklamalısın (Maksimum teklif: ${maxAllowed}₺).`
        };
      }
      return { ok: false, error: `Yetersiz bakiye! Maksimum teklifin: ${maxAllowed}₺.` };
    }

    this.auction.currentBid = parsedAmount;
    this.auction.highestBidderId = player.id;

    const remainingMs = Math.max(0, this.auction.endsAt - now);
    const newRemainingMs = Math.min(
      remainingMs + this.config.extendSeconds * 1000,
      this.config.maxTimerSeconds * 1000
    );
    const extendedByMs = newRemainingMs - remainingMs;

    this.auction.endsAt = now + newRemainingMs;
    this.auction.lastExtensionAt = now;
    this._scheduleAuctionTimer(this.auction.endsAt, now);

    const entry = {
      id: `b_${crypto.randomBytes(4).toString('hex')}`,
      playerId: player.id,
      playerName: player.name,
      playerAvatar: player.avatar,
      playerColor: player.color,
      amount: parsedAmount,
      timestamp: now,
      extendedBySec: Math.round(extendedByMs / 1000)
    };
    this.auction.bidHistory.unshift(entry);

    this._emitEvent('bid', entry);
    this._emitChange();
    return { ok: true, bid: entry };
  }

  skipAuction() {
    if (this.phase !== 'AUCTION' || !this.auction) {
      return { ok: false, error: 'İptal edilecek aktif bir ihale yok.' };
    }
    this._clearAuctionTimer();
    this.auction = null;
    this.roundNumber = Math.max(0, this.roundNumber - 1);
    this.phase = 'BROWSING';
    this._emitChange();
    return { ok: true };
  }

  resolveAuction(now = this._now()) {
    if (this.phase !== 'AUCTION' || !this.auction) {
      return { ok: false, error: 'Kapatılacak aktif bir ihale yok.' };
    }
    this._clearAuctionTimer();

    const auction = this.auction;
    const turnOwner = this.players.find((p) => p.id === auction.turnOwnerId) || this.getTurnOwner();
    const highestBidder = auction.highestBidderId
      ? this.players.find((p) => p.id === auction.highestBidderId)
      : null;

    let winner;
    let price;
    let wasDefaultFallback;

    if (highestBidder) {
      winner = highestBidder;
      price = auction.currentBid;
      wasDefaultFallback = false;
    } else {
      winner = turnOwner;
      price = winner ? Math.min(1, winner.budget) : 0;
      wasDefaultFallback = true;
    }

    if (winner) {
      winner.budget = Math.max(0, winner.budget - price);
      winner.slots.push({
        roundNumber: auction.roundNumber,
        video: auction.video,
        price,
        wasDefaultFallback,
        wonAt: now
      });
    }

    // Advance turn pointer to next eligible player after current turnIndex
    const nextIdx = this.findNextEligibleIndex((this.turnIndex + 1) % Math.max(1, this.players.length));
    const allFilled = nextIdx === -1;
    if (!allFilled) {
      this.turnIndex = nextIdx;
    }

    this.lastResult = {
      roundNumber: auction.roundNumber,
      video: auction.video,
      winnerId: winner ? winner.id : null,
      winnerName: winner ? winner.name : 'Bilinmiyor',
      winnerColor: winner ? winner.color : '#25F4EE',
      winnerAvatar: winner ? winner.avatar : '🎬',
      price,
      wasDefaultFallback,
      bidCount: auction.bidHistory.length,
      allFilled,
      autoNextPhase: allFilled ? 'VOTING' : 'BROWSING'
    };

    this.auction = null;
    this.phase = 'ROUND_RESULT';

    this._emitEvent('auction_end', this.lastResult);
    this._emitChange();
    return { ok: true, result: this.lastResult };
  }

  proceedAfterResult() {
    if (this.phase !== 'ROUND_RESULT') {
      return { ok: false, error: 'Şu an tur sonucu ekranında değiliz.' };
    }
    if (this.lastResult?.allFilled || this.findNextEligibleIndex(this.turnIndex) === -1) {
      return this.startVoting();
    }
    this.phase = 'BROWSING';
    this._emitChange();
    return { ok: true, phase: this.phase };
  }

  startVoting() {
    this._clearAuctionTimer();
    this.auction = null;
    this.votes = new Map();
    this.results = null;
    this.phase = 'VOTING';
    this._emitEvent('voting_start', { playerCount: this.players.length });
    this._emitChange();
    return { ok: true };
  }

  getEligibleVoters() {
    if (this.players.length <= 1) return [];
    return this.players;
  }

  submitVotes(voterId, scoresMap = {}) {
    if (this.phase !== 'VOTING') {
      return { ok: false, error: 'Şu an oylama aşamasında değiliz.' };
    }

    const voter = this.players.find((p) => p.id === voterId);
    if (!voter) {
      return { ok: false, error: 'Oyuncu bulunamadı.' };
    }

    const targets = this.players.filter((p) => p.id !== voterId);
    const cleaned = {};

    for (const target of targets) {
      const raw = scoresMap[target.id];
      const score = Number(raw);
      if (!Number.isInteger(score) || score < 1 || score > 10) {
        return {
          ok: false,
          error: `${target.name} için 1 ile 10 arasında bir puan vermelisin.`
        };
      }
      cleaned[target.id] = score;
    }

    this.votes.set(voterId, cleaned);

    const eligibleVoters = this.getEligibleVoters();
    const allSubmitted =
      eligibleVoters.length > 0 && eligibleVoters.every((p) => this.votes.has(p.id));

    if (allSubmitted) {
      this.finalizeVoting();
    } else {
      this._emitChange();
    }

    return { ok: true, allSubmitted };
  }

  finalizeVoting() {
    this._clearAuctionTimer();
    const standings = this.players.map((player) => {
      let totalScore = 0;
      let voteCount = 0;
      const breakdown = [];

      for (const [voterId, scoreObj] of this.votes.entries()) {
        if (voterId === player.id) continue;
        if (typeof scoreObj[player.id] === 'number') {
          const score = scoreObj[player.id];
          totalScore += score;
          voteCount += 1;
          const voter = this.players.find((p) => p.id === voterId);
          breakdown.push({
            voterId,
            voterName: voter ? voter.name : 'Oyuncu',
            score
          });
        }
      }

      const avgScore = voteCount > 0 ? Math.round((totalScore / voteCount) * 10) / 10 : 0;

      return {
        playerId: player.id,
        name: player.name,
        avatar: player.avatar,
        color: player.color,
        budget: player.budget,
        slotCount: player.slots.length,
        slots: player.slots,
        totalScore,
        voteCount,
        avgScore,
        breakdown
      };
    });

    standings.sort((a, b) => {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
      if (b.budget !== a.budget) return b.budget - a.budget;
      return b.slotCount - a.slotCount;
    });

    this.results = {
      standings,
      winner: standings[0] || null,
      finishedAt: this._now()
    };
    this.phase = 'RESULTS';

    this._emitEvent('results', this.results);
    this._emitChange();
    return { ok: true, results: this.results };
  }

  playAgain() {
    this._clearAuctionTimer();
    this.phase = 'LOBBY';
    this.roundNumber = 0;
    this.turnIndex = 0;
    this.auction = null;
    this.lastResult = null;
    this.votes = new Map();
    this.results = null;

    for (const p of this.players) {
      p.budget = this.config.startingBudget;
      p.slots = [];
    }

    this._emitChange();
    return { ok: true };
  }

  resetRoom() {
    this._clearAuctionTimer();
    this.code = generateRoomCode();
    this.config = { ...DEFAULT_CONFIG };
    this.phase = 'LOBBY';
    this.players = [];
    this.turnIndex = 0;
    this.roundNumber = 0;
    this.auction = null;
    this.lastResult = null;
    this.votes = new Map();
    this.results = null;

    this._emitChange();
    return { ok: true, code: this.code };
  }

  toSnapshot() {
    return {
      code: this.code,
      version: this.version,
      updatedAt: this.updatedAt,
      config: { ...this.config },
      phase: this.phase,
      players: structuredClone(this.players),
      turnIndex: this.turnIndex,
      roundNumber: this.roundNumber,
      auction: this.auction ? structuredClone(this.auction) : null,
      lastResult: this.lastResult ? structuredClone(this.lastResult) : null,
      votes: Object.fromEntries(this.votes.entries()),
      results: this.results ? structuredClone(this.results) : null
    };
  }

  hydrateFromSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    this._clearAuctionTimer();
    if (snap.code) this.code = snap.code;
    this.version = typeof snap.version === 'number' ? snap.version : 0;
    this.updatedAt = typeof snap.updatedAt === 'number' ? snap.updatedAt : this._now();
    this.config = { ...DEFAULT_CONFIG, ...(snap.config || {}) };
    this.phase = snap.phase || 'LOBBY';
    this.players = Array.isArray(snap.players) ? structuredClone(snap.players) : [];
    this.turnIndex = Number.isInteger(snap.turnIndex) ? snap.turnIndex : 0;
    this.roundNumber = Number.isInteger(snap.roundNumber) ? snap.roundNumber : 0;
    this.auction = snap.auction ? structuredClone(snap.auction) : null;
    this.lastResult = snap.lastResult ? structuredClone(snap.lastResult) : null;
    this.votes = new Map(Object.entries(snap.votes || {}));
    this.results = snap.results ? structuredClone(snap.results) : null;

    const now = this._now();
    if (this.phase === 'AUCTION' && this.auction && this.auction.endsAt > now) {
      this._scheduleAuctionTimer(this.auction.endsAt, now);
    }
  }

  static fromSnapshot(snap, options = {}) {
    const room = new GameRoom(options);
    room.hydrateFromSnapshot(snap);
    return room;
  }

  getPublicState(forPlayerId = null) {
    const now = this._now();
    const turnOwner = (this.phase === 'BROWSING' || this.phase === 'AUCTION' || this.phase === 'ROUND_RESULT')
      ? this.getTurnOwner()
      : null;

    const playersPublic = this.players.map((p, index) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      avatar: p.avatar,
      budget: p.budget,
      slots: p.slots,
      slotCount: p.slots.length,
      maxBid: this.getMaxBidForPlayer(p),
      connected: p.connected,
      isTurnOwner: turnOwner ? turnOwner.id === p.id : false,
      orderIndex: index
    }));

    const auctionPublic = this.auction
      ? {
          ...this.auction,
          remainingMs: Math.max(0, this.auction.endsAt - now)
        }
      : null;

    const votedPlayerIds = Array.from(this.votes.keys());

    return {
      code: this.code,
      version: this.version,
      phase: this.phase,
      config: { ...this.config },
      serverTime: now,
      roundNumber: this.roundNumber,
      turnIndex: this.turnIndex,
      turnOwnerId: turnOwner ? turnOwner.id : null,
      turnOwnerName: turnOwner ? turnOwner.name : null,
      players: playersPublic,
      auction: auctionPublic,
      lastResult: this.lastResult,
      voting: {
        votedPlayerIds,
        totalVoters: this.getEligibleVoters().length,
        hasVoted: forPlayerId ? this.votes.has(forPlayerId) : false
      },
      results: this.results,
      me: forPlayerId ? playersPublic.find((p) => p.id === forPlayerId) || null : null
    };
  }
}
