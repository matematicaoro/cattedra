import React, { useState } from 'react';
import {
  Cloud,
  Database,
  RefreshCw,
  RotateCcw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { SyncStatusState } from '../db/syncEngine';
import type { DbDiagnostics } from '../hooks/useTeacherWorkspace';

interface ArchitectureSyncViewProps {
  syncState: SyncStatusState;
  diagnostics: DbDiagnostics;
  onUpdateSyncCode: (newCode: string) => Promise<void>;
  onForceSync: () => Promise<void>;
  onResetDemo: () => Promise<void>;
}

export const ArchitectureSyncView: React.FC<ArchitectureSyncViewProps> = ({
  syncState,
  diagnostics,
  onUpdateSyncCode,
  onForceSync,
  onResetDemo,
}) => {
  const [codeDraft, setCodeDraft] = useState(syncState.syncCode);
  const [savingCode, setSavingCode] = useState(false);

  const handleSaveCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeDraft.trim()) return;
    setSavingCode(true);
    try {
      await onUpdateSyncCode(codeDraft);
    } finally {
      setSavingCode(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Architettura dati, offline e sincronizzazione cloud
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Stato in tempo reale del database locale IndexedDB, coda di
            sincronizzazione offline e replica multi-dispositivo.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!syncState.online || syncState.syncing}
            onClick={onForceSync}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${syncState.syncing ? 'animate-spin' : ''}`}
            />
            Sincronizza ora
          </button>
          <button
            type="button"
            onClick={onResetDemo}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Ripristina demo
          </button>
        </div>
      </div>

      {/* Live Telemetry & Multi-Device Workspace Code */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-blue-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Sincronizzazione multi-dispositivo
            </h2>
          </div>

          <form onSubmit={handleSaveCode} className="space-y-3">
            <label className="block text-xs font-medium text-slate-700">
              Codice Workspace Docente (inseriscilo su tablet, telefono o PC per
              condividere i dati in tempo reale)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={codeDraft}
                onChange={(e) => setCodeDraft(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
              />
              <button
                type="submit"
                disabled={savingCode}
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
              >
                {savingCode ? 'Collego...' : 'Collega'}
              </button>
            </div>
          </form>

          <dl className="grid grid-cols-2 gap-4 pt-3 border-t border-slate-100 text-xs">
            <div>
              <dt className="text-slate-500">Connettività</dt>
              <dd className="mt-1 font-medium text-slate-900 flex items-center gap-1.5">
                {syncState.online ? (
                  <>
                    <Wifi className="w-3.5 h-3.5 text-emerald-700" />
                    Online {syncState.realtimeConnected ? '(Stream SSE attivo)' : ''}
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3.5 h-3.5 text-amber-700" />
                    Offline (Operativo in locale)
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">ID Dispositivo</dt>
              <dd className="mt-1 font-mono-tabular text-slate-900">
                {syncState.deviceId || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Modifiche in coda (Outbox)</dt>
              <dd className="mt-1 font-mono-tabular font-semibold text-slate-900">
                {syncState.pendingChanges}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Ultima sincronizzazione</dt>
              <dd className="mt-1 font-mono-tabular text-slate-900">
                {syncState.lastSyncedAt
                  ? new Date(syncState.lastSyncedAt).toLocaleTimeString('it-IT')
                  : 'In attesa'}
              </dd>
            </div>
          </dl>
          {syncState.lastError && (
            <p className="text-xs text-amber-800">{syncState.lastError}</p>
          )}
        </section>

        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-slate-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Ispezione Database Locale (IndexedDB)
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-xs">
            {[
              ['Classi', diagnostics.classesCount],
              ['Unità didattiche', diagnostics.unitsCount],
              ['Lezioni in agenda', diagnostics.lessonsCount],
              ['Verifiche', diagnostics.assessmentsCount],
              ['Vacanze / Uscite', diagnostics.holidaysCount],
              ['Tombstone sync', diagnostics.tombstonesCount],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="rounded-lg border border-slate-200 bg-slate-50/60 p-3"
              >
                <div className="text-slate-500">{label}</div>
                <div className="mt-1 text-lg font-mono-tabular font-semibold text-slate-900">
                  {val}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Architectural Blueprint Documentation */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900">
            01. Struttura Database Locale (Offline-First)
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Tutti i dati risiedono in <strong>IndexedDB</strong> (
            <code className="font-mono-tabular">cattedra_offline_db</code>) con
            8 object store indicizzati: <code className="font-mono-tabular">classes</code>,{' '}
            <code className="font-mono-tabular">units</code>,{' '}
            <code className="font-mono-tabular">lessons</code>,{' '}
            <code className="font-mono-tabular">assessments</code>,{' '}
            <code className="font-mono-tabular">holidays</code>,{' '}
            <code className="font-mono-tabular">notifications</code>,{' '}
            <code className="font-mono-tabular">syncOutbox</code> e{' '}
            <code className="font-mono-tabular">meta</code>.
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            Ogni scrittura aggiorna immediatamente lo store locale (latenza 0ms)
            e accoda una mutazione atomica nella{' '}
            <code className="font-mono-tabular">syncOutbox</code>. Il Service
            Worker PWA precacha l’intera app per funzionamento completo anche
            senza rete in classe.
          </p>
        </article>

        <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900">
            02. Strategia Sync Multi-Dispositivo &amp; Conflitti
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Ogni record conserva metadati{' '}
            <code className="font-mono-tabular">
              {'{ version, updatedAt, deleted }'}
            </code>
            . Le eliminazioni usano <em>soft-delete tombstones</em> per
            propagarsi correttamente anche ai dispositivi rimasti offline.
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            Alla riconnessione, il motore esegue il flush della coda su{' '}
            <code className="font-mono-tabular">/api/sync/push</code> con
            risoluzione deterministica <strong>Last-Write-Wins</strong> su{' '}
            <code className="font-mono-tabular">(version, updatedAt)</code>,
            effettua il delta pull tramite{' '}
            <code className="font-mono-tabular">since</code> e notifica gli
            altri dispositivi in tempo reale via{' '}
            <strong>Server-Sent Events (SSE)</strong>.
          </p>
        </article>

        <article className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5">
          <h3 className="text-sm font-semibold text-slate-900">
            03. Lezioni saltate
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Quando una lezione salta (o si aggiunge un’uscita didattica), lo
            storico svolto resta com’è e gli argomenti non ancora fatti passano
            alle lezioni successive, nell’ordine del piano: tutto slitta di una
            lezione. Le verifiche restano nelle loro date.
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            Se prima di una verifica le lezioni non bastano, l’ultima lezione
            raccoglie gli argomenti rimasti e compare un avviso. Il docente può
            eliminare l’argomento di una lezione saltata: in quel caso le
            lezioni successive restano dove erano. Niente tagli automatici.
          </p>
        </article>
      </div>
    </div>
  );
};
