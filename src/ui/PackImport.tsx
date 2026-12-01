import { useEffect, useState } from 'preact/hooks';
import { db, getPackInfo, importPack, type PackInfo } from '../db/db';
import { validatePack } from '../domain/pack';

type Report =
  | { ok: true; file: string; read: number; imported: number; info: PackInfo }
  | { ok: false; file: string; read: number; errors: string[] };

const fmt = (n: number) => n.toLocaleString('fr-FR');

function frDateTime(iso: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}

export function PackImport() {
  const [info, setInfo] = useState<PackInfo | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);

  useEffect(() => {
    db()
      .then(getPackInfo)
      .then((i) => setInfo(i ?? null))
      .catch(() => setInfo(null));
  }, []);

  async function onFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // permet de rechoisir le même fichier
    if (!file) return;
    setBusy(true);
    setReport(null);
    try {
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        setReport({ ok: false, file: file.name, read: 0, errors: ['Fichier illisible : ce n’est pas du JSON valide.'] });
        return;
      }
      const v = validatePack(data);
      if (!v.ok || !v.pack) {
        setReport({ ok: false, file: file.name, read: v.read, errors: v.errors });
        return;
      }
      const saved = await importPack(await db(), v.pack);
      setInfo(saved);
      setReport({ ok: true, file: file.name, read: v.read, imported: v.pack.questions.length, info: saved });
    } catch (err) {
      setReport({
        ok: false,
        file: file.name,
        read: 0,
        errors: [`Échec de l’enregistrement sur l’appareil : ${err instanceof Error ? err.message : String(err)}`],
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section class="card" aria-labelledby="pack-title">
      <h2 id="pack-title">Pack privé</h2>
      <p class="muted small">
        Corrigés et index des livres officiels, gardés sur cet appareil uniquement. Fichier{' '}
        <code>gmat-pack-prive.json</code>, créé sur le Mac avec <code>npm run pack</code>.
      </p>

      <div class="status" data-testid="pack-status">
        {info === undefined ? (
          <span class="muted">Lecture…</span>
        ) : info === null ? (
          <span class="warn-text">Aucun pack importé sur cet appareil.</span>
        ) : (
          <span>
            <strong>{fmt(info.counts.distinct)} questions</strong> ({fmt(info.counts.keyed)} avec corrigé,{' '}
            {fmt(info.counts.selfGraded)} TPA en auto-correction) · importé le {frDateTime(info.importedAt)}
          </span>
        )}
      </div>

      <label class={busy ? 'btn primary file disabled' : 'btn primary file'}>
        {busy ? 'Import en cours…' : info ? 'Remplacer le pack…' : 'Importer le pack…'}
        <input
          type="file"
          accept=".json,application/json"
          onChange={onFile}
          disabled={busy}
          data-testid="pack-input"
        />
      </label>

      <p class="muted small">
        iPad : importe le fichier depuis l’app installée sur l’écran d’accueil, pas depuis Safari. Les deux ont des
        stockages séparés.
      </p>

      {report && (
        <div class={report.ok ? 'report ok' : 'report ko'} role="status" data-testid="pack-report">
          <strong>{report.ok ? 'Import réussi' : 'Import refusé'}</strong>
          <span class="muted small"> — {report.file}</span>
          <ul>
            <li>Questions lues : {fmt(report.read)}</li>
            <li>Importées : {report.ok ? fmt(report.imported) : 0}</li>
            {report.ok ? (
              <>
                <li>
                  Rejetées : 0 · doublons fusionnés : {report.info.counts.duplicatesMerged} · erratum :{' '}
                  {report.info.errata.join(', ') || 'aucun'}
                </li>
              </>
            ) : (
              <li>
                Rejet du fichier entier (rien n’a été modifié sur l’appareil). Raisons :
                <ul class="reasons">
                  {report.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </li>
            )}
          </ul>
        </div>
      )}
    </section>
  );
}
