import { useEffect, useState } from 'preact/hooks';
import {
  DB_VERSION,
  addAttempt,
  db,
  deviceId,
  getAttempts,
  getLogEntries,
  getSettings,
  putLogEntry,
  questionInfo,
  readAllData,
  saveSettings,
  syncLogDb,
  writeAllData,
} from '../db/db';
import { buildBackup, countersOf, mergeData, readBackup, type MergeReport } from '../domain/backup';
import { formatFr, localDateOf, today as todayLocal } from '../domain/dates';
import { importAtelierProgress, importLogCsv, type ImportReport } from '../domain/imports';
import { notifyDataChanged, onDataChanged, requestPersist, shareOrDownload, storageStatus, type StorageStatus } from './platform';

type Msg = { title: string; ok: boolean; lines: string[] };

const reportLines = (r: ImportReport): string[] => [
  `Lignes lues : ${r.read}`,
  `Importées : ${r.imported}`,
  `Déjà présentes (doublons) : ${r.duplicates}`,
  ...(r.empty ? [`Lignes vides ignorées : ${r.empty}`] : []),
  `Rejetées : ${r.rejected.length}`,
  ...r.rejected.slice(0, 20).map((x) => `  ligne ${x.line} : ${x.reason}`),
];

const mergeLines = (m: MergeReport): string[] => {
  const fmt = (o: Record<string, number>) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(', ') || 'rien';
  return [`Ajoutés : ${fmt(m.added)}`, `Mis à jour : ${fmt(m.updated)}`, `Effacés (effacés sur l’autre appareil) : ${fmt(m.erased)}`, `Ignorés car effacés ici : ${m.keptErased}`];
};

async function readFile(input: HTMLInputElement): Promise<{ name: string; text: string } | null> {
  const f = input.files?.[0];
  input.value = '';
  if (!f) return null;
  return { name: f.name, text: await f.text() };
}

