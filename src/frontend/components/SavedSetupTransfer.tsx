/**
 * File transfer for the saved-setup shelf: such a file imported back onto this
 * shelf, and -- outside the shelf page -- the whole shelf as one portable file.
 *
 * Used in two homes: Settings → Export, where the bulk download of every setup
 * belongs, and under the shelf on the New tournament page, where each card
 * carries its own export button instead and only the import side is needed
 * (`bulk={false}`). The import is the admin `setup.import` command; the server
 * sanitises every entry and files them alongside what it already has.
 */
import { useState } from 'react';
import { backupFilename, savedTournamentsJson } from '../../shared/exports';
import { orderedSavedTournaments } from '../../shared/types';
import { live } from '../lib/live';
import { useLive } from '../lib/hooks';
import { useI18n } from '../lib/useI18n';
import { downloadBlob } from '../lib/util';
import { IconDownload, IconUpload } from './icons';
import { Button, ConfirmDialog } from './primitives';

interface ImportEntry {
  id: string | null;
  name: string;
  setup: unknown;
}

export function SavedSetupTransfer({ bulk = true }: { bulk?: boolean }) {
  const { t } = useI18n();
  const snapshot = useLive();
  const [importEntries, setImportEntries] = useState<ImportEntry[]>([]);
  const setups = orderedSavedTournaments(snapshot.state?.savedTournaments);

  const readFile = async (file: File): Promise<void> => {
    // The file is read whole into a string before anything is checked; a cap
    // here keeps a mis-picked huge file from strangling a low-RAM tablet.
    if (file.size > 5 * 1024 * 1024) {
      live.pushToast('error', t('settings.fileTooLarge', { n: 5 }));
      return;
    }
    const entries: ImportEntry[] = [];
    try {
      const doc = JSON.parse(await file.text()) as { kind?: unknown; entries?: unknown };
      if (doc?.kind !== 'saved-tournaments' || !Array.isArray(doc.entries)) {
        live.pushToast('error', t('saved.importInvalid'));
        return;
      }
      for (const raw of doc.entries) {
        if (
          typeof raw === 'object' &&
          raw !== null &&
          typeof (raw as { name?: unknown }).name === 'string' &&
          typeof (raw as { setup?: unknown }).setup === 'object' &&
          (raw as { setup?: unknown }).setup !== null
        ) {
          const entry = raw as { id?: unknown; name: string; setup: unknown };
          entries.push({
            id: typeof entry.id === 'string' && entry.id ? entry.id : null,
            name: entry.name,
            setup: entry.setup,
          });
        }
      }
    } catch {
      /* a file the browser could not read as JSON is handled below */
    }
    if (entries.length === 0) {
      live.pushToast('error', t('saved.importInvalid'));
      return;
    }
    setImportEntries(entries);
  };

  return (
    <div className="stack g3">
      {bulk ? (
        <>
          <p className="hint">{t('saved.exportHint')}</p>
          <div className="btn-row">
            <Button
              disabled={setups.length === 0}
              onClick={() =>
                downloadBlob(
                  savedTournamentsJson(setups),
                  backupFilename('saved-tournaments'),
                  'application/json',
                )
              }
            >
              <IconDownload size={13} /> {t('saved.exportAction')}
            </Button>
          </div>
        </>
      ) : null}
      <p className="hint">{t('saved.importHint')}</p>
      <div className="btn-row">
        <label className="btn btn--small">
          <IconUpload size={12} /> {t('saved.importAction')}
          <input
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void readFile(file);
              event.target.value = '';
            }}
          />
        </label>
      </div>
      {importEntries.length > 0 ? (
        <ConfirmDialog
          title={t('saved.importConfirmTitle')}
          confirmLabel={t('action.import')}
          onCancel={() => setImportEntries([])}
          onConfirm={() => {
            const entries = importEntries;
            setImportEntries([]);
            void live.command('setup.import', { entries }).then((result) => {
              if (result.ok) live.pushToast('success', t('saved.importedToast'));
              else live.pushToast('error', result.error ?? t('saved.importInvalid'));
            });
          }}
          body={<p>{t('saved.importConfirmBody', { n: importEntries.length })}</p>}
        />
      ) : null}
    </div>
  );
}
