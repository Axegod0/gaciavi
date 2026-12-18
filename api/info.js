import { deriveBaseUrl, getCoordinator } from '../server/coordinator.js';
import { jsonResponse, optionsResponse } from '../server/httpCors.js';

export function OPTIONS() {
  return optionsResponse();
}

export async function GET(request) {
  try {
    const coord = getCoordinator();
    const baseUrl = deriveBaseUrl(request);
    const { joinInfo } = await coord.getStateSnapshot({ baseUrl });
    return jsonResponse(joinInfo, 200);
  } catch (err) {
    console.error('[api/info]', err);
    return jsonResponse({ ok: false, error: 'Oda bilgisi alınamadı.' }, 500);
  }
}
