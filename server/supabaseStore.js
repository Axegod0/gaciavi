import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

export const STATE_BUCKET = 'gaciavi-state';
export const THUMBS_BUCKET = 'gaciavi-thumbs';
export const STATE_OBJECT_PATH = 'rooms/active.json';
export const REALTIME_TOPIC = 'gaciavi-live';

let cachedClient = null;
let cachedKeySignature = '';
let bucketsInitPromise = null;
let memorySnapshot = null;

export function getSupabaseUrl() {
  return (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
}

export function getSupabaseServiceKey() {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_KEY ||
    ''
  ).trim();
}

export function isSupabaseConfigured() {
  return Boolean(getSupabaseUrl() && getSupabaseServiceKey());
}

export function isVercelWithoutSupabase() {
  return Boolean(process.env.VERCEL) && !isSupabaseConfigured();
}

export function getSupabaseAdmin() {
  const url = getSupabaseUrl();
  const key = getSupabaseServiceKey();
  if (!url || !key) return null;

  const sig = `${url}|${key.slice(0, 12)}`;
  if (!cachedClient || cachedKeySignature !== sig) {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    });
    cachedKeySignature = sig;
    bucketsInitPromise = null;
  }
  return cachedClient;
}

export async function ensureBuckets() {
  const supabase = getSupabaseAdmin();
  if (!supabase) return false;

  if (!bucketsInitPromise) {
    bucketsInitPromise = (async () => {
      const createIfMissing = async (name, opts) => {
        const { error } = await supabase.storage.createBucket(name, opts);
        if (error) {
          const msg = String(error.message || '').toLowerCase();
          if (
            error.statusCode === '409' ||
            error.status === 409 ||
            msg.includes('already exists') ||
            msg.includes('duplicate')
          ) {
            return;
          }
          throw error;
        }
      };

      await createIfMissing(STATE_BUCKET, { public: false });
      await createIfMissing(THUMBS_BUCKET, {
        public: true,
        fileSizeLimit: 524288
      });
      return true;
    })().catch((err) => {
      bucketsInitPromise = null;
      throw err;
    });
  }

  return bucketsInitPromise;
}

export async function uploadThumbnailIfNeeded(videoMeta) {
  if (!videoMeta || typeof videoMeta !== 'object') return videoMeta;
  const thumb = videoMeta.thumbnail;
  if (typeof thumb !== 'string' || !thumb.startsWith('data:image/')) {
    return videoMeta;
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return videoMeta;

  const match = thumb.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return videoMeta;

  const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(match[2], 'base64');

  const safeId = String(videoMeta.id || 'vid').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'vid';
  const filePath = `thumbs/${safeId}_${Date.now()}.${ext}`;

  try {
    await ensureBuckets();
    const { error } = await supabase.storage.from(THUMBS_BUCKET).upload(filePath, buffer, {
      upsert: true,
      contentType: mime,
      cacheControl: '3600'
    });
    if (error) {
      console.error('[supabaseStore] thumbnail upload failed:', error.message);
      return videoMeta;
    }
    const { data } = supabase.storage.from(THUMBS_BUCKET).getPublicUrl(filePath);
    if (data?.publicUrl) {
      return {
        ...videoMeta,
        thumbnail: data.publicUrl
      };
    }
  } catch (err) {
    console.error('[supabaseStore] thumbnail error:', err?.message || err);
  }

  return videoMeta;
}

export async function enrichTikTokVideoMeta(videoMeta, options = {}) {
  if (!videoMeta || typeof videoMeta !== 'object') return videoMeta;

  const rawUrl = typeof videoMeta.videoUrl === 'string' ? videoMeta.videoUrl.trim() : '';
  const idMatch = rawUrl.match(/\/(?:video|photo)\/(\d{15,22})/);
  if (!idMatch) return videoMeta;

  const videoId = idMatch[1];
  const needsAuthor = !videoMeta.author || videoMeta.author === '@tiktok' || videoMeta.author === 'tiktok';
  const needsCaption = !videoMeta.caption || !videoMeta.caption.trim();
  const needsThumb = !videoMeta.thumbnail;

  if (!needsAuthor && !needsCaption && !needsThumb) {
    return videoMeta;
  }

  const fetchImpl = options.fetchFn || fetch;
  const next = { ...videoMeta };

  try {
    const oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(rawUrl)}`;
    const res = await fetchImpl(oembedUrl, { signal: AbortSignal.timeout(2500) });
    if (!res || !res.ok) return next;

    const data = await res.json();
    if (!data || typeof data !== 'object') return next;

    if (needsAuthor && typeof data.author_unique_id === 'string' && data.author_unique_id.trim()) {
      const handle = data.author_unique_id.trim().replace(/^@/, '');
      next.author = `@${handle}`;
      if (rawUrl.includes('/@_/')) {
        next.videoUrl = `https://www.tiktok.com/@${handle}/video/${videoId}`;
      }
    }

    if (needsCaption && typeof data.title === 'string' && data.title.trim()) {
      next.caption = data.title.trim().slice(0, 140);
    }

    if (needsThumb && typeof data.thumbnail_url === 'string' && /^https?:\/\//i.test(data.thumbnail_url)) {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        try {
          const imgRes = await fetchImpl(data.thumbnail_url, { signal: AbortSignal.timeout(2500) });
          if (imgRes && imgRes.ok) {
            const contentType = imgRes.headers?.get?.('content-type') || 'image/jpeg';
            const arrayBuf = await imgRes.arrayBuffer();
            const buffer = Buffer.from(arrayBuf);
            const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
            const filePath = `thumbs/${videoId}_${Date.now()}.${ext}`;
            await ensureBuckets();
            const { error } = await supabase.storage.from(THUMBS_BUCKET).upload(filePath, buffer, {
              upsert: true,
              contentType,
              cacheControl: '3600'
            });
            if (!error) {
              const { data: pubData } = supabase.storage.from(THUMBS_BUCKET).getPublicUrl(filePath);
              if (pubData?.publicUrl) {
                next.thumbnail = pubData.publicUrl;
              }
            }
          }
        } catch {
          // fallback below
        }
      }
      if (!next.thumbnail) {
        next.thumbnail = data.thumbnail_url;
      }
    }
  } catch (err) {
    console.warn('[supabaseStore] oEmbed enrich skipped:', err?.message || err);
  }

  return next;
}

