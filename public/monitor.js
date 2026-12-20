(() => {
  const els = {
    roomCode: document.getElementById('m-room-code'),
    connPill: document.getElementById('m-conn-pill'),
    lobby: document.getElementById('m-lobby'),
    stage: document.getElementById('m-stage'),
    voting: document.getElementById('m-voting'),
    results: document.getElementById('m-results'),

    netBadge: document.getElementById('m-net-badge'),
    qrImg: document.getElementById('m-qr-img'),
    joinUrl: document.getElementById('m-join-url'),
    btnCopyUrl: document.getElementById('m-btn-copy-url'),
    btnNewRoom: document.getElementById('m-btn-new-room'),
    cfgBudget: document.getElementById('cfg-budget'),
    cfgSlots: document.getElementById('cfg-slots'),
    cfgSec: document.getElementById('cfg-sec'),
    cfgExt: document.getElementById('cfg-ext'),
    btnSaveCfg: document.getElementById('m-btn-save-cfg'),
    btnShuffle: document.getElementById('m-btn-shuffle'),
    btnStart: document.getElementById('m-btn-start'),
    lobbyPlayers: document.getElementById('m-lobby-players'),

    browsingBox: document.getElementById('m-browsing-box'),
    auctionBox: document.getElementById('m-auction-box'),
    resultBox: document.getElementById('m-result-box'),
    turnOwner: document.getElementById('m-turn-owner'),
    btnManualAuction: document.getElementById('m-btn-manual-auction'),
    btnForceVoting: document.getElementById('m-btn-force-voting'),

    roundTag: document.getElementById('m-round-tag'),
    timerBig: document.getElementById('m-timer-big'),
    timerBar: document.getElementById('m-timer-bar'),
    videoThumb: document.getElementById('m-video-thumb'),
    videoAuthor: document.getElementById('m-video-author'),
    leaderAmount: document.getElementById('m-leader-amount'),
    leaderName: document.getElementById('m-leader-name'),
    bidFeed: document.getElementById('m-bid-feed'),
    btnSkip: document.getElementById('m-btn-skip'),
    btnEndNow: document.getElementById('m-btn-end-now'),

    resWinner: document.getElementById('m-res-winner'),
    resPrice: document.getElementById('m-res-price'),
    resNote: document.getElementById('m-res-note'),
    btnNextTurn: document.getElementById('m-btn-next-turn'),

    roster: document.getElementById('m-roster'),
    voteProgress: document.getElementById('m-vote-progress'),
    votingGrid: document.getElementById('m-voting-grid'),
    btnFinalize: document.getElementById('m-btn-finalize'),
    podiumSub: document.getElementById('m-podium-sub'),
    resultsGrid: document.getElementById('m-results-grid'),
    btnPlayAgain: document.getElementById('m-btn-play-again')
  };

  let eventSource = null;
  let pollTimer = null;
  let state = null;
  let joinInfo = null;
  let clockOffsetMs = 0;
  let expiredSentRound = null;

  async function copyText(text) {
    if (!text) return false;
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  }

  function applyState(nextState, nextJoinInfo) {
    if (nextJoinInfo) joinInfo = nextJoinInfo;
    if (!nextState) return;
    if (typeof nextState.serverTime === 'number') {
      clockOffsetMs = nextState.serverTime - Date.now();
    }
    if (!state || nextState.version === undefined || state.code !== nextState.code || nextState.version >= (state.version || 0)) {
      state = nextState;
    }
    if (state.phase !== 'AUCTION') {
      expiredSentRound = null;
    }
    render();
  }

  async function sendHostAction(payload) {
    try {
      const res = await fetch('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, role: 'host' })
      });
      const data = await res.json();
      if (data.state) {
        applyState(data.state, data.joinInfo);
      }
      return data;
    } catch {
      return { ok: false };
    }
  }

  async function fetchStateFallback() {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) return;
      const data = await res.json();
      els.connPill.textContent = 'Bağlı';
      els.connPill.className = 'pill pill-green';
      applyState(data.state, data.joinInfo);
    } catch {
      // ignore
    }
  }

  function connect() {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    eventSource = new EventSource('/api/stream?role=host');

    eventSource.onopen = () => {
      els.connPill.textContent = 'Bağlı';
      els.connPill.className = 'pill pill-green';
    };

    eventSource.onmessage = (ev) => {
      els.connPill.textContent = 'Bağlı';
      els.connPill.className = 'pill pill-green';
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === 'state' && msg.state) {
        applyState(msg.state, msg.joinInfo);
      }
    };

    eventSource.onerror = () => {
      els.connPill.textContent = 'Yeniden Bağlanıyor';
      els.connPill.className = 'pill pill-amber';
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

  function renderMiniSlots(slots, total) {
    const wrap = document.createElement('div');
    wrap.className = 'mini-slots';
    for (let i = 0; i < total; i += 1) {
      const s = slots[i];
      const hasLink = Boolean(s?.video?.videoUrl);
      const d = document.createElement(hasLink ? 'a' : 'div');
      d.className = 'mini-slot' + (s ? ' filled' : '');
      if (hasLink) {
        d.href = s.video.videoUrl;
        d.target = '_blank';
        d.rel = 'noopener noreferrer';
        d.title = `${s.video.author || ''} (${s.price}₺) — TikTok'ta aç`;
      }
      if (s) {
        if (s.video?.thumbnail) {
          const img = document.createElement('img');
          img.src = s.video.thumbnail;
          img.alt = s.video.author || 'Video';
          d.appendChild(img);
        } else {
          d.textContent = '🎬';
        }
        if (hasLink) {
          const badge = document.createElement('span');
          badge.className = 'mini-slot-link-badge';
          badge.textContent = '↗';
          d.appendChild(badge);
        }
        const tag = document.createElement('div');
        tag.className = 'mini-slot-footer';
        const pr = document.createElement('span');
        pr.textContent = `${s.price}₺`;
        tag.appendChild(pr);
        if (s.video?.author) {
          const au = document.createElement('span');
          au.className = 'mini-slot-author';
          au.textContent = s.video.author;
          tag.appendChild(au);
        }
        d.appendChild(tag);
      } else {
        d.textContent = i + 1;
      }
      wrap.appendChild(d);
    }
    return wrap;
  }

  function render() {
    if (!state) return;
    els.roomCode.textContent = `ODA: ${state.code}`;

    els.lobby.classList.add('hidden');
    els.stage.classList.add('hidden');
    els.voting.classList.add('hidden');
    els.results.classList.add('hidden');

    if (state.phase === 'LOBBY') {
      els.lobby.classList.remove('hidden');
      if (joinInfo?.qrDataUrl) els.qrImg.src = joinInfo.qrDataUrl;
      if (joinInfo?.joinUrl) els.joinUrl.textContent = joinInfo.joinUrl;

      if (joinInfo?.missingCloudEnv || state.missingCloudEnv) {
        els.netBadge.textContent = '⚠️ Vercel Supabase Ayarı Eksik (Redeploy Gerekli)';
        els.netBadge.className = 'pill pill-red';
      } else if (joinInfo?.mode === 'supabase-cloud' || joinInfo?.isPublic) {
        els.netBadge.textContent = '☁️ Bulut Sunucu Aktif (4G / Her İnternetten Giriş)';
        els.netBadge.className = 'pill pill-green';
      } else {
        els.netBadge.textContent = '📶 Yerel Sunucu';
        els.netBadge.className = 'pill pill-amber';
      }

      if (document.activeElement !== els.cfgBudget) els.cfgBudget.value = state.config.startingBudget;
      if (document.activeElement !== els.cfgSlots) els.cfgSlots.value = state.config.slotCount;
      if (document.activeElement !== els.cfgSec) els.cfgSec.value = state.config.auctionSeconds;
      if (document.activeElement !== els.cfgExt) els.cfgExt.value = state.config.extendSeconds;

      els.lobbyPlayers.innerHTML = '';
      state.players.forEach((p, idx) => {
        const li = document.createElement('li');
        li.style.borderLeftColor = p.color;
        const span = document.createElement('span');
        span.textContent = `${idx + 1}. ${p.avatar} ${p.name}`;
        const kick = document.createElement('button');
        kick.className = 'btn btn-ghost';
        kick.style.padding = '4px 8px';
        kick.textContent = '✕';
        kick.onclick = () => { void sendHostAction({ type: 'kick_player', playerId: p.id }); };
        li.appendChild(span);
        li.appendChild(kick);
        els.lobbyPlayers.appendChild(li);
      });
      els.btnStart.disabled = state.players.length < 1;
      return;
    }

    if (state.phase === 'BROWSING' || state.phase === 'AUCTION' || state.phase === 'ROUND_RESULT') {
      els.stage.classList.remove('hidden');
      els.browsingBox.classList.add('hidden');
      els.auctionBox.classList.add('hidden');
      els.resultBox.classList.add('hidden');

      if (state.phase === 'BROWSING') {
        els.browsingBox.classList.remove('hidden');
        els.turnOwner.textContent = state.turnOwnerName || '-';
      } else if (state.phase === 'AUCTION' && state.auction) {
        els.auctionBox.classList.remove('hidden');
        const a = state.auction;
        els.roundTag.textContent = `TUR #${a.roundNumber}`;
        els.videoAuthor.textContent = a.video?.author || '@tiktok';
        if (a.video?.thumbnail) {
          els.videoThumb.src = a.video.thumbnail;
          els.videoThumb.classList.remove('hidden');
        } else {
          els.videoThumb.classList.add('hidden');
        }

        const leader = a.highestBidderId
          ? state.players.find((p) => p.id === a.highestBidderId)
          : null;
        if (leader) {
          els.leaderAmount.textContent = `${a.currentBid}₺`;
          els.leaderName.textContent = `${leader.avatar} ${leader.name}`;
        } else {
          els.leaderAmount.textContent = 'Teklif Yok';
          const turnOwner = state.players.find((p) => p.id === a.turnOwnerId);
          els.leaderName.textContent = `Kimse girmezse 1₺ → ${turnOwner ? turnOwner.name : '-'}`;
        }

        els.bidFeed.innerHTML = '';
        a.bidHistory.slice(0, 8).forEach((b) => {
          const li = document.createElement('li');
          li.innerHTML = `<span>${b.playerAvatar || ''} ${b.playerName}</span><strong>${b.amount}₺</strong>`;
          els.bidFeed.appendChild(li);
        });
      } else if (state.phase === 'ROUND_RESULT' && state.lastResult) {
        els.resultBox.classList.remove('hidden');
        const r = state.lastResult;
        els.resWinner.textContent = `${r.winnerAvatar} ${r.winnerName}`;
        els.resPrice.textContent = `${r.price}₺`;
        els.resNote.textContent = r.wasDefaultFallback
          ? 'Kimse teklif vermediği için 1₺ karşılığında sıra sahibine gitti!'
          : `${r.bidCount} teklif sonunda ihaleyi kazandı!`;
      }

      els.roster.innerHTML = '';
      state.players.forEach((p) => {
        const card = document.createElement('div');
        card.className = 'roster-item';
        card.style.borderLeftColor = p.color;
        const top = document.createElement('div');
        top.className = 'roster-top';
        top.innerHTML = `<span>${p.isTurnOwner ? '🎯 ' : ''}${p.avatar} ${p.name}</span><span>${p.budget}₺ • ${p.slotCount}/${state.config.slotCount}</span>`;
        card.appendChild(top);
        card.appendChild(renderMiniSlots(p.slots, state.config.slotCount));
        els.roster.appendChild(card);
      });
      return;
    }

    if (state.phase === 'VOTING') {
      els.voting.classList.remove('hidden');
      els.voteProgress.textContent = `${state.voting.votedPlayerIds.length}/${state.voting.totalVoters} kişi oy verdi`;
      els.votingGrid.innerHTML = '';
      state.players.forEach((p) => {
        const card = document.createElement('div');
        card.className = 'showcase-card';
        const voted = state.voting.votedPlayerIds.includes(p.id);
        card.innerHTML = `<div class="row-between" style="margin-bottom:10px;"><strong style="color:${p.color}">${p.avatar} ${p.name}</strong><span class="pill ${voted ? 'pill-green' : 'pill-cyan'}">${voted ? 'Oyladı' : 'Bekleniyor'}</span></div>`;
        card.appendChild(renderMiniSlots(p.slots, state.config.slotCount));
        els.votingGrid.appendChild(card);
      });
      return;
    }

    if (state.phase === 'RESULTS' && state.results) {
      els.results.classList.remove('hidden');
      const w = state.results.winner;
      els.podiumSub.textContent = w ? `Kazanan: ${w.avatar} ${w.name} (${w.totalScore} Puan)` : '';
      const medals = ['🥇', '🥈', '🥉'];
      els.resultsGrid.innerHTML = '';
      state.results.standings.forEach((st, idx) => {
        const card = document.createElement('div');
        card.className = 'showcase-card';
        card.innerHTML = `<div class="row-between" style="margin-bottom:10px;"><strong style="color:${st.color}">${medals[idx] || `${idx + 1}.`} ${st.avatar} ${st.name}</strong><strong style="color:#ffd166">${st.totalScore} pt (Ort ${st.avgScore})</strong></div>`;
        card.appendChild(renderMiniSlots(st.slots, state.config.slotCount));
        els.resultsGrid.appendChild(card);
      });
    }
  }

  function tick() {
    if (state?.phase === 'AUCTION' && state.auction) {
      const now = Date.now() + clockOffsetMs;
      const rawDiff = state.auction.endsAt - now;
      const rem = Math.max(0, rawDiff);
      els.timerBig.textContent = `${(rem / 1000).toFixed(1)} sn`;
      const denom = Math.max(state.auction.durationMs || 10000, rem);
      els.timerBar.style.width = `${Math.min(100, (rem / denom) * 100)}%`;

      if (rawDiff <= -250 && expiredSentRound !== state.auction.roundNumber) {
        expiredSentRound = state.auction.roundNumber;
        void sendHostAction({ type: 'resolve_if_expired' });
      }
    }
    requestAnimationFrame(tick);
  }

  els.btnCopyUrl.onclick = async () => {
    if (!joinInfo?.joinUrl) return;
    const ok = await copyText(joinInfo.joinUrl);
    if (ok) {
      const prev = els.btnCopyUrl.textContent;
      els.btnCopyUrl.textContent = '✅ Kopyalandı!';
      setTimeout(() => {
        els.btnCopyUrl.textContent = prev;
      }, 1500);
    }
  };
  els.btnNewRoom.onclick = () => {
    void sendHostAction({ type: 'new_room' });
  };
  els.btnSaveCfg.onclick = () => {
    void sendHostAction({
      type: 'update_config',
      config: {
        startingBudget: Number(els.cfgBudget.value),
        slotCount: Number(els.cfgSlots.value),
        auctionSeconds: Number(els.cfgSec.value),
        extendSeconds: Number(els.cfgExt.value)
      }
    });
  };
  els.btnShuffle.onclick = () => { void sendHostAction({ type: 'shuffle_players' }); };
  els.btnStart.onclick = () => { void sendHostAction({ type: 'start_game' }); };
  els.btnManualAuction.onclick = () => {
    void sendHostAction({
      type: 'start_auction',
      video: { id: `demo_${Date.now()}`, author: '@ornek_tiktok', caption: 'Test videosu' }
    });
  };
  els.btnForceVoting.onclick = () => { void sendHostAction({ type: 'start_voting' }); };
  els.btnSkip.onclick = () => { void sendHostAction({ type: 'skip_auction' }); };
  els.btnEndNow.onclick = () => { void sendHostAction({ type: 'force_end_auction' }); };
  els.btnNextTurn.onclick = () => { void sendHostAction({ type: 'proceed_after_result' }); };
  els.btnFinalize.onclick = () => { void sendHostAction({ type: 'finalize_voting' }); };
  els.btnPlayAgain.onclick = () => { void sendHostAction({ type: 'play_again' }); };

  void fetchStateFallback();
  connect();
  startFallbackPolling();
  requestAnimationFrame(tick);
})();
