import { metric } from '@vercel/functions';
import { deriveBaseUrl, getCoordinator } from '../server/coordinator.js';
import { jsonResponse, optionsResponse } from '../server/httpCors.js';

export function OPTIONS() {
  return optionsResponse();
}

export async function POST(request) {
  const startedAt = performance.now();
  let action = 'unknown';
  let outcome = 'success';

  try {
    let body;
    try {
      body = await request.json();
    } catch {
      outcome = 'bad_request';
      return jsonResponse({ ok: false, error: 'Geçersiz JSON isteği.' }, 400);
    }

    if (!body || typeof body !== 'object' || typeof body.type !== 'string') {
      outcome = 'bad_request';
      return jsonResponse({ ok: false, error: 'Eksik işlem tipi (type).' }, 400);
    }

    action = body.type;
    const baseUrl = deriveBaseUrl(request);
    const coord = getCoordinator();
    const result = await coord.performAction(body, { baseUrl });

    if (!result.ok) {
      outcome = 'rejected';
      return jsonResponse(result, 400);
    }

    return jsonResponse(result, 200);
  } catch (err) {
    outcome = 'error';
    console.error('[api/action]', err);
    return jsonResponse(
      { ok: false, error: err?.message || 'Sunucu hatası oluştu.' },
      500
    );
  } finally {
    metric('gaciavi.action.count', 1, { action, outcome });
    metric('gaciavi.action.duration_ms', performance.now() - startedAt, { action, outcome });
  }
}
