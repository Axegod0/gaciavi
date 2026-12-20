const DEFAULT_SERVER_URL = 'https://gaciavi.vercel.app';

let serverUrl = DEFAULT_SERVER_URL;
let connected = false;
let streamController = null;
let reconnectTimer = null;
let fallbackPollTimer = null;
let latestState = null;
let latestJoinInfo = null;

const ports = new Set();

function normalizeServerUrl(raw) {
  const clean = (raw || DEFAULT_SERVER_URL).trim().replace(/\/+$/, '');
  if (!clean) return DEFAULT_SERVER_URL;
  if (!/^https?:\/\//i.test(clean)) {
    return `https://${clean}`;
  }
  return clean;
}

function broadcastToPorts(message) {
  for (const port of ports) {
    try {
      port.postMessage(message);
    } catch {
      ports.delete(port);
    }
  }
}

function setConnected(next) {
  if (connected === next) return;
  connected = next;
  broadcastToPorts({ type: 'connection_status', connected, serverUrl });
}

function applyIncomingPayload(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'state') {
    if (msg.state) latestState = msg.state;
    if (msg.joinInfo) latestJoinInfo = msg.joinInfo;
  }
  broadcastToPorts(msg);
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void connectStream();
  }, 2000);
}

function stopFallbackPolling() {
  if (fallbackPollTimer) {
    clearInterval(fallbackPollTimer);
    fallbackPollTimer = null;
  }
}

function startFallbackPolling() {
  if (fallbackPollTimer) return;
  fallbackPollTimer = setInterval(async () => {
    if (connected) return;
    try {
      const res = await fetch(`${serverUrl}/api/state`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.state) {
        setConnected(true);
        applyIncomingPayload({ type: 'state', state: data.state, joinInfo: data.joinInfo });
      }
    } catch {
      setConnected(false);
    }
  }, 3000);
}

async function connectStream() {
  if (streamController) {
    try {
      streamController.abort();
    } catch {
      // ignore
    }
    streamController = null;
  }

  const controller = new AbortController();
  streamController = controller;
  startFallbackPolling();

  try {
    const res = await fetch(`${serverUrl}/api/stream?role=host`, {
      signal: controller.signal,
      headers: { Accept: 'text/event-stream' }
    });

    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status}`);
    }

    setConnected(true);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIdx;
      while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);

        const lines = block.split('\n');
        for (const line of lines) {
          if (line.startsWith('data:')) {
            const rawJson = line.slice(5).trim();
            if (!rawJson) continue;
            try {
              const parsed = JSON.parse(rawJson);
              applyIncomingPayload(parsed);
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      return;
    }
    setConnected(false);
  } finally {
    if (streamController === controller) {
      streamController = null;
      scheduleReconnect();
    }
  }
}

async function sendHostAction(payload) {
  try {
    const res = await fetch(`${serverUrl}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, role: 'host' })
    });
    const data = await res.json();
    setConnected(true);

    if (Array.isArray(data.events)) {
      data.events.forEach((ev) => {
        applyIncomingPayload({ type: 'event', event: ev.event, payload: ev.payload });
      });
    }

    if (data.state) {
      applyIncomingPayload({
        type: 'state',
        state: data.state,
        joinInfo: data.joinInfo || latestJoinInfo
      });
    }

    if (!data.ok && data.error) {
      broadcastToPorts({ type: 'error', error: data.error });
    }
    return data;
  } catch {
    setConnected(false);
    broadcastToPorts({
      type: 'error',
      error: 'Sunucuya bağlanılamadı. Sunucu / Vercel adresini kontrol edin.'
    });
    return { ok: false };
  }
}

