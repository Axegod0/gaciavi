(() => {
  if (window.__GACIAVI_MOUNTED__) return;
  window.__GACIAVI_MOUNTED__ = true;

  const hostEl = document.createElement('div');
  hostEl.id = 'gaciavi-root';
  document.documentElement.appendChild(hostEl);

  const shadow = hostEl.attachShadow({ mode: 'open' });
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = chrome.runtime.getURL('overlay.css');
  shadow.appendChild(link);

  const container = document.createElement('div');
  shadow.appendChild(container);

  container.innerHTML = `
    <button id="hud-pill" class="hud-pill hidden">🔨 İhale Aç</button>

    <aside id="hud-panel" class="hud-panel">
      <header class="hud-header">
        <div class="hud-title-wrap">
          <span id="conn-dot" class="conn-dot" title="Sunucu Bağlantısı"></span>
          <span class="hud-brand">GACI AVI</span>
          <span id="room-tag" class="hud-room-tag">----</span>
        </div>
        <div class="hud-header-actions">
          <button id="btn-settings" class="icon-btn" title="Vercel / Sunucu Ayarı">⚙️</button>
          <button id="btn-sound" class="icon-btn" title="Ses Aç/Kapat">🔊</button>
          <button id="btn-collapse" class="icon-btn" title="Küçült">━</button>
        </div>
      </header>

      <div class="hud-body">
        <div id="hud-error" class="hud-error-box hidden"></div>

        <!-- SERVER SETTINGS -->
        <div id="sec-settings" class="card hidden">
          <div class="eyebrow">VERCEL / SUNUCU ADRESİ</div>
          <div class="settings-row">
            <input id="input-server-url" class="settings-input" type="text" placeholder="https://gaciavi.vercel.app" />
            <button id="btn-save-server" class="btn btn-ghost" style="padding:7px 10px;">☁️ Bağlan</button>
          </div>
        </div>

        <!-- LOBBY SECTION -->
        <div id="sec-lobby" class="hidden">
          <div class="card qr-wrap">
            <div id="net-badge" class="net-badge">☁️ Bulut Bağlantısı Hazır</div>
            <div class="eyebrow">TELEFONLA QR KODU OKUT</div>
            <img id="qr-img" class="qr-img" alt="QR Kod" />
            <div id="join-url" class="join-url">Sunucuya bağlanılıyor...</div>
            <div class="btn-row" style="width:100%;margin-top:4px;">
              <button id="btn-copy-url" class="btn btn-ghost">📋 Linki Kopyala</button>
              <button id="btn-new-room" class="btn btn-ghost">🔄 Yeni Oda</button>
            </div>
          </div>

          <div class="card" style="margin-top:8px;">
            <div class="eyebrow">OYUN AYARLARI</div>
            <div class="cfg-grid">
              <label class="cfg-field">Başlangıç (₺)
                <input id="cfg-budget" type="number" min="1" max="500" />
              </label>
              <label class="cfg-field">Slot Sayısı
                <input id="cfg-slots" type="number" min="1" max="12" />
              </label>
              <label class="cfg-field">Süre (sn)
                <input id="cfg-sec" type="number" min="3" max="60" />
              </label>
              <label class="cfg-field">Uzatma (+sn)
                <input id="cfg-ext" type="number" min="1" max="30" />
              </label>
              <label class="cfg-toggle">
                <span>Her boş slot için 1₺ sakla</span>
                <input id="cfg-reserve" type="checkbox" />
              </label>
            </div>
            <div class="btn-row" style="margin-top:8px;">
              <button id="btn-save-cfg" class="btn btn-ghost">Ayarları Kaydet</button>
              <button id="btn-shuffle" class="btn btn-ghost">🔀 Karıştır</button>
            </div>
          </div>

          <div class="card" style="margin-top:8px;">
            <div class="eyebrow">KATILANLAR (<span id="lobby-count">0</span>)</div>
            <ul id="lobby-players" class="lobby-players"></ul>
          </div>

          <button id="btn-start-game" class="btn btn-primary" style="margin-top:8px;">🚀 Oyunu Başlat</button>
        </div>

        <!-- BROWSING SECTION -->
        <div id="sec-browsing" class="hidden">
          <div class="card turn-card">
            <div class="eyebrow">SIRADAKİ BAŞLATAN</div>
            <div id="browsing-turn-name" class="turn-name">-</div>
            <div id="browsing-turn-sub" class="turn-sub">Kimse girmezse 1₺ sıra sahibine gider</div>
          </div>

          <button id="btn-start-auction" class="btn btn-start-auction" style="margin-top:8px;">
            🔨 İhaleyi Başlat (Alt+I)
          </button>

          <button id="btn-go-voting" class="btn btn-ghost" style="margin-top:6px;width:100%;">
            🗳️ Oylamaya Geç
          </button>
        </div>

        <!-- AUCTION SECTION -->
        <div id="sec-auction" class="hidden">
          <div class="card">
            <div class="auction-video-mini">
              <img id="auc-thumb" class="mini-thumb hidden" alt="Video" />
              <div style="min-width:0;flex:1;">
                <div id="auc-round" class="eyebrow">TUR #1</div>
                <div id="auc-author" style="font-weight:800;font-size:13px;">@tiktok</div>
                <div id="auc-turn-hint" style="font-size:11px;color:#94a3b8;"></div>
              </div>
            </div>

            <div class="timer-row">
              <span id="auc-extend-badge" class="extend-badge hidden">+5 sn!</span>
              <span id="auc-timer" class="timer-big">10.0 sn</span>
            </div>
            <div class="timer-track"><div id="auc-timer-bar" class="timer-fill"></div></div>

            <div class="hero-bid">
              <div id="auc-bid-val" class="hero-bid-amount">Teklif Yok</div>
              <div id="auc-bid-leader" class="hero-bid-leader">1₺ ile açılış bekleniyor</div>
            </div>

            <ul id="auc-feed" class="bid-feed"></ul>

            <div class="btn-row" style="margin-top:8px;">
              <button id="btn-skip-auction" class="btn btn-ghost">⏭️ İptal</button>
              <button id="btn-end-auction" class="btn btn-ghost">🔨 Bitir</button>
            </div>
          </div>
        </div>

        <!-- ROUND RESULT MINI SECTION -->
        <div id="sec-result" class="hidden">
          <div class="card" style="text-align:center;">
            <div id="res-eyebrow" class="eyebrow">İHALE SONUCU</div>
            <div id="res-winner" style="font-size:20px;font-weight:900;color:#ffd166;">-</div>
            <div id="res-price" style="font-size:24px;font-weight:900;color:#25f4ee;margin:4px 0;">1₺</div>
            <div class="btn-row" style="margin-top:8px;">
              <button id="btn-next-turn" class="btn btn-primary">➡️ Sonraki Tur</button>
            </div>
          </div>
        </div>

        <!-- SHARED ROSTER STRIP (BROWSING / AUCTION / RESULT) -->
        <div id="sec-roster" class="card hidden">
          <div class="eyebrow">OYUNCULAR & SLOTLAR</div>
          <div id="roster-list" class="roster-list"></div>
        </div>
      </div>
    </aside>

    <!-- Non-blocking Center Overlays -->
    <div id="center-toast" class="center-toast hidden"></div>
    <div id="center-banner" class="center-banner hidden">
      <div id="banner-title" class="center-banner-title"></div>
      <img id="banner-thumb" class="hidden" alt="Video" />
      <div id="banner-sub" class="center-banner-sub"></div>
    </div>

    <!-- Full-screen Modal for Voting & Podium -->
    <div id="full-modal" class="full-modal hidden">
      <div class="modal-header">
        <div>
          <h1 id="modal-title">🗳️ Kadroları Oylama</h1>
          <p id="modal-sub">Telefonlardan 1–10 arası puan verin!</p>
        </div>
        <div class="btn-row" style="flex:0 0 auto;">
          <button id="btn-modal-finalize" class="btn btn-primary hidden">🏆 Sonuçları Açıkla</button>
          <button id="btn-modal-play-again" class="btn btn-primary hidden">🔄 Yeni Oyun Başlat</button>
          <button id="btn-modal-hide" class="btn btn-ghost">TikTok’a Dön</button>
        </div>
      </div>

      <div id="modal-podium" class="podium-row hidden"></div>
      <div id="modal-showcase" class="squads-showcase"></div>
    </div>
  `;

  const q = (sel) => shadow.getElementById(sel);
  const els = {
    hudPill: q('hud-pill'),
    hudPanel: q('hud-panel'),
    connDot: q('conn-dot'),
    roomTag: q('room-tag'),
    btnSettings: q('btn-settings'),
    btnSound: q('btn-sound'),
    btnCollapse: q('btn-collapse'),
    hudError: q('hud-error'),
    secSettings: q('sec-settings'),
    inputServerUrl: q('input-server-url'),
    btnSaveServer: q('btn-save-server'),

    secLobby: q('sec-lobby'),
    netBadge: q('net-badge'),
    qrImg: q('qr-img'),
    joinUrl: q('join-url'),
    btnCopyUrl: q('btn-copy-url'),
    btnNewRoom: q('btn-new-room'),
    cfgBudget: q('cfg-budget'),
    cfgSlots: q('cfg-slots'),
    cfgSec: q('cfg-sec'),
    cfgExt: q('cfg-ext'),
    cfgReserve: q('cfg-reserve'),
    btnSaveCfg: q('btn-save-cfg'),
    btnShuffle: q('btn-shuffle'),
    lobbyCount: q('lobby-count'),
    lobbyPlayers: q('lobby-players'),
    btnStartGame: q('btn-start-game'),

    secBrowsing: q('sec-browsing'),
    browsingTurnName: q('browsing-turn-name'),
    browsingTurnSub: q('browsing-turn-sub'),
    btnStartAuction: q('btn-start-auction'),
    btnGoVoting: q('btn-go-voting'),

    secAuction: q('sec-auction'),
    aucThumb: q('auc-thumb'),
    aucRound: q('auc-round'),
    aucAuthor: q('auc-author'),
    aucTurnHint: q('auc-turn-hint'),
    aucExtendBadge: q('auc-extend-badge'),
    aucTimer: q('auc-timer'),
    aucTimerBar: q('auc-timer-bar'),
    aucBidVal: q('auc-bid-val'),
    aucBidLeader: q('auc-bid-leader'),
    aucFeed: q('auc-feed'),
    btnSkipAuction: q('btn-skip-auction'),
    btnEndAuction: q('btn-end-auction'),

    secResult: q('sec-result'),
    resEyebrow: q('res-eyebrow'),
    resWinner: q('res-winner'),
    resPrice: q('res-price'),
    btnNextTurn: q('btn-next-turn'),

    secRoster: q('sec-roster'),
    rosterList: q('roster-list'),

    centerToast: q('center-toast'),
    centerBanner: q('center-banner'),
    bannerTitle: q('banner-title'),
    bannerThumb: q('banner-thumb'),
    bannerSub: q('banner-sub'),

    fullModal: q('full-modal'),
    modalTitle: q('modal-title'),
    modalSub: q('modal-sub'),
    btnModalFinalize: q('btn-modal-finalize'),
    btnModalPlayAgain: q('btn-modal-play-again'),
    btnModalHide: q('btn-modal-hide'),
    modalPodium: q('modal-podium'),
    modalShowcase: q('modal-showcase')
  };

  let port = null;
  let state = null;
  let joinInfo = null;
  let isConnected = false;
  let isCollapsed = false;
  let modalHiddenByUser = false;
  let soundEnabled = true;
  let clockOffsetMs = 0;
  let lastExtensionAt = null;
  let lastToastTimer = null;
  let lastBannerTimer = null;
  let lastPhase = '';
  let lastTickSec = null;
  let expiredSentRound = null;
  let settingsOpen = false;
  let audioCtx = null;

  // --- Web Audio API Synthesizer ---
  function getAudioCtx() {
    if (!soundEnabled) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration = 0.12, type = 'sine', gainVal = 0.12, delay = 0) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(gainVal, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration);
  }

  function playStartBell() {
    playTone(587.33, 0.14, 'triangle', 0.14, 0);
    playTone(880, 0.25, 'triangle', 0.14, 0.1);
  }

  function playBidDing(amount = 1) {
    const base = 520 + Math.min(amount, 20) * 28;
    playTone(base, 0.12, 'sine', 0.14, 0);
    playTone(base * 1.25, 0.16, 'sine', 0.11, 0.07);
  }

  function playTick() {
    playTone(980, 0.05, 'square', 0.05, 0);
  }

  function playSoldGavel() {
    playTone(392, 0.12, 'triangle', 0.16, 0);
    playTone(523.25, 0.14, 'triangle', 0.16, 0.1);
    playTone(659.25, 0.28, 'triangle', 0.16, 0.2);
  }

  function playVictoryFanfare() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      playTone(f, 0.24, 'triangle', 0.14, idx * 0.12);
    });
  }

  function showCenterToast(text, borderColor = '#25f4ee') {
    els.centerToast.textContent = text;
    els.centerToast.style.borderColor = borderColor;
    els.centerToast.classList.remove('hidden');
    clearTimeout(lastToastTimer);
    lastToastTimer = setTimeout(() => {
      els.centerToast.classList.add('hidden');
    }, 2600);
  }

  function showCenterBanner(title, sub, thumbUrl = null) {
    els.bannerTitle.textContent = title;
    els.bannerSub.textContent = sub;
    if (thumbUrl) {
      els.bannerThumb.src = thumbUrl;
      els.bannerThumb.classList.remove('hidden');
    } else {
      els.bannerThumb.classList.add('hidden');
    }
    els.centerBanner.classList.remove('hidden');
    clearTimeout(lastBannerTimer);
    lastBannerTimer = setTimeout(() => {
      els.centerBanner.classList.add('hidden');
    }, 3800);
  }

  // --- TikTok Active Video & Thumbnail Extractor ---
  function findActiveVideoElement() {
    const videos = Array.from(document.querySelectorAll('video'));
    if (videos.length === 0) return null;

    const playing = videos.find((v) => !v.paused && !v.ended && v.readyState >= 2);
    if (playing) return playing;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let best = null;
    let bestArea = 0;

    for (const v of videos) {
      const r = v.getBoundingClientRect();
      const ix = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
      const iy = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      const area = ix * iy;
      if (area > bestArea) {
        bestArea = area;
        best = v;
      }
    }
    return best;
  }

  function findContainerMetadata(videoEl) {
    let root = videoEl ? videoEl.parentElement : document.body;
    for (let i = 0; i < 8 && root && root.parentElement; i += 1) {
      if (
        root.querySelector('[data-e2e="video-author-uniqueid"], [data-e2e="browse-username"], [data-e2e="video-desc"]')
      ) {
        break;
      }
      root = root.parentElement;
    }
    const scope = root || document;

    const authorEl =
      scope.querySelector('[data-e2e="video-author-uniqueid"]') ||
      scope.querySelector('[data-e2e="browse-username"]') ||
      scope.querySelector('a[href*="/@"]');
    let author = authorEl ? authorEl.textContent.trim() : '';
    if (!author && authorEl && authorEl.getAttribute('href')) {
      const m = authorEl.getAttribute('href').match(/\/@([^/?]+)/);
      if (m) author = m[1];
    }
    if (!author) {
      const mUrl = location.pathname.match(/\/@([^/?]+)/);
      if (mUrl) author = mUrl[1];
    }

    const descEl =
      scope.querySelector('[data-e2e="video-desc"]') ||
      scope.querySelector('[data-e2e="browse-video-desc"]');
    const caption = descEl ? descEl.textContent.trim().slice(0, 140) : '';

    const linkEl = scope.querySelector('a[href*="/video/"]');
    const videoUrl = linkEl ? linkEl.href : location.href;
    const idMatch = videoUrl.match(/\/video\/(\d+)/);
    const id = idMatch ? idMatch[1] : `tt_${Date.now()}`;

    return {
      id,
      author: author || 'tiktok',
      caption,
      videoUrl
    };
  }

  function cropDataUrlToRect(fullDataUrl, rect) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const scaleX = img.naturalWidth / window.innerWidth;
          const scaleY = img.naturalHeight / window.innerHeight;
          const sx = Math.max(0, Math.round(rect.left * scaleX));
          const sy = Math.max(0, Math.round(rect.top * scaleY));
          const sw = Math.max(10, Math.round(rect.width * scaleX));
          const sh = Math.max(10, Math.round(rect.height * scaleY));

          const targetW = 240;
          const targetH = Math.min(420, Math.max(160, Math.round((sh / sw) * targetW)));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
          resolve(canvas.toDataURL('image/jpeg', 0.72));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = fullDataUrl;
    });
  }

  async function extractActiveTikTokVideo() {
    const videoEl = findActiveVideoElement();
    const meta = findContainerMetadata(videoEl);
    let thumbnail = null;

    if (videoEl) {
      const rect = videoEl.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        try {
          const resp = await chrome.runtime.sendMessage({ type: 'CAPTURE_TAB' });
          if (resp && resp.ok && resp.dataUrl) {
            thumbnail = await cropDataUrlToRect(resp.dataUrl, rect);
          }
        } catch {
          // fallback below
        }
      }
      if (!thumbnail && videoEl.poster) {
        thumbnail = videoEl.poster;
      }
    }

    return {
      ...meta,
      thumbnail
    };
  }

  // --- Host Actions & Port Connection ---
  function sendHostAction(payload) {
    if (!port) return;
    try {
      port.postMessage({ type: 'HOST_ACTION', payload });
    } catch {
      // reconnect will restore
    }
  }

  function connectPort() {
    try {
      port = chrome.runtime.connect({ name: 'gaciavi-overlay' });
    } catch {
      setTimeout(connectPort, 2000);
      return;
    }

    port.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'connection_status') {
        isConnected = Boolean(msg.connected);
        els.connDot.classList.toggle('online', isConnected);
        if (msg.serverUrl && shadow.activeElement !== els.inputServerUrl) {
          els.inputServerUrl.value = msg.serverUrl;
        }
        updateHudError();
        return;
      }

      if (msg.type === 'toggle_overlay') {
        isCollapsed = !isCollapsed;
        els.hudPanel.classList.toggle('hidden', isCollapsed);
        els.hudPill.classList.toggle('hidden', !isCollapsed);
        return;
      }

      if (msg.type === 'error') {
        showCenterToast(`⚠️ ${msg.error}`, '#fe2c55');
        return;
      }

      if (msg.type === 'event') {
        handleEvent(msg.event, msg.payload);
        return;
      }

      if (msg.type === 'state') {
        const nextState = msg.state;
        joinInfo = msg.joinInfo || joinInfo;
        if (nextState && typeof nextState.serverTime === 'number') {
          clockOffsetMs = nextState.serverTime - Date.now();
        }
        if (!state || nextState.version === undefined || state.code !== nextState.code || nextState.version >= (state.version || 0)) {
          state = nextState;
        }
        if (state.phase !== 'AUCTION') {
          expiredSentRound = null;
        }
        if (state.phase !== lastPhase) {
          modalHiddenByUser = false;
          lastPhase = state.phase;
        }
        render();
      }
    });

    port.onDisconnect.addListener(() => {
      port = null;
      isConnected = false;
      els.connDot.classList.remove('online');
      setTimeout(connectPort, 1500);
    });
  }

  function updateHudError() {
    if (!isConnected) {
      els.hudError.textContent =
        'Sunucuya bağlanılamadı. Vercel adresini (https://gaciavi.vercel.app) aşağıya girin veya yerelde "npm start" çalıştırın.';
      els.hudError.classList.remove('hidden');
      els.secSettings.classList.remove('hidden');
    } else if (joinInfo?.missingCloudEnv || state?.missingCloudEnv) {
      els.hudError.textContent =
        '⚠️ Vercel ortam değişkenleri eksik! Vercel → Settings → Environment Variables kısmına SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY ekleyip Redeploy yapın.';
      els.hudError.classList.remove('hidden');
    } else {
      els.hudError.classList.add('hidden');
      if (!settingsOpen) {
        els.secSettings.classList.add('hidden');
      }
    }
  }

  function handleEvent(event, payload) {
    if (event === 'auction_start') {
      playStartBell();
      lastExtensionAt = null;
      lastTickSec = null;
      showCenterToast(`🔨 İHALE BAŞLADI! Sıra: ${payload.turnOwnerName}`, '#25f4ee');
    } else if (event === 'bid') {
      playBidDing(payload.amount);
      const extText = payload.extendedBySec > 0 ? ` (+${payload.extendedBySec} sn)` : '';
      showCenterToast(
        `🔥 ${payload.playerAvatar || ''} ${payload.playerName} ${payload.amount}₺ ile arttırdı!${extText}`,
        payload.playerColor || '#ffd166'
      );
    } else if (event === 'auction_end') {
      playSoldGavel();
      const title = payload.wasDefaultFallback
        ? `⚡ KİMSE GİRMEDİ → ${payload.winnerName} (${payload.price}₺)`
        : `🏆 ${payload.winnerAvatar || ''} ${payload.winnerName} KAZANDI!`;
      const sub = payload.wasDefaultFallback
        ? 'Sıra sahibi 1₺ karşılığında videoyu kadrosuna aldı.'
        : `${payload.price}₺ karşılığında kadrosuna kattı!`;
      showCenterBanner(title, sub, payload.video?.thumbnail || null);
    } else if (event === 'results') {
      playVictoryFanfare();
    }
  }

  function render() {
    if (!state) return;
    updateHudError();
    els.roomTag.textContent = state.code;

    els.secLobby.classList.add('hidden');
    els.secBrowsing.classList.add('hidden');
    els.secAuction.classList.add('hidden');
    els.secResult.classList.add('hidden');
    els.secRoster.classList.add('hidden');
    els.fullModal.classList.add('hidden');

    if (state.phase === 'LOBBY') {
      els.secLobby.classList.remove('hidden');
      if (joinInfo?.qrDataUrl) els.qrImg.src = joinInfo.qrDataUrl;
      if (joinInfo?.joinUrl) els.joinUrl.textContent = joinInfo.joinUrl;

      if (joinInfo?.mode === 'supabase-cloud' || joinInfo?.isPublic) {
        els.netBadge.textContent = '☁️ Bulut Bağlantısı Hazır (4G / Tüm Ağlar)';
        els.netBadge.className = 'net-badge public';
      } else {
        els.netBadge.textContent = '📶 Yerel Sunucu';
        els.netBadge.className = 'net-badge';
      }

      if (shadow.activeElement !== els.cfgBudget) els.cfgBudget.value = state.config.startingBudget;
      if (shadow.activeElement !== els.cfgSlots) els.cfgSlots.value = state.config.slotCount;
      if (shadow.activeElement !== els.cfgSec) els.cfgSec.value = state.config.auctionSeconds;
      if (shadow.activeElement !== els.cfgExt) els.cfgExt.value = state.config.extendSeconds;
      els.cfgReserve.checked = Boolean(state.config.reserveOnePerSlot);

      els.lobbyCount.textContent = String(state.players.length);
      els.lobbyPlayers.innerHTML = '';
      state.players.forEach((p, idx) => {
        const li = document.createElement('li');
        li.style.borderLeftColor = p.color;
        const left = document.createElement('span');
        left.textContent = `${idx + 1}. ${p.avatar} ${p.name}`;
        const kick = document.createElement('button');
        kick.className = 'kick-btn';
        kick.textContent = '✕';
        kick.onclick = () => sendHostAction({ type: 'kick_player', playerId: p.id });
        li.appendChild(left);
        li.appendChild(kick);
        els.lobbyPlayers.appendChild(li);
      });
      els.btnStartGame.disabled = state.players.length < 1;
      return;
    }

    if (state.phase === 'BROWSING' || state.phase === 'AUCTION' || state.phase === 'ROUND_RESULT') {
      els.secRoster.classList.remove('hidden');
      renderRoster();

      if (state.phase === 'BROWSING') {
        els.secBrowsing.classList.remove('hidden');
        els.browsingTurnName.textContent = state.turnOwnerName || '-';
        els.browsingTurnSub.textContent = `Kimse girmezse 1₺ → ${state.turnOwnerName || '-'}`;
      } else if (state.phase === 'AUCTION' && state.auction) {
        els.secAuction.classList.remove('hidden');
        const a = state.auction;
        els.aucRound.textContent = `TUR #${a.roundNumber}`;
        els.aucAuthor.textContent = a.video?.author || '@tiktok';
        if (a.video?.thumbnail) {
          els.aucThumb.src = a.video.thumbnail;
          els.aucThumb.classList.remove('hidden');
        } else {
          els.aucThumb.classList.add('hidden');
        }

        const turnOwner = state.players.find((p) => p.id === a.turnOwnerId);
        els.aucTurnHint.textContent = `Kimse girmezse 1₺ → ${turnOwner ? turnOwner.name : '-'}`;

        if (a.lastExtensionAt && a.lastExtensionAt !== lastExtensionAt) {
          lastExtensionAt = a.lastExtensionAt;
          els.aucExtendBadge.classList.remove('hidden');
          setTimeout(() => els.aucExtendBadge.classList.add('hidden'), 1300);
        }

        const leader = a.highestBidderId
          ? state.players.find((p) => p.id === a.highestBidderId)
          : null;
        if (leader) {
          els.aucBidVal.textContent = `${a.currentBid}₺`;
          els.aucBidLeader.textContent = `👑 ${leader.avatar} ${leader.name}`;
          els.aucBidLeader.style.color = leader.color;
        } else {
          els.aucBidVal.textContent = 'Teklif Yok';
          els.aucBidLeader.textContent = 'Telefonlardan 1₺ ile açılabilir!';
          els.aucBidLeader.style.color = '#cbd5e1';
        }

        els.aucFeed.innerHTML = '';
        a.bidHistory.slice(0, 6).forEach((b) => {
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
          els.aucFeed.appendChild(li);
        });
      } else if (state.phase === 'ROUND_RESULT' && state.lastResult) {
        els.secResult.classList.remove('hidden');
        const r = state.lastResult;
        els.resEyebrow.textContent = r.wasDefaultFallback ? 'KİMSE GİRMEDİ (1₺)' : 'İHALE KAZANANI';
        els.resWinner.textContent = `${r.winnerAvatar} ${r.winnerName}`;
        els.resPrice.textContent = `${r.price}₺`;
        els.btnNextTurn.textContent = r.allFilled ? '🗳️ Oylamaya Geç' : '➡️ Sonraki Tur';
      }
      return;
    }

    if (state.phase === 'VOTING' && !modalHiddenByUser) {
      els.fullModal.classList.remove('hidden');
      els.modalTitle.textContent = '🗳️ Kadroları Oylama';
      els.modalSub.textContent = `Oylama Durumu: ${state.voting.votedPlayerIds.length}/${state.voting.totalVoters} kişi oy verdi`;
      els.btnModalFinalize.classList.remove('hidden');
      els.btnModalPlayAgain.classList.add('hidden');
      els.modalPodium.classList.add('hidden');

      renderShowcaseCards(
        state.players.map((p) => ({
          ...p,
          badgeText: state.voting.votedPlayerIds.includes(p.id) ? '✅ Oyladı' : '⏳ Bekleniyor'
        })),
        false
      );
      return;
    }

    if (state.phase === 'RESULTS' && state.results && !modalHiddenByUser) {
      els.fullModal.classList.remove('hidden');
      const w = state.results.winner;
      els.modalTitle.textContent = '🏆 ŞAMPİYONLUK PODYUMU';
      els.modalSub.textContent = w
        ? `Şampiyon: ${w.avatar} ${w.name} — ${w.totalScore} Puan (Ort. ${w.avgScore}/10)`
        : 'Sonuçlar';
      els.btnModalFinalize.classList.add('hidden');
      els.btnModalPlayAgain.classList.remove('hidden');
      els.modalPodium.classList.remove('hidden');

      const medals = ['🥇', '🥈', '🥉'];
      els.modalPodium.innerHTML = '';
      state.results.standings.slice(0, 3).forEach((st, idx) => {
        const box = document.createElement('div');
        box.className = 'podium-box' + (idx === 0 ? ' first' : '');
        box.innerHTML = `
          <div class="podium-medal">${medals[idx]}</div>
          <div class="podium-name" style="color:${st.color}">${st.avatar} ${st.name}</div>
          <div class="podium-score">${st.totalScore} Puan</div>
          <div style="font-size:12px;color:#94a3b8;">Ort: ${st.avgScore}/10 • Kalan: ${st.budget}₺</div>
        `;
        els.modalPodium.appendChild(box);
      });

      renderShowcaseCards(
        state.results.standings.map((st, idx) => ({
          ...st,
          badgeText: `${medals[idx] || `${idx + 1}.`} ${st.totalScore} pt`
        })),
        true
      );
    }
  }

  function renderRoster() {
    els.rosterList.innerHTML = '';
    const leaderId = state.auction?.highestBidderId || null;

    state.players.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'roster-row' + (leaderId === p.id ? ' is-leader' : '');
      row.style.borderLeftColor = p.color;

      const top = document.createElement('div');
      top.className = 'roster-row-top';
      top.innerHTML = `<span>${p.isTurnOwner ? '🎯 ' : ''}${p.avatar} ${p.name}</span><span style="color:#ffd166;">${p.budget}₺ • ${p.slotCount}/${state.config.slotCount}</span>`;
      row.appendChild(top);

      const dots = document.createElement('div');
      dots.className = 'slot-dots';
      for (let i = 0; i < state.config.slotCount; i += 1) {
        const s = p.slots[i];
        const dot = document.createElement('div');
        dot.className = 'slot-dot' + (s ? ' filled' : '');
        if (s) {
          if (s.video?.thumbnail) {
            const img = document.createElement('img');
            img.src = s.video.thumbnail;
            dot.appendChild(img);
          } else {
            dot.textContent = '🎬';
          }
          const pr = document.createElement('span');
          pr.className = 'slot-dot-price';
          pr.textContent = `${s.price}₺`;
          dot.appendChild(pr);
        } else {
          dot.textContent = i + 1;
        }
        dots.appendChild(dot);
      }
      row.appendChild(dots);
      els.rosterList.appendChild(row);
    });
  }

  function renderShowcaseCards(list, highlightFirst) {
    els.modalShowcase.innerHTML = '';
    list.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = 'squad-card' + (highlightFirst && idx === 0 ? ' winner-1' : '');

      const head = document.createElement('div');
      head.className = 'squad-card-head';
      head.innerHTML = `<span style="color:${item.color}">${item.avatar} ${item.name}</span><span style="color:#ffd166;">${item.badgeText}</span>`;
      card.appendChild(head);

      const videos = document.createElement('div');
      videos.className = 'squad-videos';
      for (let i = 0; i < state.config.slotCount; i += 1) {
        const s = item.slots[i];
        const tile = document.createElement(s?.video?.videoUrl ? 'a' : 'div');
        tile.className = 'squad-video-tile';
        if (s?.video?.videoUrl) {
          tile.href = s.video.videoUrl;
          tile.target = '_blank';
          tile.rel = 'noopener noreferrer';
          tile.title = `${s.video.author || ''} (${s.price}₺) — TikTok'ta aç`;
        }
        if (s) {
          if (s.video?.thumbnail) {
            const img = document.createElement('img');
            img.src = s.video.thumbnail;
            tile.appendChild(img);
          } else {
            tile.textContent = '🎬';
          }
          const meta = document.createElement('div');
          meta.className = 'squad-video-meta';
          meta.textContent = `${s.price}₺ ${s.video?.author || ''}`;
          tile.appendChild(meta);
        } else {
          tile.textContent = `#${i + 1}`;
        }
        videos.appendChild(tile);
      }
      card.appendChild(videos);
      els.modalShowcase.appendChild(card);
    });
  }

  async function triggerStartAuction() {
    els.btnStartAuction.disabled = true;
    const prevText = els.btnStartAuction.textContent;
    els.btnStartAuction.textContent = '📸 Video Yakalanıyor...';
    try {
      const videoMeta = await extractActiveTikTokVideo();
      sendHostAction({ type: 'start_auction', video: videoMeta });
    } finally {
      els.btnStartAuction.disabled = false;
      els.btnStartAuction.textContent = prevText;
    }
  }

  function tick() {
    if (state?.phase === 'AUCTION' && state.auction) {
      const now = Date.now() + clockOffsetMs;
      const rawDiff = state.auction.endsAt - now;
      const rem = Math.max(0, rawDiff);
      const secFloat = (rem / 1000).toFixed(1);
      els.aucTimer.textContent = `${secFloat} sn`;
      els.aucTimer.classList.toggle('urgent', rem <= 3000);

      const denom = Math.max(state.auction.durationMs || 10000, rem);
      els.aucTimerBar.style.width = `${Math.min(100, (rem / denom) * 100)}%`;

      const wholeSec = Math.ceil(rem / 1000);
      if (wholeSec <= 3 && wholeSec >= 1 && wholeSec !== lastTickSec) {
        lastTickSec = wholeSec;
        playTick();
      }

      if (rawDiff <= -250 && expiredSentRound !== state.auction.roundNumber) {
        expiredSentRound = state.auction.roundNumber;
        sendHostAction({ type: 'resolve_if_expired' });
      }
    }
    requestAnimationFrame(tick);
  }

  // UI Listeners
  els.btnSettings.onclick = () => {
    settingsOpen = !settingsOpen;
    els.secSettings.classList.toggle('hidden', !settingsOpen);
  };
  els.btnSaveServer.onclick = () => {
    const val = els.inputServerUrl.value.trim();
    if (!val) return;
    chrome.runtime.sendMessage({ type: 'SET_SERVER_URL', serverUrl: val }, () => {
      settingsOpen = false;
      showCenterToast('☁️ Sunucu adresi güncellendi!', '#25f4ee');
    });
  };
  els.btnCollapse.onclick = () => {
    isCollapsed = true;
    els.hudPanel.classList.add('hidden');
    els.hudPill.classList.remove('hidden');
  };
  els.hudPill.onclick = () => {
    isCollapsed = false;
    els.hudPill.classList.add('hidden');
    els.hudPanel.classList.remove('hidden');
  };
  els.btnSound.onclick = () => {
    soundEnabled = !soundEnabled;
    els.btnSound.textContent = soundEnabled ? '🔊' : '🔇';
  };
  els.btnCopyUrl.onclick = async () => {
    const url = joinInfo?.joinUrl;
    if (!url) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    }
    if (ok) {
      const prev = els.btnCopyUrl.textContent;
      els.btnCopyUrl.textContent = '✅ Kopyalandı!';
      setTimeout(() => {
        els.btnCopyUrl.textContent = prev;
      }, 1500);
    }
  };
  els.btnNewRoom.onclick = () => {
    sendHostAction({ type: 'new_room' });
  };
  els.btnSaveCfg.onclick = () => {
    sendHostAction({
      type: 'update_config',
      config: {
        startingBudget: Number(els.cfgBudget.value),
        slotCount: Number(els.cfgSlots.value),
        auctionSeconds: Number(els.cfgSec.value),
        extendSeconds: Number(els.cfgExt.value),
        reserveOnePerSlot: els.cfgReserve.checked
      }
    });
  };
  els.btnShuffle.onclick = () => sendHostAction({ type: 'shuffle_players' });
  els.btnStartGame.onclick = () => sendHostAction({ type: 'start_game' });
  els.btnStartAuction.onclick = () => {
    void triggerStartAuction();
  };
  els.btnGoVoting.onclick = () => sendHostAction({ type: 'start_voting' });
  els.btnSkipAuction.onclick = () => sendHostAction({ type: 'skip_auction' });
  els.btnEndAuction.onclick = () => sendHostAction({ type: 'force_end_auction' });
  els.btnNextTurn.onclick = () => sendHostAction({ type: 'proceed_after_result' });
  els.btnModalFinalize.onclick = () => sendHostAction({ type: 'finalize_voting' });
  els.btnModalPlayAgain.onclick = () => sendHostAction({ type: 'play_again' });
  els.btnModalHide.onclick = () => {
    modalHiddenByUser = true;
    els.fullModal.classList.add('hidden');
    isCollapsed = true;
    els.hudPanel.classList.add('hidden');
    els.hudPill.classList.remove('hidden');
  };

  window.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'i' || e.key === 'I' || e.code === 'KeyI')) {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (state && (state.phase === 'BROWSING' || state.phase === 'ROUND_RESULT')) {
        e.preventDefault();
        void triggerStartAuction();
      }
    }
  });

  connectPort();
  requestAnimationFrame(tick);
})();
