import React, { useState } from 'react';
import { Download, FolderOpen, Copy, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { ClassRoom } from '../types/domain';
import { CAN_DOWNLOAD, STANDALONE } from '../config';
import { parsePlanTemplate, type PlanTemplate } from '../engine/planTemplate';

export interface ImportPlanResult {
  units: number;
  lessons: number;
  assessments: number;
  unplaced: number;
  sameYear: boolean;
}

/**
 * Salva la programmazione della classe su file (con le lezioni come le ha sistemate il docente)
 * e la ricarica, anche l'anno successivo, senza rielaborarla.
 */
export const SavedPlanPanel: React.FC<{
  classRoom: ClassRoom;
  onExport: (classId: string) => string | null;
  onImport: (classId: string, text: string) => Promise<ImportPlanResult>;
}> = ({ classRoom, onExport, onImport }) => {
  const [exported, setExported] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState<{ text: string; tpl: PlanTemplate } | null>(null);
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const year = classRoom.calendar.schoolYearStart.slice(0, 4);
  const fileName = `Programmazione ${classRoom.name} ${year}-${Number(year) + 1}.json`
    .replace(/[^\p{L}\p{N} ._-]/gu, '');

  const handleExport = () => {
    setMsg(null);
    const text = onExport(classRoom.id);
    if (!text) return;
    if (!CAN_DOWNLOAD) {
      setExported(text);
      setCopied(false);
      return;
    }
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg({ ok: true, text: `Salvato "${fileName}". Conservalo: l'anno prossimo lo ricarichi da qui.` });
  };

  const copy = async () => {
    if (!exported) return;
    try {
      await navigator.clipboard.writeText(exported);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const prepare = (text: string) => {
    setMsg(null);
    try {
      setPending({ text, tpl: parsePlanTemplate(text) });
    } catch (e) {
      setPending(null);
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'File non valido.' });
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) prepare(await file.text());
  };

  const confirmImport = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const r = await onImport(classRoom.id, pending.text);
      setPending(null);
      setPasted('');
      setMsg({
        ok: r.unplaced === 0,
        text:
          `Programmazione caricata: ${r.units} unità, ${r.lessons} lezioni, ${r.assessments} prove` +
          (r.sameYear ? ', nelle stesse date.' : ', nello stesso ordine sul calendario di quest’anno.') +
          (r.unplaced > 0
            ? ` Attenzione: ${r.unplaced} ${r.unplaced === 1 ? 'casella non trova' : 'caselle non trovano'} posto (quest'anno ci sono meno lezioni): guarda gli avvisi.`
            : ''),
      });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Caricamento non riuscito.' });
    } finally {
      setBusy(false);
    }
  };

  const tplLessons = pending?.tpl.events.filter((ev) => ev.kind === 'lezione').length ?? 0;
  const tplYear = pending?.tpl.schoolYearStart.slice(0, 4);

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-3">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-xs text-slate-700">
          <span className="font-semibold text-slate-900">Programmazione salvata</span> — salva le
          lezioni come le hai sistemate e ricaricale l&apos;anno prossimo, senza rielaborarle.
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Salva su file
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap">
            <FolderOpen className="w-3.5 h-3.5" />
            Carica programmazione salvata
            <input type="file" accept=".json,application/json" onChange={handleFile} className="hidden" />
          </label>
        </div>
      </div>

      {exported && (
        <div className="space-y-2">
          <p className="text-[11px] text-slate-600">
            Nella versione di prova online il browser blocca il download: copia il testo e incollalo
            in un file di testo chiamato <span className="font-mono">{fileName}</span>. Nell&apos;app
            installata il file si scarica direttamente.
          </p>
          <textarea
            readOnly
            value={exported}
            rows={4}
            className="w-full rounded border border-slate-300 bg-white p-2 font-mono text-[10px] text-slate-700"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={copy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              {copied ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copiato' : 'Copia'}
            </button>
            <button
              type="button"
              onClick={() => setExported(null)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
            >
              Chiudi
            </button>
          </div>
        </div>
      )}

      {STANDALONE && !pending && (
        <details className="text-[11px] text-slate-600">
          <summary className="cursor-pointer">Oppure incolla il contenuto di una programmazione salvata</summary>
          <textarea
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            rows={3}
            className="mt-2 w-full rounded border border-slate-300 bg-white p-2 font-mono text-[10px]"
          />
          <button
            type="button"
            disabled={!pasted.trim()}
            onClick={() => prepare(pasted)}
            className="mt-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Continua
          </button>
        </details>
      )}

      {pending && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              Programmazione di <strong>{pending.tpl.className}</strong> ({tplYear}/{Number(tplYear) + 1}):{' '}
              {pending.tpl.units.filter((u) => !u.continuationOf).length} unità, {tplLessons} lezioni,{' '}
              {pending.tpl.assessments.length} prove. Sostituisce unità, lezioni e prove attuali di{' '}
              {classRoom.name}. Prima controlla orario e date dell&apos;anno in &quot;Modifica orario e
              date&quot;: le lezioni vengono rimesse in quell&apos;ordine sul calendario della classe.
            </span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={confirmImport}
              className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-60"
            >
              {busy ? 'Caricamento…' : 'Carica e sostituisci'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setPending(null)}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs text-amber-900 hover:bg-amber-100/60"
            >
              Annulla
            </button>
          </div>
        </div>
      )}

      {msg && (
        <div
          className={`rounded-lg border p-2.5 text-xs ${
            msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {msg.text}
        </div>
      )}
    </div>
  );
};
