/**
 * File transfer for the saved-setup shelf: such a file imported back onto this
 * shelf, and -- outside the shelf page -- the whole shelf as one portable file.
 *
 * Used in two homes: Settings → Export, where the bulk download of every setup
 * belongs, and under the shelf on the New tournament page, where each card
 * carries its own export button instead and only the import side is needed
 * (`bulk={false}`). The import is the admin `setup.import` command; the server
 * sanitises every entry and files them alongside what it already has. The
 * second import button skips the file picker entirely: the server mirrors the
 * shelf to one file per setup under `<dataDir>/setups/`, so copying those
 * files to another PC and pressing "From data folder" there is the whole
 * transfer (`setup.importFolder`).
 */
import { useState } from 'react';
import { backupFilename, savedTournamentsJson } from '../../shared/exports';
import { isRecord, isString, orderedSavedTournaments, type JsonValue } from '../../shared/types';
import { live } from '../lib/live';
import { useLive } from '../lib/hooks';
import { useI18n } from '../lib/useI18n';
import { downloadBlob } from '../lib/util';
import { IconDownload, IconUpload } from './icons';
import { Button, ConfirmDialog } from './primitives';

/** One imported setup as it travels to `setup.import`: a type alias, so the entry list is a JsonValue on the wire. */
type ImportEntry = {
  id: string | null;
  name: string;
  setup: JsonValue;
};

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
      const doc: JsonValue = JSON.parse(await file.text());

      if (!isRecord(doc) || doc.kind !== 'saved-tournaments' || !Array.isArray(doc.entries)) {
        live.pushToast('error', t('saved.importInvalid'));

        return;
      }

      for (const raw of doc.entries) {
        // `setup` accepts any non-null JSON object, arrays included -- exactly
        // what `typeof === 'object'` let through before; the server sanitises it.
        if (!isRecord(raw) || !isString(raw.name) || !(isRecord(raw.setup) || Array.isArray(raw.setup))) continue;

        entries.push({
          id: isString(raw.id) && raw.id !== '' ? raw.id : null,
          name: raw.name,
          setup: raw.setup,
        });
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
        {/* Every setup is also written to the data folder as its own file, so a
        transfer usually never needs the file picker: copy the files into the
        other PC's `setups` folder and press this. The import only runs on this
        press, and the outcome travels in the ack (as `detail`) so this device
        can word the toast in its own language -- the server's info notify is
        never rendered as a toast. */}
        <Button
          size="sm"
          onClick={() => {
            void live.command('setup.importFolder', {}).then((result) => {
              if (!result.ok) {
                live.pushToast('error', result.error ?? t('saved.importInvalid'));

                return;
              }

              const detail = result.detail;

              // An ok ack without a result means the server process is older
              // than this page (it predates the detail field). Report that
              // instead of silently reading it as "nothing found" -- a shelf
              // the server did import must not be reported as an empty folder.
              if (!detail) {
                live.pushToast('error', t('saved.importFolderStale'));

                return;
              }

              if (detail.imported > 0) {
                let text =
                  detail.imported === 1
                    ? t('saved.importFolderDoneOne')
                    : t('saved.importFolderDoneMany', { n: detail.imported });

                if (detail.skipped > 0) text += ` ${t('saved.importFolderSkipped', { n: detail.skipped })}`;

                if (detail.unreadable > 0) text += ` ${t('saved.importFolderUnreadable', { n: detail.unreadable })}`;
                live.pushToast('success', text);
              } else if (detail.skipped > 0) {
                live.pushToast('info', t('saved.importFolderShelfOnly'));
              } else if (detail.unreadable > 0) {
                live.pushToast('warn', t('saved.importFolderUnusable', { n: detail.unreadable, path: detail.folder ?? '' }));
              } else {
                live.pushToast('info', t('saved.importFolderEmpty', { path: detail.folder ?? '' }));
              }
            });
          }}
        >
          <IconUpload size={12} /> {t('saved.importFolderAction')}
        </Button>
      </div>
      <p className="hint">{t('saved.importFolderHint')}</p>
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