export function DataPanel() {
  const [msg, setMsg] = useState<Msg | null>(null);
  const [lastExport, setLastExport] = useState<string | null>(null);
  const [counters, setCounters] = useState<Record<string, number> | null>(null);
  const [storage, setStorage] = useState<StorageStatus | null>(null);
  const refresh = async () => {
    const d = await db();
    setLastExport((await getSettings(d)).lastExportAt);
    setCounters(countersOf(await readAllData(d)));
    setStorage(await storageStatus());
  };
  useEffect(() => {
    void refresh();
    return onDataChanged(() => void refresh());
  }, []);

  const importProgress = async (e: Event) => {
    const f = await readFile(e.currentTarget as HTMLInputElement);
    if (!f) return;
    let json: unknown;
    try {
      json = JSON.parse(f.text);
    } catch {
      return setMsg({ title: `Import refusé — ${f.name}`, ok: false, lines: ['Ce n’est pas du JSON valide.'] });
    }
    const d = await db();
    const ids = new Set((await getAttempts(d)).map((a) => a.id));
    const { attempts, report } = importAtelierProgress(json, ids, await getSettings(d));
    for (const a of attempts) await addAttempt(d, a);
    setMsg({
      title: `Progression de l’atelier — ${f.name}`,
      ok: report.rejected.length === 0,
      lines: [...reportLines(report), 'Aucune ligne de carnet créée : le carnet passé vient du CSV du Sheet.'],
    });
    notifyDataChanged();
    void refresh();
  };

  const importCsv = async (e: Event) => {
    const f = await readFile(e.currentTarget as HTMLInputElement);
    if (!f) return;
    const d = await db();
    const { entries, report } = importLogCsv(f.text, await getLogEntries(d), await questionInfo(d));
    for (const x of entries) await putLogEntry(d, x, new Date(x.updatedAt));
    await syncLogDb(d, await getSettings(d));
    setMsg({ title: `Carnet (CSV) — ${f.name}`, ok: report.rejected.length === 0, lines: reportLines(report) });
    notifyDataChanged();
    void refresh();
  };

  const exportBackup = async () => {
    const d = await db();
    const now = new Date();
    const settings = await getSettings(d);
    const backup = buildBackup(await readAllData(d), DB_VERSION, await deviceId(d), now);
    const name = `gmat-coach-sauvegarde-${todayLocal(now, settings.timeZone)}.json`;
    const file = new File([JSON.stringify(backup)], name, { type: 'application/json' });
    const how = await shareOrDownload(file);
    if (how === 'cancelled') return;
    await saveSettings(d, { ...settings, lastExportAt: now.toISOString() }, now);
    setMsg({
      title: how === 'shared' ? 'Sauvegarde partagée' : 'Sauvegarde téléchargée',
      ok: true,
      lines: [name, ...Object.entries(backup.counts).map(([k, v]) => `${k} : ${v}`), 'Le pack privé n’est pas inclus : il s’importe une fois par appareil.'],
    });
    void refresh();
  };

  const importBackup = async (e: Event) => {
    const f = await readFile(e.currentTarget as HTMLInputElement);
    if (!f) return;
    let raw: unknown;
    try {
      raw = JSON.parse(f.text);
    } catch {
      return setMsg({ title: `Import refusé — ${f.name}`, ok: false, lines: ['Ce n’est pas du JSON valide.'] });
    }
    const r = readBackup(raw, DB_VERSION);
    if (!r.ok) return setMsg({ title: `Import refusé — ${f.name}`, ok: false, lines: [r.error, 'Rien n’a été modifié.'] });
    const d = await db();
    const local = await readAllData(d);
    const { data, report } = mergeData(local, r.backup.data);
    await writeAllData(d, data);
    await syncLogDb(d, await getSettings(d));
    const c = countersOf(await readAllData(d));
    setMsg({
      title: `Sauvegarde importée — ${f.name}`,
      ok: true,
      lines: [
        `Exportée le ${formatFr(localDateOf(new Date(r.backup.exportedAt)))} (schéma ${r.backup.schemaVersion})`,
        ...mergeLines(report),
        `Compteurs ici : ${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(', ')}`,
      ],
    });
    notifyDataChanged();
    void refresh();
  };

  const fileBtn = (label: string, accept: string, onChange: (e: Event) => void, testid: string) => (
    <label class="btn file">
      {label}
      <input type="file" accept={accept} onChange={onChange} data-testid={testid} />
    </label>
  );

  return (
    <section class="card" aria-labelledby="data-title" data-testid="data-panel">
      <h2 id="data-title">Sauvegarde et imports</h2>
      <p class="muted small">
        Dernier export : {lastExport ? formatFr(localDateOf(new Date(lastExport))) : 'jamais'}.
        {counters && ` Ici : ${counters.tentatives} tentatives, ${counters.questionsFaites} questions faites, ${counters.carnet} lignes de carnet, ${counters.mocks} mocks.`}
      </p>
      <div class="actions">
        <button class="btn primary" onClick={() => void exportBackup()} data-testid="export-backup">
          Exporter une sauvegarde
        </button>
        {fileBtn('Importer une sauvegarde…', '.json,application/json', (e) => void importBackup(e), 'backup-input')}
      </div>
      <p class="muted small">
        Pour passer d’un appareil à l’autre : exporter ici, importer là-bas. Les tentatives s’additionnent ; pour le reste, la modification la
        plus récente l’emporte ; ce qui a été effacé sur un appareil ne revient pas.
      </p>

      <h3>Imports des anciens outils</h3>
      <div class="actions">
        {fileBtn('Progression de l’atelier (.json)…', '.json,application/json', (e) => void importProgress(e), 'atelier-input')}
        {fileBtn('Carnet : CSV du Google Sheet…', '.csv,text/csv', (e) => void importCsv(e), 'csv-input')}
      </div>
      <p class="muted small">
        La progression de l’atelier ajoute des tentatives (questions faites, avancement du plan), sans ligne de carnet. Le carnet passé vient du
        CSV du Sheet, dédoublonné par livre + n° + date ; les CSV de l’atelier et de l’entraîneur sont aussi acceptés.
      </p>

      {msg && (
        <div class={`report ${msg.ok ? 'ok' : 'ko'}`} role="status" data-testid="data-report">
          <strong>{msg.title}</strong>
          <ul>
            {msg.lines.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </div>
      )}

      <h3>Stockage sur cet appareil</h3>
      <p class="small" data-testid="storage-status">
        {!storage
          ? '…'
          : !storage.supported
            ? 'Conservation garantie : non prise en charge par ce navigateur. Exporte régulièrement.'
            : storage.persisted
              ? 'Conservation garantie : accordée (le navigateur ne videra pas les données).'
              : 'Conservation garantie : pas encore accordée. Installe l’appli sur l’écran d’accueil, puis réessaie.'}
        {storage?.usageMb != null && ` · ${String(storage.usageMb).replace('.', ',')} Mo utilisés`}
      </p>
      {storage?.supported && !storage.persisted && (
        <button
          class="btn"
          onClick={async () => {
            await requestPersist();
            setStorage(await storageStatus());
          }}
        >
          Demander la conservation garantie
        </button>
      )}
    </section>
  );
}
