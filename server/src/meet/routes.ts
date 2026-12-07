import { Router } from 'express';
import { BookingError } from '../booking/contracts.js';
import type { Booking } from '../booking/booking.js';
import type { Principal } from '../ruhmaya/access.js';
import type { FeatureServices, RuhmayaFeature } from '../ruhmaya/app.js';
import { forbidden, missing, Problem, uuid } from '../ruhmaya/http.js';
import type { MeetConfig } from './config.js';
import { createGoogleMeet } from './google-meet.js';
import { meetingPresence } from './presence.js';

type BookingReader = Pick<Booking<Principal | undefined>, 'meeting'>;

export function createMeetPresenceFeature(
  host: Pick<FeatureServices, 'access' | 'principal'>,
  config: MeetConfig,
  booking?: BookingReader
): RuhmayaFeature {
  const google = createGoogleMeet(config.credentials);
  const router = Router();
  const { manual, identities } = config;
  if (manual) {
    router.get('/test/presence', async (req, res) => {
      await host.access.require(host.principal(req), 'management');
      res.json(meetingPresence(await google.participantSessions(manual.link, manual.expected)));
    });
  }

  if (booking) {
    const readTarget = async (principal: Principal, sessionId: string) => {
      let meeting;
      try {
        meeting = await booking.meeting(principal, sessionId);
      } catch (error) {
        if (error instanceof BookingError && error.status === 404) throw missing();
        if (error instanceof BookingError && error.status === 403) throw forbidden();
        throw error;
      }
      if (!meeting.clientId || !meeting.joinUrl) {
        throw new Problem(409, 'MEET_SESSION_NOT_READY', 'This appointment needs a client and a ready Meet link.');
      }
      const { record } = await host.access.require(principal, 'booking:read', { clientId: meeting.clientId, sessionId });
      const client = identities?.clients.get(meeting.clientId);
      const instructor = record?.instructorId && identities?.instructors.get(record.instructorId);
      if (!record?.assignmentId || !client || !instructor || client === instructor) {
        throw new Problem(409, 'MEET_IDENTITIES_UNAVAILABLE', 'Verify the Google accounts for the client and assigned instructor.');
      }
      return { link: meeting.joinUrl, assignmentId: record.assignmentId, expected: { client, instructor } };
    };

    router.get('/sessions/:sessionId/presence', async (req, res) => {
      const principal = host.principal(req);
      const sessionId = uuid.parse(req.params.sessionId);
      const target = await readTarget(principal, sessionId);
      const sessions = await google.participantSessions(target.link, target.expected);
      const current = await readTarget(principal, sessionId);
      if (target.link !== current.link || target.assignmentId !== current.assignmentId) {
        throw new Problem(409, 'MEET_SESSION_CHANGED', 'The meeting or instructor assignment changed. Check presence again.');
      }
      res.json(meetingPresence(sessions));
    });
  }
  return { owner: { path: '/meet', router } };
}
