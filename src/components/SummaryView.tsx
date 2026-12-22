import React, { useMemo, useState } from 'react';
import { getTodayIso } from '../engine/rescheduler';
import {
  ACTIVITY_META,
  formatMinutes,
  getLessonActivities,
  isMainAssessment,
} from '../engine/activities';
import { getCorrectionTasks } from '../engine/agenda';
import { periodLabel } from '../engine/periods';
import type {
  ActivityKind,
  Assessment,
  ClassRoom,
  LessonSlot,
  TermType,
} from '../types/domain';

interface SummaryViewProps {
  classes: ClassRoom[];
  lessons: LessonSlot[];
  assessments: Assessment[];
  onOpenClassCalendar: (classId: string) => void;
}

type PeriodFilter = 'all' | TermType;

interface ClassStats {
  cls: ClassRoom;
  doneByKind: Map<ActivityKind, number>;
  plannedByKind: Map<ActivityKind, number>;
  doneMinutes: number;
  plannedMinutes: number;
  toConfirmMinutes: number;
  mainDone: number;
  mainPlanned: number;
  minRequired: number;
  followUpsOpen: number;
  followUpsDone: number;
  correctionsLate: number;
  correctionsPending: number;
}

/** Raggruppamento delle attività per le barre del riepilogo. */
const GROUPS: Array<{ id: string; label: string; kinds: ActivityKind[]; bar: string }> = [
  { id: 'teoria', label: 'Spiegazione e ripasso', kinds: ['spiegazione', 'ripasso'], bar: 'bg-blue-500' },
  { id: 'pratica', label: 'Esercitazione e laboratorio', kinds: ['esercitazione', 'laboratorio'], bar: 'bg-emerald-500' },
  {
    id: 'prove',
    label: 'Verifiche e prove',
    kinds: [
      'verifica_scritta',
      'verifica_orale',
      'verifica_pratica',
      'verifica_recupero',
      'interrogazione_compensativa',
      'verifica_suppletiva',
    ],
    bar: 'bg-rose-500',
  },
  { id: 'altro', label: 'Correzioni, ore libere e di riserva', kinds: ['correzione_consegna', 'ora_riserva', 'ora_libera', 'altro'], bar: 'bg-slate-400' },
];

function computeStats(
  cls: ClassRoom,
  lessons: LessonSlot[],
  assessments: Assessment[],
  period: PeriodFilter,
  today: string,
): ClassStats {
  const doneByKind = new Map<ActivityKind, number>();
  const plannedByKind = new Map<ActivityKind, number>();
  let doneMinutes = 0;
  let plannedMinutes = 0;
  let toConfirmMinutes = 0;
  for (const l of lessons) {
    if (l.deleted || l.classId !== cls.id) continue;
    if (period !== 'all' && l.term !== period) continue;
    if (l.status === 'annullata' || l.status === 'da_riprogrammare') continue;
    const ratio = l.status === 'svolta' ? 1 : l.status === 'parziale' ? (l.completionRatio ?? 0.5) : 0;
    for (const a of getLessonActivities(l)) {
      if (ratio > 0) {
        const m = a.minutes * ratio;
        doneByKind.set(a.kind, (doneByKind.get(a.kind) ?? 0) + m);
        doneMinutes += m;
      } else if (l.date >= today) {
        plannedByKind.set(a.kind, (plannedByKind.get(a.kind) ?? 0) + a.minutes);
        plannedMinutes += a.minutes;
      } else {
        toConfirmMinutes += a.minutes;
      }
    }
  }
  const clsAssessments = assessments.filter(
    (a) => !a.deleted && a.classId === cls.id && (period === 'all' || a.term === period),
  );
  const main = clsAssessments.filter(isMainAssessment);
  const followUps = clsAssessments.filter((a) => !isMainAssessment(a));
  const corrections = getCorrectionTasks([cls], clsAssessments, today);
  return {
    cls,
    doneByKind,
    plannedByKind,
    doneMinutes,
    plannedMinutes,
    toConfirmMinutes,
    mainDone: main.filter((a) => a.status === 'svolta').length,
    mainPlanned: main.filter((a) => a.status !== 'svolta').length,
    minRequired:
      period === 'trimestre'
        ? cls.minVerificheTrimestre
        : period === 'pentamestre'
          ? cls.minVerifichePentamestre
          : cls.minVerificheTrimestre + cls.minVerifichePentamestre,
    followUpsOpen: followUps.filter((a) => a.status !== 'svolta').length,
    followUpsDone: followUps.filter((a) => a.status === 'svolta').length,
    correctionsLate: corrections.filter((t) => t.overdue).length,
    correctionsPending: corrections.length,
  };
}

