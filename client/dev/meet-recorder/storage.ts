export function consentEndpoint() {
  const session = new URLSearchParams(window.location?.search).get('session');
  return session === null ? '/api/owner/recording-consent/test' :
    '/api/owner/recording-consent/sessions/' + encodeURIComponent(session) + '/recorder';
}
export type StorageGrant = { ticket?: string; maxBytes: number; maxDuration: number };
export const recordingUrl = (ticket: string) => consentEndpoint() + '/recordings/' + encodeURIComponent(ticket);

export async function storageRequest(ticket: string, method: 'POST' | 'PUT' | 'DELETE', body?: Blob, durationMs?: number) {
  const url = recordingUrl(ticket) + (method === 'POST' ? '/seal' : '');
  const response = await fetch(url, { method, body, credentials: 'same-origin', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(method === 'PUT' ? 300000 : 7000),
    headers: body ? { 'Content-Type': 'video/webm', 'X-Recording-Duration-Ms': String(durationMs) } : undefined });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    const failure = new Error(error?.error?.message || 'The recording server is unavailable.');
    if (method === 'POST' && [401,403,404,409].includes(response.status)) failure.name = 'Ineligible';
    throw failure;
  }
}
