const statusBadge = document.getElementById('status-badge');
const roomCodeEl = document.getElementById('room-code');
const playerCountEl = document.getElementById('player-count');
const netModeEl = document.getElementById('net-mode');
const joinUrlEl = document.getElementById('join-url');
const btnCopyJoin = document.getElementById('btn-copy-join');
const inputServer = document.getElementById('input-server');
const popupMsg = document.getElementById('popup-msg');

let currentJoinUrl = '';

function renderStatus(res) {
  if (!res) return;
  statusBadge.textContent = res.connected ? 'Sunucuya Bağlı' : 'Bağlı Değil';
  statusBadge.classList.toggle('online', Boolean(res.connected));
  if (res.serverUrl && document.activeElement !== inputServer) {
    inputServer.value = res.serverUrl;
  }
  if (res.latestState) {
    roomCodeEl.textContent = res.latestState.code || '-';
    playerCountEl.textContent = String(res.latestState.players?.length || 0);
  }
  if (res.latestJoinInfo) {
    currentJoinUrl = res.latestJoinInfo.joinUrl || '';
    joinUrlEl.textContent = currentJoinUrl || '-';
    if (res.latestJoinInfo.mode === 'supabase-cloud' || res.latestJoinInfo.isPublic) {
      netModeEl.textContent = '☁️ Bulut (Vercel)';
      netModeEl.style.color = '#86efac';
    } else {
      netModeEl.textContent = '📶 Yerel';
      netModeEl.style.color = '#fcd34d';
    }
  }
}

chrome.runtime.sendMessage({ type: 'GET_STATUS' }, renderStatus);

const port = chrome.runtime.connect({ name: 'gaciavi-popup' });
port.onMessage.addListener((msg) => {
  if (msg.type === 'connection_status' || msg.type === 'state') {
    chrome.runtime.sendMessage({ type: 'GET_STATUS' }, renderStatus);
  }
});

document.getElementById('btn-save-server').addEventListener('click', () => {
  chrome.runtime.sendMessage(
    { type: 'SET_SERVER_URL', serverUrl: inputServer.value.trim() },
    () => {
      popupMsg.textContent = 'Sunucu adresi kaydedildi ve bağlanılıyor!';
    }
  );
});

btnCopyJoin.addEventListener('click', async () => {
  if (!currentJoinUrl) return;
  try {
    await navigator.clipboard.writeText(currentJoinUrl);
    const prev = btnCopyJoin.textContent;
    btnCopyJoin.textContent = '✅ Kopyalandı!';
    setTimeout(() => {
      btnCopyJoin.textContent = prev;
    }, 1500);
  } catch {
    popupMsg.textContent = 'Kopyalanamadı.';
  }
});

document.getElementById('btn-toggle').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'TOGGLE_OVERLAY' });
});

document.getElementById('btn-open-tiktok').addEventListener('click', () => {
  chrome.tabs.create({ url: 'https://www.tiktok.com/foryou' });
});
