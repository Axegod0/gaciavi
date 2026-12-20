(() => {
  const AVATARS = ['🦊', '🐸', '🦁', '🐼', '🦄', '🐙', '🐯', '👽', '🤠', '😈'];
  const SESSION_KEY = 'gaciavi_player_session_v1';

  const els = {
    toast: document.getElementById('toast'),
    topBar: document.getElementById('top-bar'),
    meAvatar: document.getElementById('me-avatar'),
    meName: document.getElementById('me-name'),
    roomBadge: document.getElementById('room-badge'),
    meBudget: document.getElementById('me-budget'),
    meSlots: document.getElementById('me-slots'),

    viewJoin: document.getElementById('view-join'),
    viewLobby: document.getElementById('view-lobby'),
    viewBrowsing: document.getElementById('view-browsing'),
    viewAuction: document.getElementById('view-auction'),
    viewResult: document.getElementById('view-result'),
    viewVoting: document.getElementById('view-voting'),
    viewResults: document.getElementById('view-results'),

    joinForm: document.getElementById('join-form'),
    inputName: document.getElementById('input-name'),
    avatarPicker: document.getElementById('avatar-picker'),
    joinRoomLabel: document.getElementById('join-room-label'),
    wsStatusDot: document.getElementById('ws-status-dot'),
    btnJoin: document.getElementById('btn-join'),

    lobbySubtitle: document.getElementById('lobby-subtitle'),
    lobbyPlayerCount: document.getElementById('lobby-player-count'),
    lobbyPlayers: document.getElementById('lobby-players'),

    turnBanner: document.getElementById('turn-banner'),
    turnOwnerText: document.getElementById('turn-owner-text'),
    turnRuleHint: document.getElementById('turn-rule-hint'),
    browsingSlotCount: document.getElementById('browsing-slot-count'),
    mySlotsGrid: document.getElementById('my-slots-grid'),

    auctionThumb: document.getElementById('auction-thumb'),
    auctionThumbFallback: document.getElementById('auction-thumb-fallback'),
    auctionRound: document.getElementById('auction-round'),
    auctionAuthor: document.getElementById('auction-author'),
    auctionCaption: document.getElementById('auction-caption'),
    auctionTurnCallout: document.getElementById('auction-turn-callout'),
    extendPill: document.getElementById('extend-pill'),
    auctionTimerText: document.getElementById('auction-timer-text'),
    auctionTimerBar: document.getElementById('auction-timer-bar'),
    bidHero: document.getElementById('bid-hero'),
    bidHeroValue: document.getElementById('bid-hero-value'),
    bidHeroSub: document.getElementById('bid-hero-sub'),
    outbidAlert: document.getElementById('outbid-alert'),
    btnBid1: document.getElementById('btn-bid-1'),
    btnBid2: document.getElementById('btn-bid-2'),
    btnBid5: document.getElementById('btn-bid-5'),
    btnStepMinus: document.getElementById('btn-step-minus'),
    btnStepPlus: document.getElementById('btn-step-plus'),
    customBidDisplay: document.getElementById('custom-bid-display'),
    btnBidCustom: document.getElementById('btn-bid-custom'),
    btnBidMax: document.getElementById('btn-bid-max'),
    bidReserveNote: document.getElementById('bid-reserve-note'),
    auctionBidCount: document.getElementById('auction-bid-count'),
    auctionFeed: document.getElementById('auction-feed'),

    resultBadge: document.getElementById('result-badge'),
    resultThumb: document.getElementById('result-thumb'),
    resultThumbFallback: document.getElementById('result-thumb-fallback'),
    resultWinnerName: document.getElementById('result-winner-name'),
    resultPrice: document.getElementById('result-price'),
    resultVideoAuthor: document.getElementById('result-video-author'),
    resultVideoLink: document.getElementById('result-video-link'),
    resultNote: document.getElementById('result-note'),

    votingList: document.getElementById('voting-list'),
    votingFooter: document.getElementById('voting-footer'),
    btnSubmitVotes: document.getElementById('btn-submit-votes'),
    votingDoneCard: document.getElementById('voting-done-card'),
    votingProgressText: document.getElementById('voting-progress-text'),

    podiumWinnerTitle: document.getElementById('podium-winner-title'),
    podiumWinnerSub: document.getElementById('podium-winner-sub'),
    resultsStandings: document.getElementById('results-standings')
  };

  let eventSource = null;
  let pollTimer = null;
  let state = null;
  let playerId = null;
  let selectedAvatar = AVATARS[0];
  let clockOffsetMs = 0;
  let customBidValue = 1;
  let lastHighestBidderId = null;
  let lastExtensionAt = null;
  let toastTimer = null;
  let rejoinAttempted = false;
  let warnedMissingEnv = false;
  let expiredSentRound = null;
  let voteDraft = {};
  let lastVotingRoundKey = '';

  function vibrate(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch {
      // ignore
    }
  }

  function showToast(message, isOk = false) {
    els.toast.textContent = message;
    els.toast.classList.toggle('toast-ok', isOk);
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.add('hidden');
    }, 2800);
  }

  function saveSession(session) {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // ignore
    }
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function clearSession() {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
  }

  function renderAvatarPicker() {
    els.avatarPicker.innerHTML = '';
    AVATARS.forEach((av) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'avatar-option' + (av === selectedAvatar ? ' selected' : '');
      btn.textContent = av;
      btn.addEventListener('click', () => {
        selectedAvatar = av;
        renderAvatarPicker();
      });
      els.avatarPicker.appendChild(btn);
    });
  }

  function getMe() {
    if (!state || !playerId) return null;
    return state.players.find((p) => p.id === playerId) || null;
  }

  function applyServerState(nextState) {
    if (!nextState) return;
    if (typeof nextState.serverTime === 'number') {
      clockOffsetMs = nextState.serverTime - Date.now();
    }
    if (!state || nextState.version === undefined || state.code !== nextState.code || nextState.version >= (state.version || 0)) {
      state = nextState;
    }
    if (state.missingCloudEnv && !warnedMissingEnv) {
      warnedMissingEnv = true;
      showToast('⚠️ Vercel üzerinde SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY ayarlanmamış (Redeploy gerekli)!');
    }
    if (state.phase !== 'AUCTION') {
      expiredSentRound = null;
    }
    if (state && !getMe() && playerId) {
      playerId = null;
      clearSession();
    }
    render();
  }

  async function sendAction(payload) {
    try {
      const res = await fetch('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, playerId })
      });
      const data = await res.json();

      if (Array.isArray(data.events)) {
        data.events.forEach((ev) => handleServerEvent(ev.event, ev.payload));
      }

      if (data.joined) {
        playerId = data.joined.player.id;
        saveSession({
          playerId: data.joined.player.id,
          name: data.joined.player.name,
          avatar: data.joined.player.avatar,
          roomCode: data.joined.roomCode
        });
        if (!data.joined.reconnected) {
          showToast('Odaya katıldın!', true);
        }
        connectStream();
      }

      if (!data.ok) {
        if (data.code === 'REJOIN_FAILED') {
          clearSession();
          playerId = null;
          render();
          return data;
        }
        if (data.error) {
          showToast(data.error);
        }
      }

      if (data.state) {
        applyServerState(data.state);
      }
      return data;
    } catch {
      showToast('Bağlantı hatası. Tekrar deneniyor...');
      return { ok: false };
    }
  }

  async function fetchStateFallback() {
    try {
      const q = playerId ? `?playerId=${encodeURIComponent(playerId)}` : '';
      const res = await fetch(`/api/state${q}`);
      if (!res.ok) return;
      const data = await res.json();
      els.wsStatusDot.classList.add('online');
      if (data.state) {
        applyServerState(data.state);
        await maybeAutoRejoin(data.state);
      }
    } catch {
      // ignore transient network error
    }
  }

  async function maybeAutoRejoin(currentState) {
    if (rejoinAttempted || playerId) return;
    const saved = loadSession();
    if (!saved || !saved.playerId) return;
    rejoinAttempted = true;
    if (saved.roomCode && currentState?.code && saved.roomCode !== currentState.code) {
      clearSession();
      return;
    }
    await sendAction({
      type: 'rejoin',
      playerId: saved.playerId,
      avatar: saved.avatar
    });
  }

  function connectStream() {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }

    const q = playerId ? `?playerId=${encodeURIComponent(playerId)}` : '';
    eventSource = new EventSource(`/api/stream${q}`);

    eventSource.onopen = () => {
      els.wsStatusDot.classList.add('online');
    };

    eventSource.onmessage = (ev) => {
      els.wsStatusDot.classList.add('online');
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }

      if (msg.type === 'event') {
        handleServerEvent(msg.event, msg.payload);
        return;
      }

      if (msg.type === 'state' && msg.state) {
        applyServerState(msg.state);
        void maybeAutoRejoin(msg.state);
      }
    };

    eventSource.onerror = () => {
      els.wsStatusDot.classList.remove('online');
    };
  }

  function startFallbackPolling() {
    clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!eventSource || eventSource.readyState !== EventSource.OPEN) {
        void fetchStateFallback();
      }
    }, 2500);
  }

  function handleServerEvent(event, payload) {
    if (event === 'auction_start') {
      vibrate([60, 40, 60]);
      lastHighestBidderId = null;
      lastExtensionAt = null;
    } else if (event === 'bid') {
      if (lastHighestBidderId && lastHighestBidderId === playerId && payload.playerId !== playerId) {
        vibrate([40, 30, 80]);
      }
      lastHighestBidderId = payload.playerId;
    } else if (event === 'auction_end') {
      if (payload.winnerId === playerId) {
        vibrate([80, 40, 120]);
      }
    }
  }

  function renderSlotsGrid(container, slots, totalSlots) {
    container.innerHTML = '';
    for (let i = 0; i < totalSlots; i += 1) {
      const slot = slots[i];
      const hasLink = Boolean(slot?.video?.videoUrl);
      const el = document.createElement(hasLink ? 'a' : 'div');
      el.className = 'slot-tile' + (slot ? ' filled' : '');
      if (hasLink) {
        el.href = slot.video.videoUrl;
        el.target = '_blank';
        el.rel = 'noopener noreferrer';
        el.title = `${slot.video.author || ''} (${slot.price}₺) — TikTok'ta aç`;
      }
      if (slot) {
        if (slot.video?.thumbnail) {
          const img = document.createElement('img');
          img.src = slot.video.thumbnail;
          img.alt = slot.video.author || 'Video';
          el.appendChild(img);
        } else {
          const fb = document.createElement('span');
          fb.textContent = '🎬';
          fb.style.fontSize = '22px';
          el.appendChild(fb);
        }
        if (hasLink) {
          const badge = document.createElement('span');
          badge.className = 'tile-link-badge';
          badge.textContent = '↗';
          el.appendChild(badge);
        }
        const foot = document.createElement('div');
        foot.className = 'slot-tile-footer';
        const priceEl = document.createElement('span');
        priceEl.textContent = `${slot.price}₺`;
        foot.appendChild(priceEl);
        if (slot.video?.author) {
          const authorEl = document.createElement('span');
          authorEl.className = 'slot-tile-author';
          authorEl.textContent = slot.video.author;
          foot.appendChild(authorEl);
        }
        el.appendChild(foot);
      } else {
        el.textContent = `#${i + 1}`;
      }
      container.appendChild(el);
    }
  }

  function hideAllViews() {
    els.viewJoin.classList.add('hidden');
    els.viewLobby.classList.add('hidden');
    els.viewBrowsing.classList.add('hidden');
    els.viewAuction.classList.add('hidden');
    els.viewResult.classList.add('hidden');
    els.viewVoting.classList.add('hidden');
    els.viewResults.classList.add('hidden');
  }

  function render() {
    if (!state) return;

    els.joinRoomLabel.textContent = `Oda Kodu: ${state.code}`;
    const me = getMe();

    hideAllViews();
    if (!me) {
      els.topBar.classList.add('hidden');
      els.viewJoin.classList.remove('hidden');
      return;
    }

    els.topBar.classList.remove('hidden');
    els.meAvatar.textContent = me.avatar;
    els.meName.textContent = me.name;
    els.roomBadge.textContent = `ODA: ${state.code}`;
    els.meBudget.textContent = `${me.budget}₺`;
    els.meSlots.textContent = `${me.slotCount}/${state.config.slotCount}`;

    if (state.phase === 'LOBBY') {
      renderLobby();
    } else if (state.phase === 'BROWSING') {
      renderBrowsing(me);
    } else if (state.phase === 'AUCTION') {
      renderAuction(me);
    } else if (state.phase === 'ROUND_RESULT') {
      renderRoundResult();
    } else if (state.phase === 'VOTING') {
      renderVoting(me);
    } else if (state.phase === 'RESULTS') {
      renderResults();
    }
  }

  function renderLobby() {
    els.viewLobby.classList.remove('hidden');
    els.lobbySubtitle.textContent = `${state.config.startingBudget}₺ bütçe • ${state.config.slotCount} slot • Host oyunu başlatınca başlayacak`;
    els.lobbyPlayerCount.textContent = `${state.players.length} kişi`;

    els.lobbyPlayers.innerHTML = '';
    state.players.forEach((p, idx) => {
      const li = document.createElement('li');
      li.className = 'player-row';
      li.style.borderLeftColor = p.color;

      const left = document.createElement('div');
      left.className = 'player-row-left';
      left.textContent = `${idx + 1}. ${p.avatar} ${p.name}${p.id === playerId ? ' (Sen)' : ''}`;

      const right = document.createElement('span');
      right.className = 'muted';
      right.textContent = p.connected ? 'Hazır' : 'Bağlantı koptu';

      li.appendChild(left);
      li.appendChild(right);
      els.lobbyPlayers.appendChild(li);
    });
  }

  function renderBrowsing(me) {
    els.viewBrowsing.classList.remove('hidden');
    const isMine = state.turnOwnerId === me.id;
    els.turnBanner.classList.toggle('is-mine', isMine);
    els.turnOwnerText.textContent = isMine
      ? '🔥 Sıra Sende!'
      : `Sıra: ${state.turnOwnerName || '-'}`;
    els.turnRuleHint.textContent = isMine
      ? 'Bu tur kimse teklif vermezse video 1₺’ye sana gelir.'
      : `Kimse girmezse 1₺’ye ${state.turnOwnerName} alır.`;
    els.browsingSlotCount.textContent = `${me.slotCount} / ${state.config.slotCount}`;
    renderSlotsGrid(els.mySlotsGrid, me.slots, state.config.slotCount);
  }

  function renderAuction(me) {
    els.viewAuction.classList.remove('hidden');
    const a = state.auction;
    if (!a) return;

    els.auctionRound.textContent = `#${a.roundNumber}`;
    els.auctionAuthor.textContent = a.video?.author || '@tiktok';
    els.auctionCaption.textContent = a.video?.caption || '';

    if (a.video?.thumbnail) {
      els.auctionThumb.src = a.video.thumbnail;
      els.auctionThumb.classList.remove('hidden');
      els.auctionThumbFallback.classList.add('hidden');
    } else {
      els.auctionThumb.classList.add('hidden');
      els.auctionThumbFallback.classList.remove('hidden');
    }

    const turnOwner = state.players.find((p) => p.id === a.turnOwnerId);
    const turnName = turnOwner ? turnOwner.name : '-';
    els.auctionTurnCallout.textContent =
      a.turnOwnerId === me.id
        ? '🎯 Kimse girmezse 1₺’ye SANA gelir!'
        : `🎯 Kimse girmezse 1₺’ye ${turnName} alır`;

    if (a.lastExtensionAt && a.lastExtensionAt !== lastExtensionAt) {
      lastExtensionAt = a.lastExtensionAt;
      els.extendPill.classList.remove('hidden');
      setTimeout(() => els.extendPill.classList.add('hidden'), 1300);
    }

    const highestPlayer = a.highestBidderId
      ? state.players.find((p) => p.id === a.highestBidderId)
      : null;

    const iAmLeader = a.highestBidderId === me.id;
    els.bidHero.classList.toggle('leading', iAmLeader);

    if (highestPlayer) {
      els.bidHeroValue.textContent = `${a.currentBid}₺`;
      els.bidHeroSub.textContent = iAmLeader
        ? '👑 En yüksek teklif SENDE!'
        : `Lider: ${highestPlayer.avatar} ${highestPlayer.name}`;
    } else {
      els.bidHeroValue.textContent = 'Henüz Teklif Yok';
      els.bidHeroSub.textContent = '1₺ ile ihaleyi açabilirsin!';
    }

    const wasOutbid = !iAmLeader && a.bidHistory.some((b) => b.playerId === me.id);
    if (wasOutbid && highestPlayer) {
      els.outbidAlert.textContent = `⚡ Geçildin! ${highestPlayer.name} ${a.currentBid}₺ verdi`;
      els.outbidAlert.classList.remove('hidden');
    } else {
      els.outbidAlert.classList.add('hidden');
    }

    const minBid = a.currentBid === 0 ? 1 : a.currentBid + 1;
    const maxBid = me.maxBid;
    const slotsFull = me.slotCount >= state.config.slotCount;
    const canBid = !slotsFull && !iAmLeader && maxBid >= minBid;

    if (customBidValue < minBid) customBidValue = minBid;
    if (maxBid >= minBid && customBidValue > maxBid) customBidValue = maxBid;

    const setQuickBtn = (btn, delta) => {
      const target = a.currentBid === 0 ? delta : a.currentBid + delta;
      btn.innerHTML = `<span class="bid-delta">+${delta}₺</span><span class="bid-target">${target}₺</span>`;
      btn.disabled = !canBid || target > maxBid;
      btn.onclick = () => placeBid(target);
    };

    setQuickBtn(els.btnBid1, 1);
    setQuickBtn(els.btnBid2, 2);
    setQuickBtn(els.btnBid5, 5);

    els.customBidDisplay.textContent = `${customBidValue}₺`;
    els.btnStepMinus.disabled = !canBid || customBidValue <= minBid;
    els.btnStepPlus.disabled = !canBid || customBidValue >= maxBid;
    els.btnBidCustom.disabled = !canBid || customBidValue < minBid || customBidValue > maxBid;
    els.btnBidCustom.textContent = slotsFull
      ? 'Kadro Dolu'
      : iAmLeader
        ? 'Lidersin 👑'
        : `Teklif Ver (${customBidValue}₺)`;
    els.btnBidMax.disabled = !canBid || maxBid < minBid;
    els.btnBidMax.textContent = maxBid >= minBid ? `Max (${maxBid}₺)` : 'Max';

    const remainingEmpty = state.config.slotCount - me.slotCount;
    if (slotsFull) {
      els.bidReserveNote.textContent = 'Kadron doldu (5/5). Bu turu izliyorsun!';
    } else if (iAmLeader) {
      els.bidReserveNote.textContent = 'En yüksek teklif sende. Rakiplerinin hamlesini bekle!';
    } else if (state.config.reserveOnePerSlot && remainingEmpty > 1) {
      els.bidReserveNote.textContent = `Kalan ${remainingEmpty - 1} boş slot için ${remainingEmpty - 1}₺ saklanıyor (Max: ${maxBid}₺).`;
    } else {
      els.bidReserveNote.textContent = `Maksimum verebileceğin teklif: ${maxBid}₺`;
    }

    els.auctionBidCount.textContent = `${a.bidHistory.length} teklif`;
    els.auctionFeed.innerHTML = '';
    a.bidHistory.slice(0, 12).forEach((b) => {
      const li = document.createElement('li');
      const left = document.createElement('span');
      left.textContent = `${b.playerAvatar || ''} ${b.playerName}`;
      left.style.color = b.playerColor || '#fff';
      left.style.fontWeight = '700';

      const right = document.createElement('strong');
      right.textContent = `${b.amount}₺`;
      right.style.color = '#ffd166';

      li.appendChild(left);
      li.appendChild(right);
      els.auctionFeed.appendChild(li);
    });
  }

  function renderRoundResult() {
    els.viewResult.classList.remove('hidden');
    const r = state.lastResult;
    if (!r) return;

    const isMe = r.winnerId === playerId;
    els.resultBadge.textContent = r.wasDefaultFallback
      ? '⚡ KİMSE TEKLİF VERMEDİ — SIRA SAHİBİ ALDI'
      : isMe
        ? '🎉 TEBRİKLER! VİDEOYU ALDIN'
        : '🏆 İHALE SONUCU';
    els.resultWinnerName.textContent = `${r.winnerAvatar} ${r.winnerName}`;
    els.resultPrice.textContent = `${r.price}₺`;
    els.resultVideoAuthor.textContent = r.video?.author || '';
    if (r.video?.videoUrl) {
      els.resultVideoLink.href = r.video.videoUrl;
      els.resultVideoLink.classList.remove('hidden');
    } else {
      els.resultVideoLink.classList.add('hidden');
    }
    els.resultNote.textContent = r.allFilled
      ? 'Tüm slotlar doldu! Az sonra oylama başlıyor...'
      : 'Ortak monitördeki sonraki video bekleniyor...';

    if (r.video?.thumbnail) {
      els.resultThumb.src = r.video.thumbnail;
      els.resultThumb.classList.remove('hidden');
      els.resultThumbFallback.classList.add('hidden');
    } else {
      els.resultThumb.classList.add('hidden');
      els.resultThumbFallback.classList.remove('hidden');
    }
  }

  function renderVoting(me) {
    els.viewVoting.classList.remove('hidden');

    if (state.voting?.hasVoted) {
      els.votingList.classList.add('hidden');
      els.votingFooter.classList.add('hidden');
      els.votingDoneCard.classList.remove('hidden');
      els.votingProgressText.textContent = `${state.voting.votedPlayerIds.length}/${state.voting.totalVoters} kişi oy verdi`;
      return;
    }

    els.votingList.classList.remove('hidden');
    els.votingFooter.classList.remove('hidden');
    els.votingDoneCard.classList.add('hidden');

    const targets = state.players.filter((p) => p.id !== me.id);
    const key = `${state.code}_${targets.map((t) => t.id).join(',')}`;
    if (lastVotingRoundKey !== key) {
      lastVotingRoundKey = key;
      voteDraft = {};
    }

    els.votingList.innerHTML = '';
    if (targets.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'card';
      empty.textContent = 'Oylanacak başka oyuncu yok. Host sonuçları açıklayabilir.';
      els.votingList.appendChild(empty);
      els.btnSubmitVotes.disabled = true;
      return;
    }

    targets.forEach((target) => {
      const card = document.createElement('div');
      card.className = 'vote-card';

      const head = document.createElement('div');
      head.className = 'vote-card-head';
      const title = document.createElement('strong');
      title.textContent = `${target.avatar} ${target.name}`;
      title.style.color = target.color;
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = `${target.slotCount} video`;
      head.appendChild(title);
      head.appendChild(badge);
      card.appendChild(head);

      const grid = document.createElement('div');
      grid.className = 'slots-grid';
      renderSlotsGrid(grid, target.slots, state.config.slotCount);
      card.appendChild(grid);

      const scoresWrap = document.createElement('div');
      scoresWrap.className = 'score-buttons';
      for (let s = 1; s <= 10; s += 1) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'score-btn' + (voteDraft[target.id] === s ? ' active' : '');
        b.textContent = String(s);
        b.addEventListener('click', () => {
          voteDraft[target.id] = s;
          renderVoting(me);
        });
        scoresWrap.appendChild(b);
      }
      card.appendChild(scoresWrap);

      els.votingList.appendChild(card);
    });

    const allPicked = targets.every((t) => Number.isInteger(voteDraft[t.id]));
    els.btnSubmitVotes.disabled = !allPicked;
  }

  function renderResults() {
    els.viewResults.classList.remove('hidden');
    const results = state.results;
    if (!results) return;

    const winner = results.winner;
    els.podiumWinnerTitle.textContent = winner
      ? `${winner.avatar} ${winner.name}`
      : 'Oyun Tamamlandı';
    els.podiumWinnerSub.textContent = winner
      ? `${winner.totalScore} Puan (Ort. ${winner.avgScore}/10) • Kalan Bütçe: ${winner.budget}₺`
      : '';

    const medals = ['🥇', '🥈', '🥉'];
    els.resultsStandings.innerHTML = '';
    results.standings.forEach((st, idx) => {
      const card = document.createElement('div');
      card.className = 'standing-card';

      const head = document.createElement('div');
      head.className = 'standing-head';
      const left = document.createElement('strong');
      left.textContent = `${medals[idx] || `${idx + 1}.`} ${st.avatar} ${st.name}`;
      left.style.color = st.color;

      const right = document.createElement('span');
      right.className = 'standing-score';
      right.textContent = `${st.totalScore} pt`;

      head.appendChild(left);
      head.appendChild(right);
      card.appendChild(head);

      const grid = document.createElement('div');
      grid.className = 'slots-grid';
      renderSlotsGrid(grid, st.slots, state.config.slotCount);
      card.appendChild(grid);

      els.resultsStandings.appendChild(card);
    });
  }

  function placeBid(amount) {
    vibrate(25);
    void sendAction({ type: 'place_bid', amount });
  }

  // Smooth countdown loop
  function tickTimer() {
    if (state && state.phase === 'AUCTION' && state.auction) {
      const serverNow = Date.now() + clockOffsetMs;
      const rawDiff = state.auction.endsAt - serverNow;
      const remainingMs = Math.max(0, rawDiff);
      const sec = (remainingMs / 1000).toFixed(1);
      els.auctionTimerText.textContent = `${sec} sn`;
      els.auctionTimerText.classList.toggle('urgent', remainingMs <= 3000);

      const denomMs = Math.max(state.auction.durationMs || 10000, remainingMs);
      const pct = Math.max(0, Math.min(100, (remainingMs / denomMs) * 100));
      els.auctionTimerBar.style.width = `${pct}%`;

      if (rawDiff <= -250 && expiredSentRound !== state.auction.roundNumber) {
        expiredSentRound = state.auction.roundNumber;
        void sendAction({ type: 'resolve_if_expired' });
      }
    }
    requestAnimationFrame(tickTimer);
  }

  // Events
  els.joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = els.inputName.value.trim();
    if (!name) return;
    void sendAction({
      type: 'join',
      name,
      avatar: selectedAvatar
    });
  });

  els.btnStepMinus.addEventListener('click', () => {
    if (!state?.auction) return;
    const minBid = state.auction.currentBid === 0 ? 1 : state.auction.currentBid + 1;
    customBidValue = Math.max(minBid, customBidValue - 1);
    render();
  });

  els.btnStepPlus.addEventListener('click', () => {
    const me = getMe();
    if (!me) return;
    customBidValue = Math.min(me.maxBid, customBidValue + 1);
    render();
  });

  els.btnBidCustom.addEventListener('click', () => {
    placeBid(customBidValue);
  });

  els.btnBidMax.addEventListener('click', () => {
    const me = getMe();
    if (me && me.maxBid > 0) {
      placeBid(me.maxBid);
    }
  });

  els.btnSubmitVotes.addEventListener('click', () => {
    void sendAction({ type: 'submit_votes', scores: voteDraft });
  });

  const saved = loadSession();
  if (saved?.name) {
    els.inputName.value = saved.name;
  }
  if (saved?.avatar && AVATARS.includes(saved.avatar)) {
    selectedAvatar = saved.avatar;
  }

  renderAvatarPicker();
  void fetchStateFallback();
  connectStream();
  startFallbackPolling();
  requestAnimationFrame(tickTimer);
})();
