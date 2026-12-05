/**
 * The wizard's clock setting is one half, not the whole match: the engine
 * stores twice that value and splits it again into two equal halves. The
 * halftime break is written to the same settings object on create.
 */
import { describe, expect, it } from 'vitest';
import { buildEffectiveSetup, createDraft, exampleRosterFill, normaliseDraft } from '../src/frontend/pages/SetupPage';
import type { CreateTournamentInput } from '../src/shared/commands';
import { createTournament } from '../src/backend/tournament/engine';
import { adminCtx, createTestStore, rawJson, run } from './helpers';

const draftWithTeams = () => ({
  ...createDraft(),
  name: 'Half Cup',
  durationInput: '07:00',
  breakInput: '02:00',
  fieldBulk: exampleRosterFill({ format: 'single-elimination' as const, radballSetupMode: 'standard' as const }, 2),
});

describe('match duration in the setup wizard', () => {
  it('writes one half as the half length and twice that as the match total', async () => {
    const prepared = buildEffectiveSetup(draftWithTeams());

    if ('error' in prepared) throw new Error(prepared.error);

    expect(prepared.durationSec).toBe(420);
    expect(prepared.breakSec).toBe(120);
    expect(prepared.settings.defaultMatchDurationSec).toBe(840);
    expect(prepared.settings.breakDurationSec).toBe(120);

    const { store, dispose } = await createTestStore('setup-half-duration');

    try {
      run(store, adminCtx(store), (state, ctx, mut) => {
        createTournament(
          state,
          {
            ...prepared.payload,
            // SAFETY: buildEffectiveSetup put only settings keys through validateSettingsPatch before returning them.
            settings: prepared.settings as CreateTournamentInput['settings'],
            generateBracketNow: true,
          },
          ctx,
          mut,
        );
      });

      const match = Object.values(store.state.matches)[0];

      expect(match?.timer.durationSec).toBe(840);
      expect(match?.timer.periodDurationSec).toBe(420);
      expect(store.state.settings.breakDurationSec).toBe(120);
    } finally {
      await dispose();
    }
  });

  it('accepts a zero-length break and refuses one past the hour', () => {
    const zero = buildEffectiveSetup({ ...draftWithTeams(), breakInput: '00:00' });

    if ('error' in zero) throw new Error(zero.error);
    expect(zero.breakSec).toBe(0);

    const tooLong = buildEffectiveSetup({ ...draftWithTeams(), breakInput: '90:00' });

    expect('error' in tooLong).toBe(true);
  });

  it('keeps the wizard-only break field in a saved local draft', () => {
    const restored = normaliseDraft(rawJson({ ...draftWithTeams(), version: 1 }));

    expect(restored?.breakInput).toBe('02:00');
  });
});
