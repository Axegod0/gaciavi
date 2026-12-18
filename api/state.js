import { deriveBaseUrl, getCoordinator } from '../server/coordinator.js';
import { jsonResponse, optionsResponse } from '../server/httpCors.js';

export function OPTIONS() {
  return optionsResponse();
}

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const playerId = url.searchParams.get('playerId') || null;
    const baseUrl = deriveBaseUrl(request);
    const coord = getCoordinator();
    const snapshot = await coord.getStateSnapshot({ playerId, baseUrl });
    return jsonResponse({ ok: true, ...snapshot }, 200);
  } catch (err) {
    console.error('[api/state]', err);
    return jsonResponse({ ok: false, error: 'Oyun durumu alınamadı.' }, 500);
  }
}