export async function loadRoomSnapshot() {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return memorySnapshot ? structuredClone(memorySnapshot) : null;
  }

  await ensureBuckets();
  const { data, error } = await supabase.storage
    .from(STATE_BUCKET)
    .download(STATE_OBJECT_PATH);

  if (error) {
    const msg = String(error.message || '').toLowerCase();
    if (
      error.status === 404 ||
      error.statusCode === '404' ||
      error.status === 400 ||
      msg.includes('not found') ||
      msg.includes('object not found') ||
      msg.includes('no such')
    ) {
      return null;
    }
    throw error;
  }

  if (!data) return null;
  const text = await data.text();
  if (!text) return null;
  return JSON.parse(text);
}

export async function saveRoomSnapshot(snapshot) {
  memorySnapshot = structuredClone(snapshot);
  const supabase = getSupabaseAdmin();
  if (!supabase) return true;

  await ensureBuckets();
  const body = Buffer.from(JSON.stringify(snapshot), 'utf8');
  const { error } = await supabase.storage
    .from(STATE_BUCKET)
    .upload(STATE_OBJECT_PATH, body, {
      upsert: true,
      contentType: 'application/json',
      cacheControl: '0'
    });

  if (error) {
    console.error('[supabaseStore] saveRoomSnapshot failed:', error.message);
    throw error;
  }
  return true;
}

export function resetMemorySnapshot() {
  memorySnapshot = null;
}

export async function broadcastRealtimeUpdate(payload) {
  const url = getSupabaseUrl();
  const key = getSupabaseServiceKey();
  if (!url || !key) return false;

  try {
    const res = await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messages: [
          {
            topic: REALTIME_TOPIC,
            event: 'sync',
            payload
          }
        ]
      })
    });
    if (!res.ok) {
      console.error('[supabaseStore] broadcast failed:', res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error('[supabaseStore] broadcast error:', err?.message || err);
    return false;
  }
}

export function subscribeRealtimeUpdates(onSync) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return () => {};
  }

  const channelName = REALTIME_TOPIC;
  const channel = supabase
    .channel(channelName, {
      config: {
        broadcast: { self: false }
      }
    })
    .on('broadcast', { event: 'sync' }, (msg) => {
      if (msg && msg.payload) {
        onSync(msg.payload);
      }
    })
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR') {
        console.error('[supabaseStore] realtime channel error:', crypto.randomUUID());
      }
    });

  return () => {
    void supabase.removeChannel(channel);
  };
}