function initStorageAndConnect() {
  chrome.storage.local.get(['serverUrl', 'migratedDefaultVercelV1'], (res) => {
    if (!res?.migratedDefaultVercelV1 && (!res?.serverUrl || res.serverUrl === 'http://localhost:3456')) {
      serverUrl = DEFAULT_SERVER_URL;
      chrome.storage.local.set({ serverUrl, migratedDefaultVercelV1: true });
    } else if (res && typeof res.serverUrl === 'string' && res.serverUrl.trim()) {
      serverUrl = normalizeServerUrl(res.serverUrl);
      if (!res.migratedDefaultVercelV1) {
        chrome.storage.local.set({ migratedDefaultVercelV1: true });
      }
    } else {
      chrome.storage.local.set({ migratedDefaultVercelV1: true });
    }
    void connectStream();
  });
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'gaciavi-overlay' && port.name !== 'gaciavi-popup') {
    return;
  }
  ports.add(port);

  port.postMessage({ type: 'connection_status', connected, serverUrl });
  if (latestState) {
    port.postMessage({ type: 'state', state: latestState, joinInfo: latestJoinInfo });
  }

  port.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'HOST_ACTION' && msg.payload) {
      void sendHostAction(msg.payload);
    }
  });

  port.onDisconnect.addListener(() => {
    ports.delete(port);
  });
});

async function blobToDataUrl(blob) {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(binary)}`;
}

async function cropCapturedDataUrl(dataUrl, rect) {
  if (!rect || rect.width < 20 || rect.height < 20 || !rect.viewportWidth || !rect.viewportHeight) {
    return null;
  }
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') {
    return null;
  }
  const resp = await fetch(dataUrl);
  const blob = await resp.blob();
  const bitmap = await createImageBitmap(blob);
  try {
    const scaleX = bitmap.width / rect.viewportWidth;
    const scaleY = bitmap.height / rect.viewportHeight;
    const sx = Math.max(0, Math.min(bitmap.width - 10, Math.round(rect.left * scaleX)));
    const sy = Math.max(0, Math.min(bitmap.height - 10, Math.round(rect.top * scaleY)));
    const sw = Math.max(10, Math.min(bitmap.width - sx, Math.round(rect.width * scaleX)));
    const sh = Math.max(10, Math.min(bitmap.height - sy, Math.round(rect.height * scaleY)));

    const targetW = 270;
    const targetH = Math.min(480, Math.max(180, Math.round((sh / sw) * targetW)));
    const canvas = new OffscreenCanvas(targetW, targetH);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, targetW, targetH);
    const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.78 });
    return await blobToDataUrl(outBlob);
  } finally {
    bitmap.close();
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'CAPTURE_TAB') {
    const winId = sender?.tab?.windowId;
    if (typeof winId !== 'number') {
      sendResponse({ ok: false, error: 'Sekme penceresi bulunamadı.' });
      return false;
    }
    chrome.tabs.captureVisibleTab(winId, { format: 'jpeg', quality: 82 }, async (dataUrl) => {
      if (chrome.runtime.lastError || !dataUrl) {
        const errMsg = chrome.runtime.lastError?.message || 'Ekran görüntüsü alınamadı.';
        console.warn('[Gacı Avı] captureVisibleTab error:', errMsg);
        sendResponse({ ok: false, error: errMsg });
        return;
      }
      try {
        const croppedDataUrl = await cropCapturedDataUrl(dataUrl, msg.rect);
        if (croppedDataUrl) {
          sendResponse({ ok: true, croppedDataUrl });
          return;
        }
      } catch (err) {
        console.warn('[Gacı Avı] crop failed, returning full frame:', err?.message || err);
      }
      sendResponse({ ok: true, dataUrl });
    });
    return true;
  }

  if (msg.type === 'GET_STATUS') {
    sendResponse({
      connected,
      serverUrl,
      latestState,
      latestJoinInfo
    });
    return false;
  }

  if (msg.type === 'SET_SERVER_URL') {
    serverUrl = normalizeServerUrl(msg.serverUrl);
    latestState = null;
    latestJoinInfo = null;
    chrome.storage.local.set({ serverUrl }, () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      stopFallbackPolling();
      setConnected(false);
      broadcastToPorts({ type: 'connection_status', connected: false, serverUrl });
      void connectStream();
      sendResponse({ ok: true, serverUrl });
    });
    return true;
  }

  if (msg.type === 'TOGGLE_OVERLAY') {
    broadcastToPorts({ type: 'toggle_overlay' });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

initStorageAndConnect();