function groupMinutes(map: Map<ActivityKind, number>, kinds: ActivityKind[]): number {
  return kinds.reduce((s, k) => s + (map.get(k) ?? 0), 0);
}

function hours(minutes: number): string {
  const h = minutes / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1).replace('.', ',')}h`;
}

const StackedBar: React.FC<{ map: Map<ActivityKind, number>; total: number }> = ({ map, total }) => (
  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
    {total > 0 &&
      GROUPS.map((g) => {
        const m = groupMinutes(map, g.kinds);
        if (m <= 0) return null;
        return (
          <div
            key={g.id}
            className={`${g.bar} h-full border-r border-white last:border-r-0`}
            style={{ width: `${(m / total) * 100}%` }}
            title={`${g.label}: ${hours(m)}`}
          />
        );
      })}
  </div>
);

export const SummaryView: React.FC<SummaryViewProps> = ({
  classes,
  lessons,
  assessments,
  onOpenClassCalendar,
}) => {
  const today = getTodayIso();
  const activeClasses = useMemo(() => classes.filter((c) => !c.deleted), [classes]);
  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [selectedId, setSelectedId] = useState<string>(activeClasses[0]?.id ?? '');
  const labelSource = activeClasses.find((c) => c.id === selectedId) ?? activeClasses[0];

  const stats = useMemo(
    () => activeClasses.map((c) => computeStats(c, lessons, assessments, period, today)),
    [activeClasses, lessons, assessments, period, today],
  );
  const selected = stats.find((s) => s.cls.id === selectedId) ?? stats[0];

  const allKinds = useMemo(() => {
    if (!selected) return [] as ActivityKind[];
    const set = new Set<ActivityKind>([...selected.doneByKind.keys(), ...selected.plannedByKind.keys()]);
    return (Object.keys(ACTIVITY_META) as ActivityKind[]).filter((k) => set.has(k));
  }, [selected]);

  if (activeClasses.length === 0) {
    return <p className="text-sm text-slate-600">Aggiungi una classe per vedere il riepilogo.</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Riepilogo</h1>
          <p className="mt-1 text-sm text-slate-600">
            Come stai usando il tempo in classe e a che punto sono le verifiche.
          </p>
        </div>
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {(
            [
              ['all', 'Tutto l’anno'],
              ['trimestre', periodLabel(labelSource, 'trimestre')],
              ['pentamestre', periodLabel(labelSource, 'pentamestre')],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setPeriod(val)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                period === val ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Tutte le classi</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Classe</th>
                <th className="px-4 py-3 font-semibold">Ore svolte</th>
                <th className="px-4 py-3 font-semibold min-w-[12rem]">Uso del tempo (svolto)</th>
                <th className="px-4 py-3 font-semibold">Verifiche</th>
                <th className="px-4 py-3 font-semibold">Prove collegate aperte</th>
                <th className="px-4 py-3 font-semibold">Da correggere</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {stats.map((s) => {
                const mainTotal = s.mainDone + s.mainPlanned;
                return (
                  <tr
                    key={s.cls.id}
                    onClick={() => setSelectedId(s.cls.id)}
                    className={`cursor-pointer hover:bg-slate-50 ${selected?.cls.id === s.cls.id ? 'bg-blue-50/50' : ''}`}
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{s.cls.name}</div>
                      <div className="text-slate-500">{s.cls.subject}</div>
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-800">
                      {hours(s.doneMinutes)}
                      <span className="text-slate-400"> / {hours(s.doneMinutes + s.plannedMinutes)}</span>
                    </td>
                    <td className="px-4 py-3">
                      <StackedBar map={s.doneByKind} total={s.doneMinutes} />
                    </td>
                    <td className={`px-4 py-3 font-mono-tabular ${mainTotal < s.minRequired ? 'text-amber-700 font-semibold' : 'text-slate-800'}`}>
                      {s.mainDone} {s.mainDone === 1 ? 'svolta' : 'svolte'} · {s.mainPlanned} in programma
                      <div className="font-sans text-[11px] font-normal text-slate-500">minimo {s.minRequired}</div>
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-800">{s.followUpsOpen}</td>
                    <td className={`px-4 py-3 font-mono-tabular ${s.correctionsLate > 0 ? 'font-semibold text-red-700' : 'text-slate-800'}`}>
                      {s.correctionsPending}
                      {s.correctionsLate > 0 && <span className="font-sans text-[11px]"> ({s.correctionsLate} in ritardo)</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
          {GROUPS.map((g) => (
            <span key={g.id} className="inline-flex items-center gap-1.5">
              <span className={`inline-block h-2 w-2 rounded-full ${g.bar}`} />
              {g.label}
            </span>
          ))}
        </div>
      </section>

      {selected && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Dettaglio {selected.cls.name}
            </h2>
            <button
              type="button"
              onClick={() => onOpenClassCalendar(selected.cls.id)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Apri il calendario della classe
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: 'Ore svolte', value: hours(selected.doneMinutes) },
              { label: 'Ore ancora in programma', value: hours(selected.plannedMinutes) },
              {
                label: 'Verifiche svolte / minimo',
                value: `${selected.mainDone} / ${selected.minRequired}`,
                warn: selected.mainDone + selected.mainPlanned < selected.minRequired,
              },
              {
                label: 'Prove collegate svolte / aperte',
                value: `${selected.followUpsDone} / ${selected.followUpsOpen}`,
              },
            ].map((tile) => (
              <div key={tile.label} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-[11px] font-medium text-slate-500">{tile.label}</div>
                <div className={`mt-1 font-mono-tabular text-xl font-semibold ${tile.warn ? 'text-amber-700' : 'text-slate-900'}`}>
                  {tile.value}
                </div>
              </div>
            ))}
          </div>

          {selected.toConfirmMinutes > 0 && (
            <p className="text-xs text-amber-800">
              {hours(selected.toConfirmMinutes)} di lezioni passate non sono ancora segnate come
              svolte: confermale in &ldquo;Oggi &amp; Diario&rdquo; per avere numeri precisi.
            </p>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Attività</th>
                  <th className="px-4 py-3 font-semibold text-right">Svolto</th>
                  <th className="px-4 py-3 font-semibold text-right">% dello svolto</th>
                  <th className="px-4 py-3 font-semibold text-right">In programma</th>
                  <th className="px-4 py-3 font-semibold min-w-[10rem]">% del programmato</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {allKinds.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                      Nessuna lezione nel periodo scelto.
                    </td>
                  </tr>
                ) : (
                  allKinds.map((k) => {
                    const done = selected.doneByKind.get(k) ?? 0;
                    const planned = selected.plannedByKind.get(k) ?? 0;
                    const plannedShare = selected.plannedMinutes > 0 ? planned / selected.plannedMinutes : 0;
                    return (
                      <tr key={k}>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex items-center gap-2">
                            <span className={`inline-block h-2 w-2 rounded-full ${ACTIVITY_META[k].bar}`} />
                            <span className="font-medium text-slate-800">{ACTIVITY_META[k].label}</span>
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-tabular text-slate-800">
                          {done > 0 ? formatMinutes(Math.round(done)) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-tabular text-slate-600">
                          {selected.doneMinutes > 0 && done > 0 ? `${Math.round((done / selected.doneMinutes) * 100)}%` : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-tabular text-slate-800">
                          {planned > 0 ? formatMinutes(planned) : '—'}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                              <div className={`h-full ${ACTIVITY_META[k].bar}`} style={{ width: `${plannedShare * 100}%` }} />
                            </div>
                            <span className="w-9 text-right font-mono-tabular text-[11px] text-slate-600">
                              {planned > 0 ? `${Math.round(plannedShare * 100)}%` : ''}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
