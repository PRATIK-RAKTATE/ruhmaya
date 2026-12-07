import { z } from 'zod';
import { id, uuid } from '../ruhmaya/http.js';
import { googleUserId, meetingCode } from './google-meet.js';
import type { ExpectedParticipants, MeetCredentials } from './google-meet.js';

const identityMap = z.strictObject({
  clients: z.record(uuid, googleUserId),
  instructors: z.record(id, googleUserId)
});

export type MeetConfig = {
  credentials: MeetCredentials;
  identities?: { clients: ReadonlyMap<string, string>; instructors: ReadonlyMap<string, string> };
  manual?: { link: string; expected: ExpectedParticipants };
};

export function loadMeetConfig(env: NodeJS.ProcessEnv): MeetConfig | undefined {
  const clientId = env.RUHMAYA_MEET_CLIENT_ID?.trim();
  const clientSecret = env.RUHMAYA_MEET_CLIENT_SECRET?.trim();
  const refreshToken = env.RUHMAYA_MEET_REFRESH_TOKEN?.trim();
  const identityJson = env.RUHMAYA_MEET_GOOGLE_USER_IDS?.trim();
  const link = env.RUHMAYA_MEET_TEST_LINK?.trim();
  const client = env.RUHMAYA_MEET_TEST_CLIENT_GOOGLE_USER_ID?.trim();
  const instructor = env.RUHMAYA_MEET_TEST_INSTRUCTOR_GOOGLE_USER_ID?.trim();
  if (![clientId, clientSecret, refreshToken, identityJson, link, client, instructor].some(Boolean)) return;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Set RUHMAYA_MEET_CLIENT_ID, RUHMAYA_MEET_CLIENT_SECRET and RUHMAYA_MEET_REFRESH_TOKEN together.');
  }

  const config: MeetConfig = { credentials: { clientId, clientSecret, refreshToken } };
  if (identityJson) {
    try {
      const { clients, instructors } = identityMap.parse(JSON.parse(identityJson));
      config.identities = { clients: new Map(Object.entries(clients)), instructors: new Map(Object.entries(instructors)) };
    } catch {
      throw new Error('RUHMAYA_MEET_GOOGLE_USER_IDS must map RUHMAYA client and instructor IDs to Google users/... IDs.');
    }
  }
  if (link || client || instructor) {
    if (!link || !meetingCode(link) || !client || !instructor ||
      !googleUserId.safeParse(client).success || !googleUserId.safeParse(instructor).success || client === instructor) {
      throw new Error('Set RUHMAYA_MEET_TEST_LINK and two distinct RUHMAYA_MEET_TEST_*_GOOGLE_USER_ID values.');
    }
    config.manual = { link, expected: { client, instructor } };
  }
  return config;
}
