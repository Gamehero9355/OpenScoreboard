/**
 * The custom tournament's authored structure, on the host desk.
 *
 * The wizard is where this structure is written -- the panel reads it back:
 * the groups with their teams and field pins, every authored round with its
 * games, and the final ranking the placement games have decided so far. A game
 * that has not started can still be taken out (the one structural edit the
 * format accepts); anything more is a reset and a fresh create, which is what
 * "authored in the wizard" means.
 */
import { useState } from 'react';
import type { Match, TournamentState } from '../../shared/types';
import { bracketRounds, nameOf, ordinal } from '../../shared/matchUtils';
import { live } from '../lib/live';
import { useI18n } from '../lib/useI18n';
import { Button, ConfirmDialog, Empty, MatchStateBadge, Panel } from './primitives';
import { slotSourceLabel } from '../lib/radball10';

/** A group game or round game of the custom format, labelled the way it waits. */
function sideLabel(state: TournamentState, match: Match, slot: 'A' | 'B'): string {
  const id = slot === 'A' ? match.participantAId : match.participantBId;

  if (id) return nameOf(state, id);
  const source = slot === 'A' ? match.slotA : match.slotB;

  if (source.kind === 'bye') return '—';

  return slotSourceLabel(state, source);
}

function CustomGameRow({
  state,
  match,
  isAdmin,
  onRemove,
}: {
  state: TournamentState;
  match: Match;
  isAdmin: boolean;
  onRemove: (match: Match) => void;
}) {
  const { t } = useI18n();
  const removable = isAdmin && (match.state === 'WAITING' || match.state === 'READY');
  const places = match.custom?.places ?? null;

  return (
    <div className="row g2 between">
      <span className="row g2 wrap">
        <span className={match.state === 'FINISHED' ? 'faint' : undefined}>
          {sideLabel(state, match, 'A')} {t('setup.custom.vs')} {sideLabel(state, match, 'B')}
        </span>
        {match.state === 'FINISHED' ? (
          <span className="tnum">
            {match.scoreA}:{match.scoreB}
          </span>
        ) : (
          <MatchStateBadge state={match.state} />
        )}
        {places ? (
          <span className="tiny faint">
            {t('setup.custom.placePreview', { winner: ordinal(places[0]), loser: ordinal(places[1]) })}
          </span>
        ) : null}
      </span>
      {removable ? (
        <Button size="sm" tone="ghost" aria-label={t('setup.custom.removeGame')} onClick={() => onRemove(match)}>
          ✕
        </Button>
      ) : null}
    </div>
  );
}

export function CustomStructurePanel({ state, isAdmin }: { state: TournamentState; isAdmin: boolean }) {
  const { t } = useI18n();
  const custom = state.custom;
  const [pendingRemove, setPendingRemove] = useState<Match | null>(null);

  if (!custom) return null;

  // Group games live in round 1; every authored round follows from round 2.
  const rounds = bracketRounds(state).filter((bucket) => bucket.round >= 2);

  return (
    <Panel title={t('host.customStructure')} flush>
      <div className="stack g3">
        <section className="stack g2">
          <h3 className="rb-group__title">{t('setup.step.groups')}</h3>
          {custom.groupOrder.map((groupId) => {
            const group = custom.groups[groupId];

            if (!group) return null;

            return (
              <div key={groupId} className="stack g1">
                <div className="row g2 between">
                  <strong>{group.name}</strong>
                  <span className="tiny faint">
                    {group.fieldId ? state.fields[group.fieldId]?.name : null}
                    {custom.rankings[groupId] ? ` · ${t('custom.rankingPublished')}` : ''}
                  </span>
                </div>
                <span className="tiny">{group.teamIds.map((teamId) => nameOf(state, teamId)).join(' · ')}</span>
              </div>
            );
          })}
        </section>
        {rounds.map((round) => (
          <section key={`${round.round}:${round.name}`} className="stack g1">
            <div className="row g2 between">
              <h3 className="rb-group__title">{round.name}</h3>
              <span className="tiny faint">{t('custom.gamesCount', { n: round.matches.length })}</span>
            </div>
            {round.matches.map((match) => (
              <CustomGameRow key={match.id} state={state} match={match} isAdmin={isAdmin} onRemove={setPendingRemove} />
            ))}
          </section>
        ))}
        <section className="stack g1">
          <h3 className="rb-group__title">{t('custom.finalPlaces')}</h3>
          {custom.places.length === 0 ? (
            <Empty>{t('custom.notDecided')}</Empty>
          ) : (
            custom.places.map((entry) => (
              <div key={entry.place} className="row g2 between">
                <span className="row g2">
                  <span className="badge tnum">{ordinal(entry.place)}</span>
                  <span>{entry.teamId ? nameOf(state, entry.teamId) : '—'}</span>
                </span>
                {entry.source ? <span className="tiny faint">{entry.source}</span> : null}
              </div>
            ))
          )}
        </section>
      </div>
      {pendingRemove ? (
        <ConfirmDialog
          title={t('setup.custom.removeGame')}
          body={t('dialog.removeMatchBody', { round: pendingRemove.roundName })}
          confirmLabel={t('setup.custom.removeGame')}
          onCancel={() => setPendingRemove(null)}
          onConfirm={() => {
            const match = pendingRemove;

            setPendingRemove(null);

            if (match) void live.commandLoud('match.remove', { matchId: match.id });
          }}
        />
      ) : null}
    </Panel>
  );
}
