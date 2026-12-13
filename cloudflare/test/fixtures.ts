import type { EventEnvelope, PublicMatch, PublicSnapshotState, SnapshotEnvelope } from '../src/protocol';

export const TEST_TOKEN = 'integration-test-token';

export const MATCH: PublicMatch = {
  id: 'm1',
  tournamentId: 't1',
  round: 0,
  roundName: 'Round 1',
  position: 0,
  bracket: 'winners',
  state: 'WAITING',
  participantAId: 'p1',
  participantBId: null,
  scoreA: 0,
  scoreB: 0,
  winnerId: null,
  fieldId: '1',
  startedAt: null,
  finishedAt: null,
  halftimeScore: null,
  timer: {
    mode: 'down',
    running: false,
    anchorAt: null,
    elapsedMs: 0,
    periodStartElapsedMs: 0,
    period: 1,
    periodCount: 2,
    periodDurationSec: 300,
    breakEndsAt: null,
    breakRemainingMs: null,
    expired: false,
  },
  radball: null,
  custom: null,
  shootout: null,
};

export const SNAPSHOT_STATE: PublicSnapshotState = {
  tournament: {
    id: 't1',
    name: 'Test Cup',
    format: 'radball',
    status: 'RUNNING',
    startedAt: 1000,
    completedAt: null,
    championId: null,
  },
  fields: [{ id: '1', name: 'Field 1' }],
  participants: [{ id: 'p1', name: 'Team A', team: 'RV Test', seed: null, logo: null, fieldId: null }],
  matches: [MATCH],
  standings: null,
  settings: {
    tournamentName: 'Test Cup',
    language: 'en',
    theme: 'dark',
    primaryColor: '#2f6fe4',
    accentColor: '#f1c21b',
    logoDataUrl: null,
    showSponsorBar: true,
    invertDisplayColors: false,
    displayScreen: 'scores',
    publicDisplayScreen: 'scores',
    clockStyle: 'classic',
    fieldNames: ['Field 1'],
    displayScreens: {},
    displayMessages: {},
  },
  events: [
    { seq: 1, ts: 1000, type: 'MATCH_STARTED', fieldId: '1', matchId: 'm1', message: 'Match started.' },
  ],
  publishedAt: 1000,
};

export function snapshot(syncId: string, seq: number, eventId = `snap-${seq}`): SnapshotEnvelope {
  return {
    schema: 1,
    kind: 'snapshot',
    syncId,
    seq,
    eventId,
    createdAt: 1000 + seq,
    state: SNAPSHOT_STATE,
  };
}

export function scoreEvent(syncId: string, seq: number, scoreA: number, eventId = `evt-${seq}`): EventEnvelope {
  return {
    schema: 1,
    kind: 'event',
    syncId,
    seq,
    eventId,
    prevSeq: seq - 1,
    createdAt: 2000 + seq,
    changes: {
      matches: {
        upserts: [{ ...MATCH, scoreA, state: 'RUNNING' }],
        removals: [],
      },
      events: [
        { seq, ts: 2000 + seq, type: 'SCORE_UPDATED', fieldId: '1', matchId: 'm1', message: 'Score updated.' },
      ],
    },
  };
}
