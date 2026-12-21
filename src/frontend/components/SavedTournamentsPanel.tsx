/**
 * The "Load" half of the New tournament page: one shelf of setups, the
 * dialogs that put a new one on it and rename one, and the shelf's file
 * transfer (export the shelf, import a shelf file).
 *
 * The event that ships with the app sits at the top of that shelf instead of in
 * a panel of its own, so there is a single place to look. It keeps its dashed
 * border and an "Example" badge, and offers Load and Edit but no rename or
 * remove: it is app code rather than host data, so editing it asks for a shelf
 * name and files the result as the host's own setup.
 *
 * Loading does not create anything. It fills the wizard, which then shows the
 * same review step as any other setup -- so a saved setup is a head start, never
 * a shortcut past the confirmation that would otherwise be skipped.
 */
import { useState } from 'react';
import { EXAMPLE_SETUPS, type ExampleSetup } from '../../shared/examples';
import { ordinal } from '../../shared/ordinal';
import { savedTournamentsJson, savedSetupFilename } from '../../shared/exports';
import type { SavedTournamentCategory, SavedTournamentEntry, SavedTournamentLibrary } from '../../shared/types';
import type { TournamentResults } from '../../shared/stats';
import { live } from '../lib/live';
import { savedSetupFacts, savedSetupLabel, savedSetupSummary, savedSetups } from '../lib/saved';
import { standingStatusLabel } from '../lib/radball';
import { asTranslate, useI18n } from '../lib/useI18n';
import { cx, downloadBlob, formatDateTime } from '../lib/util';
import { SavedSetupTransfer } from './SavedSetupTransfer';
import { IconDownload, IconEdit, IconList, IconSave, IconTrash } from './icons';
import { Badge, Button, ConfirmDialog, Modal, Panel, TextField } from './primitives';

const MAX_LABEL = 80;

