import React from 'react';
import { ArrowDown, ArrowUp, Link2, Plus, Trash2 } from 'lucide-react';
import {
  ACTIVITY_META,
  EDITABLE_ACTIVITY_KINDS,
  formatMinutes,
  newActivityId,
  totalActivityMinutes,
} from '../engine/activities';
import type { ActivityKind, LessonActivity } from '../types/domain';

/** Barra proporzionale con i blocchi colorati delle attività. */
export const ActivityStrip: React.FC<{
  activities: LessonActivity[];
  totalMinutes: number;
  className?: string;
}> = ({ activities, totalMinutes, className = '' }) => {
  const used = totalActivityMinutes(activities);
  const scale = Math.max(totalMinutes, used, 1);
  return (
    <div
      className={`flex h-2 w-full overflow-hidden rounded-full bg-slate-100 ${className}`}
      role="img"
      aria-label={activities
        .map((a) => `${ACTIVITY_META[a.kind].label} ${a.minutes} minuti`)
        .join(', ')}
    >
      {activities.map((a) => (
        <div
          key={a.id}
          className={`${ACTIVITY_META[a.kind].bar} h-full border-r border-white last:border-r-0`}
          style={{ width: `${(a.minutes / scale) * 100}%` }}
          title={`${ACTIVITY_META[a.kind].label} · ${formatMinutes(a.minutes)}`}
        />
      ))}
    </div>
  );
};

/** Elenco delle attività con durata e descrizione. */
export const ActivityDetails: React.FC<{
  activities: LessonActivity[];
  totalMinutes: number;
  compact?: boolean;
}> = ({ activities, totalMinutes, compact = false }) => {
  const used = totalActivityMinutes(activities);
  return (
    <div className="space-y-2">
      <ActivityStrip activities={activities} totalMinutes={totalMinutes} />
      <ul className={compact ? 'space-y-1' : 'space-y-1.5'}>
        {activities.map((a) => {
          const meta = ACTIVITY_META[a.kind];
          return (
            <li key={a.id} className="flex items-start gap-2 text-xs">
              <span
                className={`mt-[3px] inline-block h-2 w-2 shrink-0 rounded-full ${meta.bar}`}
                aria-hidden="true"
              />
              <span className="shrink-0 font-semibold text-slate-800">
                {meta.label}
              </span>
              <span className="shrink-0 font-mono-tabular text-slate-500">
                {formatMinutes(a.minutes)}
              </span>
              {a.description && (
                <span className={`min-w-0 text-slate-600 ${compact ? 'truncate' : ''}`}>
                  {a.description}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {used > totalMinutes && (
        <p className="text-[11px] font-medium text-red-700">
          Attività oltre la durata della lezione: {formatMinutes(used)} su{' '}
          {formatMinutes(totalMinutes)}.
        </p>
      )}
    </div>
  );
};

/** Editor delle attività di una lezione. Le attività collegate a prove sono in sola lettura. */
export const ActivityEditor: React.FC<{
  activities: LessonActivity[];
  totalMinutes: number;
  onChange: (next: LessonActivity[]) => void;
}> = ({ activities, totalMinutes, onChange }) => {
  const used = totalActivityMinutes(activities);
  const remaining = totalMinutes - used;

  const update = (id: string, patch: Partial<LessonActivity>) =>
    onChange(activities.map((a) => (a.id === id ? { ...a, ...patch } : a)));

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= activities.length) return;
    const next = [...activities];
    [next[idx], next[target]] = [next[target], next[idx]];
    onChange(next);
  };

  const add = () =>
    onChange([
      ...activities,
      {
        id: newActivityId(),
        kind: 'esercitazione',
        minutes: Math.max(5, remaining > 0 ? remaining : 10),
        description: '',
      },
    ]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-medium text-slate-600">
          Attività della lezione
        </div>
        <div
          className={`text-[11px] font-mono-tabular font-medium ${
            remaining < 0
              ? 'text-red-700'
              : remaining > 0
                ? 'text-amber-700'
                : 'text-emerald-700'
          }`}
        >
          {formatMinutes(used)} / {formatMinutes(totalMinutes)}
          {remaining > 0 && ` · ${formatMinutes(remaining)} liberi`}
          {remaining < 0 && ` · ${formatMinutes(-remaining)} di troppo`}
        </div>
      </div>
      <ActivityStrip activities={activities} totalMinutes={totalMinutes} />

      <div className="space-y-1.5">
        {activities.map((a, idx) => {
          const linked = Boolean(a.linkedAssessmentId);
          return (
            <div
              key={a.id}
              className={`grid grid-cols-[auto_1fr] gap-2 rounded border p-2 sm:grid-cols-[auto_11rem_5.5rem_1fr_auto] sm:items-center ${
                linked ? 'border-slate-200 bg-slate-100/70' : 'border-slate-200 bg-white'
              }`}
            >
              <span
                className={`inline-block h-6 w-1.5 rounded-full ${ACTIVITY_META[a.kind].bar}`}
                aria-hidden="true"
              />
              {linked ? (
                <div className="flex items-center gap-1 text-xs font-semibold text-slate-800">
                  <Link2 className="h-3.5 w-3.5 text-slate-500" />
                  {ACTIVITY_META[a.kind].label}
                </div>
              ) : (
                <select
                  aria-label="Tipo di attività"
                  value={a.kind}
                  onChange={(e) => update(a.id, { kind: e.target.value as ActivityKind })}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                >
                  {EDITABLE_ACTIVITY_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {ACTIVITY_META[k].label}
                    </option>
                  ))}
                </select>
              )}
              <div className="col-start-2 flex items-center gap-1 sm:col-start-auto">
                <input
                  type="number"
                  aria-label="Minuti"
                  min={5}
                  step={5}
                  disabled={linked}
                  value={a.minutes}
                  onChange={(e) =>
                    update(a.id, { minutes: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono-tabular disabled:bg-transparent disabled:border-transparent"
                />
                <span className="text-[11px] text-slate-500">min</span>
              </div>
              {linked ? (
                <div className="col-start-2 text-[11px] text-slate-600 sm:col-start-auto">
                  {a.description}
                  <span className="block text-slate-400">
                    Si modifica dalla sezione Verifiche.
                  </span>
                </div>
              ) : (
                <input
                  type="text"
                  aria-label="Descrizione attività"
                  placeholder="Cosa fare (es. esercizi pag. 120 n. 3-8)"
                  value={a.description}
                  onChange={(e) => update(a.id, { description: e.target.value })}
                  className="col-start-2 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs sm:col-start-auto"
                />
              )}
              <div className="col-start-2 flex items-center gap-1 sm:col-start-auto">
                <button
                  type="button"
                  aria-label="Sposta su"
                  onClick={() => move(idx, -1)}
                  disabled={idx === 0}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Sposta giù"
                  onClick={() => move(idx, 1)}
                  disabled={idx === activities.length - 1}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                {!linked && (
                  <button
                    type="button"
                    aria-label="Rimuovi attività"
                    onClick={() => onChange(activities.filter((x) => x.id !== a.id))}
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={add}
        className="inline-flex items-center gap-1 rounded border border-dashed border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-400 hover:text-blue-800"
      >
        <Plus className="h-3.5 w-3.5" />
        Aggiungi attività
      </button>
    </div>
  );
};
