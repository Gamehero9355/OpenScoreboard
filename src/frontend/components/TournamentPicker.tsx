/**
 * Pick which of the tournaments running on the host a report page shows.
 * Hidden when only one event is loaded, so the three report pages keep their
 * usual shape for a single-tournament event.
 */
import type { TournamentOption } from '../lib/tournamentChoice';
import { useI18n } from '../lib/useI18n';

export function TournamentPicker({
  options,
  value,
  onChange,
}: {
  options: TournamentOption[];
  value: string;
  onChange: (id: string) => void;
}) {
  const { t } = useI18n();

  if (options.length < 2) return null;

  return (
    <label className="row g2">
      <span className="label">{t('results.viewTournament')}</span>
      <select
        className="select"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={t('results.viewTournament')}
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
            {option.fields ? ` · ${option.fields}` : ''}
          </option>
        ))}
      </select>
    </label>
  );
}