export function SavedTournamentsPanel({
  library,
  /** Which shelf this panel shows: ordinary saved setups or finished events. */
  category = 'saved',
  /** The shelf entry the wizard was loaded from, if any. */
  activeId,
  onLoad,
  onEdit,
  onLoadExample,
  onEditExample,
  onSave,
}: {
  library: SavedTournamentLibrary | null | undefined;
  category?: SavedTournamentCategory;
  activeId: string | null;
  onLoad: (entry: SavedTournamentEntry) => void;
  onEdit: (entry: SavedTournamentEntry) => void;
  onLoadExample: (example: ExampleSetup) => void;
  onEditExample: (example: ExampleSetup) => void;
  onSave: () => void;
}) {
  const { t } = useI18n();
  const finished = category === 'finished';
  const entries = savedSetups(library).filter((entry) => (entry.category ?? 'saved') === category);
  const [renaming, setRenaming] = useState<SavedTournamentEntry | null>(null);
  const [removing, setRemoving] = useState<SavedTournamentEntry | null>(null);
  const [stats, setStats] = useState<TournamentResults | null>(null);
  const [busy, setBusy] = useState(false);

  const rename = async (name: string) => {
    if (!renaming) return;
    setBusy(true);
    const result = await live.command('setup.rename', { id: renaming.id, name });
    setBusy(false);

    if (!result.ok) {
      live.pushToast('error', result.error ?? t('err.generic'));

      return;
    }

    setRenaming(null);
    live.pushToast('success', t('saved.renamedToast', { name }));
  };

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    const result = await live.command('setup.remove', { id: removing.id });
    setBusy(false);

    if (!result.ok) {
      live.pushToast('error', result.error ?? t('err.generic'));

      return;
    }

    setRemoving(null);
    live.pushToast('info', t('saved.removedToast', { name: removing.name }));
  };

  return (
    <div className="setup-shelf">
      <Panel
        title={finished ? t('setup.finishedTitle') : t('setup.saved')}
        actions={
          finished ? null : (
            <Button size="sm" onClick={onSave}>
              <IconSave size={14} />
              {t('action.save')}
            </Button>
          )
        }
      >
        <div className="stack g3">
          <p className="hint">{finished ? t('saved.finishedHint') : t('saved.intro')}</p>
          {entries.length === 0 ? (
            <div className="setup-shelf__empty">
              <strong>{finished ? t('saved.noFinished') : t('saved.onlyExample')}</strong>
              {finished ? null : (
                <span className="small dim">
                  {t('saved.onlyExampleBefore')}{' '}
                  <strong>{t('saved.saveCurrentSetup')}</strong> {t('saved.onlyExampleAfter')}
                </span>
              )}
            </div>
          ) : null}
          <ul className="setup-shelf__list">
            {finished ? null : EXAMPLE_SETUPS.map((example) => (
              <li key={example.id} className={cx('setup-shelf__card', 'setup-shelf__card--example')}>
                <div className="setup-shelf__main">
                  <span className="setup-shelf__name">{example.name}</span>
                  <span className="setup-shelf__event">{example.description}</span>
                  <span className="setup-shelf__meta">
                    <Badge tone="accent">{t('saved.exampleBadge')}</Badge>
                    <span className="small dim">
                      {(() => {
                        // One summary per example, not three translations of
                        // the same sentence per render.
                        const summary = savedSetupSummary(example.setup, asTranslate(t));

                        return `${summary.format} · ${summary.roster} · ${summary.rule} · ${t('saved.shipsWithApp')}`;
                      })()}
                    </span>
                  </span>
                </div>
                <div className="setup-shelf__actions">
                  <Button size="sm" tone="primary" onClick={() => onLoadExample(example)}>
                    {t('setup.load')}
                  </Button>
                  <Button size="sm" onClick={() => onEditExample(example)} title={t('saved.changeExampleTitle')}>
                    {t('action.modify')}
                  </Button>
                </div>
              </li>
            ))}
            {entries.map((entry) => (
              <SavedSetupCard
                key={entry.id}
                entry={entry}
                active={entry.id === activeId}
                onLoad={() => onLoad(entry)}
                onEdit={() => onEdit(entry)}
                onRename={() => setRenaming(entry)}
                onRemove={() => setRemoving(entry)}
                onStats={() => setStats(entry.results ?? null)}
                finished={finished}
              />
            ))}
          </ul>
          {finished ? null : <SavedSetupTransfer bulk={false} />}
        </div>

        {renaming ? (
          <RenameSetupDialog
            entry={renaming}
            busy={busy}
            onClose={() => setRenaming(null)}
            onConfirm={(name) => void rename(name)}
          />
        ) : null}

        {stats ? <FinishedStatsDialog results={stats} onClose={() => setStats(null)} /> : null}

        {removing ? (
          <ConfirmDialog
            title={t('saved.removeTitle')}
            body={
              <p>{t('saved.removeBody', { label: savedSetupLabel(removing) })}</p>
            }
            confirmLabel={t('action.delete')}
            tone="danger"
            busy={busy}
            onConfirm={() => void remove()}
            onCancel={() => setRemoving(null)}
          />
        ) : null}
      </Panel>
    </div>
  );
}

function SavedSetupCard({
  entry,
  active,
  onLoad,
  onEdit,
  onRename,
  onRemove,
  onStats,
  finished = false,
}: {
  entry: SavedTournamentEntry;
  active: boolean;
  onLoad: () => void;
  onEdit: () => void;
  onRename: () => void;
  onRemove: () => void;
  onStats: () => void;
  finished?: boolean;
}) {
  const { t } = useI18n();
  const label = savedSetupLabel(entry);
  const facts = savedSetupFacts(entry, Date.now(), t);

  return (
    <li className={cx('setup-shelf__card', active && 'setup-shelf__card--active')}>
      <div className="setup-shelf__main">
        {finished && entry.results ? (
          <button
            type="button"
            className="setup-shelf__name setup-shelf__name--link"
            onClick={onStats}
            title={t('saved.statsTitle')}
          >
            {label}
          </button>
        ) : (
          <span className="setup-shelf__name">{label}</span>
        )}
        {entry.setup.name && entry.setup.name !== label ? (
          <span className="setup-shelf__event faint">{entry.setup.name}</span>
        ) : null}
        <span className="setup-shelf__meta">
          <Badge tone="info">{facts.format}</Badge>
          {finished ? <Badge tone="accent">{t('saved.finishedBadge')}</Badge> : null}
          <span className="small dim">
            {facts.roster} ·{' '}
            {t(facts.fields === 1 ? 'saved.fieldOne' : 'saved.fieldMany', { n: facts.fields })}
            {facts.rule ? ` · ${facts.rule}` : ''} · {facts.updated}
          </span>
        </span>
      </div>
      <div className="setup-shelf__actions">
        {finished && entry.results ? (
          <Button size="sm" onClick={onStats} title={t('saved.statsTitle')}>
            <IconList size={14} /> {t('saved.statistics')}
          </Button>
        ) : null}
        <Button size="sm" tone="primary" onClick={onLoad}>
          {t('setup.load')}
        </Button>
        <Button size="sm" onClick={onEdit} title={t('saved.changeTitle')}>
          {t('action.modify')}
        </Button>
        <Button size="sm" tone="ghost" aria-label={`${t('action.rename')}: ${label}`} onClick={onRename}>
          <IconEdit size={14} />
        </Button>
        <Button
          size="sm"
          tone="ghost"
          title={t('saved.exportOneTitle')}
          aria-label={`${t('saved.exportOneTitle')}: ${label}`}
          onClick={() => downloadBlob(savedTournamentsJson([entry]), savedSetupFilename(entry), 'application/json')}
        >
          <IconDownload size={14} />
        </Button>
        <Button size="sm" tone="ghost" aria-label={`${t('action.delete')}: ${label}`} onClick={onRemove}>
          <IconTrash size={14} />
        </Button>
      </div>
    </li>
  );
}

