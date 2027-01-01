import { randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import express from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { renderEmail } from '../booking/email-layout.js';
import type { Draft } from '../booking/contracts.js';
import { logger } from '../brainer/observe.js';
import { digest } from '../brainer/security.js';
import type { Client } from './access.js';
import type { RuhmayaOptions } from './app.js';
import { email, Problem, unauthenticated, uuid } from './http.js';
import { Records, ttl } from './records.js';
import type { RecordBase } from './records.js';
import { hashStaffPassword } from './staff.js';

type Account = RecordBase & { email: string; passwordHash: string };
/** A password waiting for proof that its author can read the mailbox. */
type Pending = RecordBase & { email: string; passwordHash: string; codeHash: string; attempts: number };
type Session = RecordBase & { clientId: string; credentialVersion: string };

const derive = promisify(scrypt);
const minute = 60_000;
const lifetime = 8 * 60 * minute;
const codeLifetime = 15 * minute;
const attemptWindow = 15 * minute;
const maxCodeAttempts = 5;
const address = z.string().toLowerCase().pipe(email);
const signInInput = z.strictObject({ email: address, password: z.string().min(1).max(512) });
const registerInput = z.strictObject({ email: address, password: z.string().min(4).max(512) });
const verifyInput = z.strictObject({ registrationId: uuid, code: z.string().trim().regex(/^\d{6}$/) });

function limiter(max: number) {
  const entries = new Map<string, { count: number; until: number }>();
  return {
    take(key: string) {
      const now = Date.now();
      if (entries.size >= 10_000) for (const [name, entry] of entries) if (entry.until <= now) entries.delete(name);
      const current = entries.get(key);
      const entry = current && current.until > now ? current : { count: 0, until: now + attemptWindow };
      if (entry.count >= max || (!entries.has(key) && entries.size >= 10_000)) {
        throw new Problem(429, 'RATE_LIMIT', 'Too many attempts. Try again later.');
      }
      entry.count++;
      entries.set(key, entry);
    },
    clear(key: string) { entries.delete(key); }
  };
}

export function verificationEmail(origin: string, code: string) {
  const sentence = `Your RUHMAYA verification code is ${code}.`;
  return renderEmail(origin, {
    subject: 'Your RUHMAYA verification code', heading: 'Your RUHMAYA verification code', accent: 'verification code', preview: sentence,
    blocks: [
      { code, text: sentence },
      'Enter it on the RUHMAYA website within 15 minutes to set your password and sign in.',
      'If you did not ask for this, ignore this email. Do not share the code with anyone.'
    ]
  });
}

/**
 * Client accounts in the application database. Registering and resetting a password are the same operation:
 * a code sent to the mailbox proves ownership, then the submitted password becomes the account's password.
 * The response never reveals whether an address already has an account.
 */
export function clientAccounts({ secure, origin = 'https://ruhmaya.life', send }: {
  secure: boolean; origin?: string; send(draft: Draft): Promise<unknown>;
}) {
  const cookieName = secure ? '__Host-ruhmaya_client' : 'ruhmaya_client';
  const cookie = { path: '/', httpOnly: true, sameSite: 'lax' as const, secure };
  const dummyHash = 'scrypt:' + randomBytes(16).toString('hex') + ':' + randomBytes(32).toString('hex');
  const visitors = limiter(12);
  const mailboxes = limiter(3);
  // Short passwords are allowed, so cap guesses per account as well as per visitor.
  const logins = limiter(10);
  let hashing = 0;
  let tables: ReturnType<typeof open> | undefined;

  function open(records: Records) {
    return {
      accounts: records.table<Account>('client_accounts', [{ key: { email: 1 }, unique: true }]),
      pending: records.table<Pending>('client_registrations', [ttl]),
      sessions: records.table<Session>('client_sessions', [ttl])
    };
  }
  function db() {
    if (!tables) throw new Error('Client accounts are not ready');
    return tables;
  }
  const visitor = (req: Request) => req.ip ?? req.socket.remoteAddress ?? 'unknown';
  const accountByEmail = async (value: string) => (await db().accounts.list({ email: value }, undefined, 1))[0];

  async function limitedHashing<T>(work: () => Promise<T>) {
    if (hashing >= 4) throw new Problem(429, 'RATE_LIMIT', 'Too many attempts. Try again later.');
    hashing++;
    try { return await work(); } finally { hashing--; }
  }

  function token(req: Request) {
    const value = req.get('cookie')?.split(';').map(part => part.trim())
      .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    if (value && /^[a-f0-9]{64}$/.test(value)) return value;
  }

  async function startSession(req: Request, res: Response, account: Account) {
    const previous = token(req);
    if (previous) await db().sessions.remove(digest(previous));
    const next = randomBytes(32).toString('hex');
    const now = Date.now();
    await db().sessions.insert({
      _id: digest(next), clientId: account._id, credentialVersion: digest(account.passwordHash),
      createdAt: now, expiresAt: new Date(now + lifetime)
    });
    res.cookie(cookieName, next, { ...cookie, maxAge: lifetime }).sendStatus(204);
  }

  async function savePassword(value: string, passwordHash: string): Promise<Account> {
    const { accounts } = db();
    const existing = await accountByEmail(value);
    if (!existing) {
      const account = { _id: randomUUID(), email: value, passwordHash, createdAt: Date.now() };
      if (await accounts.insert(account)) return account;
    }
    // Another request may have created the account since the lookup.
    const current = existing ?? await accountByEmail(value);
    const updated = current && await accounts.update(current._id, { passwordHash });
    if (!updated) throw new Error('Could not save the client account');
    return updated;
  }

  const router = express.Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  }, express.json({ limit: '4kb', strict: true }));

  router.post('/register', async (req, res) => {
    const input = registerInput.parse(req.body);
    visitors.take(visitor(req));
    mailboxes.take(input.email);
    const registrationId = randomUUID();
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const now = Date.now();
    const passwordHash = await limitedHashing(() => hashStaffPassword(input.password));
    await db().pending.insert({
      _id: registrationId, email: input.email, passwordHash, codeHash: digest(registrationId + code), attempts: 0,
      createdAt: now, expiresAt: new Date(now + codeLifetime)
    });
    try {
      await send({
        to: input.email,
        ...verificationEmail(origin, code)
      });
    } catch {
      logger.error({ event: 'client_verification_email_failed' });
      await db().pending.remove(registrationId);
      throw new Problem(503, 'EMAIL_UNAVAILABLE', 'The verification email could not be sent. Try again later.');
    }
    res.status(202).json({ registrationId });
  });

  router.post('/verify', async (req, res) => {
    const input = verifyInput.parse(req.body);
    const { pending } = db();
    const invalid = () => new Problem(400, 'INVALID_CODE', 'The code is incorrect or has expired.');
    const record = await pending.get(input.registrationId);
    if (!record || record.attempts >= maxCodeAttempts) throw invalid();
    // Count the attempt before checking it, so parallel guesses cannot exceed the limit.
    if (!await pending.update(record._id, { attempts: record.attempts + 1 }, { attempts: record.attempts })) throw invalid();
    if (!timingSafeEqual(Buffer.from(digest(record._id + input.code)), Buffer.from(record.codeHash))) throw invalid();
    if (!await pending.remove(record._id)) throw invalid();
    const account = await savePassword(record.email, record.passwordHash);
    visitors.clear(visitor(req));
    logins.clear(record.email);
    await startSession(req, res, account);
  });

  router.post('/login', async (req, res) => {
    const input = signInInput.parse(req.body);
    visitors.take(visitor(req));
    logins.take(input.email);
    const account = await accountByEmail(input.email);
    const [, salt, expected] = (account?.passwordHash ?? dummyHash).split(':');
    const actual = await limitedHashing(() => derive(input.password, Buffer.from(salt, 'hex'), 32) as Promise<Buffer>);
    if (!timingSafeEqual(actual, Buffer.from(expected, 'hex')) || !account) throw unauthenticated();
    visitors.clear(visitor(req));
    logins.clear(input.email);
    await startSession(req, res, account);
  });

  router.post('/logout', async (req, res) => {
    const value = token(req);
    if (value) await db().sessions.remove(digest(value));
    res.clearCookie(cookieName, cookie).sendStatus(204);
  });

  return {
    async clientEmail(client: Client) {
      return (await db().accounts.get(client.id))?.email;
    },
    clients: {
      browser: { signInPath: '/client/sign-in', signInBeforeIntake: true },
      actions: ['booking:read', 'booking:change', 'history:read'],
      async authenticate(req) {
        const value = token(req);
        const session = value && await db().sessions.get(digest(value));
        const account = session && await db().accounts.get(session.clientId);
        // A new password ends the sessions opened with the old one.
        if (account && digest(account.passwordHash) === session.credentialVersion) return { kind: 'client', id: account._id };
      }
    },
    features: async services => {
      const records = new Records(services.db);
      tables = open(records);
      await records.ready();
      return [{ public: { path: '/accounts', router } }];
    }
  } satisfies Pick<RuhmayaOptions, 'clients' | 'features'> & { clientEmail(client: Client): Promise<string | undefined> };
}
