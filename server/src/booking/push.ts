import { createECDH } from 'node:crypto';
import { generateRequestDetails } from 'web-push';
import type { PushMessage, PushResult, PushSender, PushSubscription } from './contracts.js';

export type PushConfig = { publicKey: string; privateKey: string };

const timeoutMs = 10_000;
/** After this the push service drops the message. The owner still finds it in the bell. */
const lifetimeSeconds = 12 * 60 * 60;

export function loadPushConfig(env: NodeJS.ProcessEnv): PushConfig | undefined {
  const publicKey = env.RUHMAYA_PUSH_PUBLIC_KEY?.trim();
  const privateKey = env.RUHMAYA_PUSH_PRIVATE_KEY?.trim();
  if (!publicKey && !privateKey) return;
  if (!publicKey || !privateKey) throw new Error('Set RUHMAYA_PUSH_PUBLIC_KEY and RUHMAYA_PUSH_PRIVATE_KEY together.');
  let derived: string | undefined;
  try {
    const pair = createECDH('prime256v1');
    pair.setPrivateKey(Buffer.from(privateKey, 'base64url'));
    derived = pair.getPublicKey('base64url');
  } catch { /* Reported below, without the key. */ }
  if (derived !== publicKey) {
    throw new Error('RUHMAYA_PUSH_PUBLIC_KEY and RUHMAYA_PUSH_PRIVATE_KEY are not a key pair. Generate both with: npx web-push generate-vapid-keys');
  }
  return { publicKey, privateKey };
}

/** The server posts to this address, so only the browsers' own push services are accepted. */
export function isPushEndpoint(value: string) {
  if (!URL.canParse(value)) return false;
  const { protocol, hostname, port, username, password } = new URL(value);
  return protocol === 'https:' && !port && !username && !password && (
    hostname === 'fcm.googleapis.com' ||
    hostname === 'updates.push.services.mozilla.com' ||
    hostname.endsWith('.notify.windows.com') ||
    hostname.endsWith('.push.apple.com'));
}

function retryAfter(value: string | null, now: number) {
  if (!value) return;
  const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return delay > 0 ? delay : undefined;
}

export function createPushSender(config: PushConfig, subject: string, transport: typeof fetch = fetch): PushSender {
  return {
    publicKey: config.publicKey,
    async send(subscription: PushSubscription, message: PushMessage): Promise<PushResult> {
      let response: Response;
      try {
        const request = generateRequestDetails(subscription, JSON.stringify(message), {
          vapidDetails: { subject, ...config }, TTL: lifetimeSeconds, urgency: 'high',
        });
        const headers = new Headers();
        for (const [name, value] of Object.entries(request.headers)) {
          if (name !== 'Content-Length') headers.set(name, String(value));
        }
        response = await transport(request.endpoint, {
          method: 'POST', headers, body: new Uint8Array(request.body), redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
        });
        await response.body?.cancel();
      } catch {
        return { outcome: 'retry' };
      }
      if (response.ok) return { outcome: 'sent' };
      const { status } = response;
      if (status === 404 || status === 410) return { outcome: 'gone' };
      if (status === 429 || status >= 500) return { outcome: 'retry', status, afterMs: retryAfter(response.headers.get('Retry-After'), Date.now()) };
      return { outcome: 'rejected', status };
    },
  };
}