/**
 * File the wizard under a shelf label, or update the entry that already owns
 * that label.
 *
 * The label alone decides which entry is written: the server keeps one entry per
 * label, so "update" and "save" are one action with different wording rather than
 * two things for the host to choose between. The dialog says which one is about
 * to happen, because quietly replacing a setup would be worse than asking.
 */
export function SaveSetupDialog({
  /** The shelf entry this label would overwrite, when there is one. */
  clash,
  initialName,
  busy,
  onClose,
  onConfirm,
}: {
  clash: SavedTournamentEntry | null;
  initialName: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (name: string, overwriteId: string | null) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  const trimmed = name.trim();
  const tooLong = trimmed.length > MAX_LABEL;
  const replaces = clash !== null && trimmed.toLowerCase() === clash.name.toLowerCase();
  const canSave = trimmed.length > 0 && !tooLong;

  return (
    <Modal
      title={t('action.save')}
      onClose={onClose}
      footer={
        <>
          <Button tone="ghost" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button
            tone="primary"
            busy={busy}
            disabled={!canSave}
            onClick={() => onConfirm(trimmed, replaces ? clash.id : null)}
          >
            {replaces ? t('action.replace') : t('action.save')}
          </Button>
        </>
      }
    >
      <div className="stack g3">
        <TextField
          label={t('action.rename')}
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={MAX_LABEL}
          autoFocus
          placeholder={t('saved.labelPlaceholder')}
          hint={t('saved.labelHint')}
          error={tooLong ? t('saved.labelTooLong', { n: MAX_LABEL }) : undefined}
        />
        {replaces ? (
          <div className="setup-callout">
            <strong>{t('saved.updatesTitle', { name: clash.name })}</strong>
            <span>{t('saved.updatesBody')}</span>
          </div>
        ) : (
          <p className="hint">{t('saved.createHintBody')}</p>
        )}
      </div>
    </Modal>
  );
}

function RenameSetupDialog({
  entry,
  busy,
  onClose,
  onConfirm,
}: {
  entry: SavedTournamentEntry;
  busy: boolean;
  onClose: () => void;
  onConfirm: (name: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(entry.name);
  const trimmed = name.trim();
  const tooLong = trimmed.length > MAX_LABEL;
  const unchanged = trimmed === entry.name;

  return (
    <Modal
      title={t('action.rename')}
      onClose={onClose}
      footer={
        <>
          <Button tone="ghost" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button
            tone="primary"
            busy={busy}
            disabled={trimmed.length === 0 || tooLong || unchanged}
            onClick={() => onConfirm(trimmed)}
          >
            {t('action.rename')}
          </Button>
        </>
      }
    >
      <TextField
        label={t('action.rename')}
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={MAX_LABEL}
        autoFocus
        hint={t('saved.renameHint', { name: entry.setup.name })}
        error={tooLong ? t('saved.labelTooLong', { n: MAX_LABEL }) : undefined}
      />
    </Modal>
  );
}

/** The statistics captured when the event was filed, read from the shelf. */
function FinishedStatsDialog({
  results,
  onClose,
}: {
  results: TournamentResults;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();

  return (
    <Modal
      title={`${results.tournamentName} · ${t('saved.statistics')}`}
      onClose={onClose}
      wide
      footer={<Button onClick={onClose}>{t('action.close')}</Button>}
    >
      <div className="stack g3">
        <p className="small dim">
          {t('results.for')} {results.finishedMatches}/{results.totalMatches} · {t('results.participantStats')} ·{' '}
          {formatDateTime(results.generatedAt, locale)}
        </p>
        {results.finalPlaces?.length ? (
          <Panel title={t('custom.finalPlaces')} flush>
            <div className="stack g1 place-list">
              {results.finalPlaces.map((entry) => (
                <div key={entry.place} className="row g2 place-list__row">
                  <span className="badge badge--place tnum">{ordinal(entry.place)}</span>
                  <span className="place-list__team">{entry.name}</span>
                </div>
              ))}
            </div>
          </Panel>
        ) : null}
        {results.groups?.length ? (
          <div className="stack g2">
            <h3 className="label">{t('results.groupStatistics')}</h3>
            <div className="scroll" style={{ maxHeight: '40vh' }}>
              <div className="stack g3">
                {results.groups.map((group) => (
                  <Panel
                    key={group.groupId}
                    title={group.phaseName ? `${group.phaseName} · ${group.groupName}` : group.groupName}
                    flush
                  >
                    <table className="table">
                      <thead>
                        <tr>
                          <th className="num">#</th>
                          <th>{t('results.team')}</th>
                          <th className="num" title={t('results.played')}>
                            MP
                          </th>
                          <th className="num" title={t('results.won')}>
                            W
                          </th>
                          <th className="num" title={t('results.drawn')}>
                            D
                          </th>
                          <th className="num" title={t('results.lost')}>
                            L
                          </th>
                          <th className="num" title={t('results.for')}>
                            GF
                          </th>
                          <th className="num" title={t('results.against')}>
                            GA
                          </th>
                          <th className="num" title={t('results.diff')}>
                            GD
                          </th>
                          <th className="num" title={t('results.pts')}>
                            PTS
                          </th>
                          <th>{t('radball.statusColumn')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.rows.map((row) => (
                          <tr key={row.teamId}>
                            <td className="num tnum">{row.rank}</td>
                            <td>
                              <strong>{row.name}</strong>
                            </td>
                            <td className="num tnum">{row.played}</td>
                            <td className="num tnum">{row.won}</td>
                            <td className="num tnum">{row.drawn}</td>
                            <td className="num tnum">{row.lost}</td>
                            <td className="num tnum">{row.goalsFor}</td>
                            <td className="num tnum">{row.goalsAgainst}</td>
                            <td className="num tnum">
                              {row.goalDiff > 0 ? `+${row.goalDiff}` : row.goalDiff}
                            </td>
                            <td className="num tnum">{row.points}</td>
                            <td className="rb-status">{row.note ?? standingStatusLabel(row, asTranslate(t))}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Panel>
                ))}
              </div>
            </div>
          </div>
        ) : null}
        <div className="scroll" style={{ maxHeight: '50vh' }}>
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>{t('results.participant')}</th>
                <th>{t('results.team')}</th>
                <th className="num">{t('results.played')}</th>
                <th className="num">{t('results.won')}</th>
                <th className="num">{t('results.lost')}</th>
                <th className="num">{t('results.drawn')}</th>
                <th className="num">{t('results.for')}</th>
                <th className="num">{t('results.against')}</th>
                <th className="num">{t('results.diff')}</th>
                <th className="num">{t('results.winPct')}</th>
                <th>{t('results.out')}</th>
              </tr>
            </thead>
            <tbody>
              {results.rows.map((row) => (
                <tr key={row.participantId}>
                  <td className="num">{row.place}</td>
                  <td>{row.name}</td>
                  <td className="dim">{row.team ?? '—'}</td>
                  <td className="num">{row.played}</td>
                  <td className="num">{row.wins}</td>
                  <td className="num">{row.losses}</td>
                  <td className="num">{row.draws}</td>
                  <td className="num">{row.pointsFor}</td>
                  <td className="num">{row.pointsAgainst}</td>
                  <td className="num">
                    {row.pointDifference > 0 ? `+${row.pointDifference}` : row.pointDifference}
                  </td>
                  <td className="num">{row.winRate}%</td>
                  <td className="dim small">
                    {row.place === 1 ? t('results.champion') : (row.eliminatedInRoundName ?? '—')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}