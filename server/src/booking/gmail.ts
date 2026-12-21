import { z } from 'zod';
import type { MailProvider } from './contracts.js';

export const gmailSendScope = 'https://www.googleapis.com/auth/gmail.send';
const endpoint = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const sent = z.object({ id: z.string().min(1).max(256) });

/** `RUHMAYA_MAIL_FROM`: `ruhmaya.life@gmail.com` or `RUHMAYA <ruhmaya.life@gmail.com>`. */
export function loadMailFrom(env: NodeJS.ProcessEnv) {
  const raw = env.RUHMAYA_MAIL_FROM?.trim();
  if (!raw) return;
  const match = /^(?:([^<>"\r\n]*?)\s*<([^<>\s]+)>|([^<>\s]+))$/.exec(raw);
  const address = match?.[2] ?? match?.[3];
  if (!match || !z.email().safeParse(address).success) {
    throw new Error('Set RUHMAYA_MAIL_FROM to an email address, optionally as "Name <address>".');
  }
  return { name: match[1]?.trim() || undefined, address: address! };
}

export type GmailOptions = {
  from: { name?: string; address: string };
  /** A refreshable OAuth access token for the sending account, granted the gmail.send scope. */
  accessToken(signal: AbortSignal, rejectedToken?: string): Promise<string>;
  fetch?: typeof fetch;
};

/**
 * Sends booking notices as the authorised Gmail account.
 * The Gmail API has no idempotency key, so a send whose response is lost can be repeated by the
 * email worker's retry. Any HTTP error response means Gmail did not send, so those retries are safe.
 */
export function createGmailMail(options: GmailOptions): MailProvider {
  const transport = options.fetch ?? fetch;
  const from = options.from.name ? `${encodeWord(options.from.name)} <${options.from.address}>` : options.from.address;

  return {
    async send(input, signal) {
      if (!z.email().safeParse(input.to).success || /[\r\n]/.test(input.to)) throw new Error('Invalid recipient');
      const raw = Buffer.from(message(from, input)).toString('base64url');
      let token = await options.accessToken(signal);
      for (let attempt = 0; ; attempt++) {
        const response = await transport(endpoint, {
          method: 'POST', signal, redirect: 'error',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ raw })
        });
        if (response.status === 401 && attempt === 0) {
          void response.body?.cancel().catch(() => {});
          token = await options.accessToken(signal, token);
          continue;
        }
        if (!response.ok) {
          void response.body?.cancel().catch(() => {});
          throw new Error(`Gmail send failed with status ${response.status}`);
        }
        return { providerMessageId: sent.parse(await response.json()).id };
      }
    }
  };
}

function message(from: string, input: { to: string; subject: string; text: string; html?: string }) {
  const boundary = 'ruhmaya-' + crypto.randomUUID();
  const part = (type: string, body: string) => [
    `Content-Type: ${type}; charset=UTF-8`,
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(body)
  ].join('\r\n');
  const headers = [
    `From: ${from}`,
    `To: ${input.to}`,
    `Subject: ${encodeWord(input.subject.replace(/[\r\n]+/g, ' '))}`,
    'MIME-Version: 1.0'
  ];
  if (input.html === undefined) return [...headers, part('text/plain', input.text)].join('\r\n');
  return [
    ...headers,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`, part('text/plain', input.text),
    `--${boundary}`, part('text/html', input.html),
    `--${boundary}--`, ''
  ].join('\r\n');
}

function encodeWord(value: string) {
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value).toString('base64')}?=`;
}

function base64Lines(value: string) {
  return Buffer.from(value).toString('base64').replace(/.{76}/g, '$&\r\n');
}
