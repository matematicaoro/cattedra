import React, { useMemo, useState } from 'react';
import { CalendarClock, Check, X } from 'lucide-react';
import {
  addDays,
  firstTeachingDateOnOrAfter,
  formatItalianDate,
  getTodayIso,
} from '../engine/rescheduler';
import {
  ACTIVITY_META,
  activityKindForAssessment,
  FOLLOW_UP_PURPOSES,
  PURPOSE_META,
} from '../engine/activities';
import type { FollowUpDraftInput } from '../hooks/useTeacherWorkspace';
import type {
  Assessment,
  AssessmentKind,
  AssessmentPurpose,
  ClassRoom,
  HolidayExclusion,
} from '../types/domain';

type FollowUpPurpose = Exclude<AssessmentPurpose, 'ordinaria'>;

interface RowState {
  enabled: boolean;
  title: string;
  kind: AssessmentKind;
  date: string;
  wholeLesson: boolean;
  minutes: number;
  note: string;
}

interface FollowUpPanelProps {
  parent: Assessment;
  classRoom: ClassRoom;
  holidays: HolidayExclusion[];
  existingChildren: Assessment[];
  /** Tutte le prove della classe, per segnalare due scritte nello stesso giorno. */
  classAssessments: Assessment[];
  /** true se il pannello è aperto da "Segna svolta" */
  markDone: boolean;
  onCancel: () => void;
  onSubmit: (drafts: FollowUpDraftInput[], markDone: boolean) => Promise<void>;
}

export const FollowUpPanel: React.FC<FollowUpPanelProps> = ({
  parent,
  classRoom,
  holidays,
  existingChildren,
  classAssessments,
  markDone,
  onCancel,
  onSubmit,
}) => {
  const today = getTodayIso();
  const existingPurposes = useMemo(
    () => new Set(existingChildren.map((c) => c.purpose)),
    [existingChildren],
  );

  const [rows, setRows] = useState<Record<FollowUpPurpose, RowState>>(() => {
    const init = {} as Record<FollowUpPurpose, RowState>;
    // Date proposte in sequenza: prima la correzione, poi suppletiva e compensativa
    // (dopo la consegna), infine il recupero in un giorno successivo a entrambe.
    const proposedDates = {} as Record<FollowUpPurpose, string>;
    const firstLessonFrom = (p: FollowUpPurpose, after: string[]) => {
      let from = addDays(parent.scheduledDate, PURPOSE_META[p].defaultOffsetDays);
      const tomorrow = addDays(today, 1);
      if (from < tomorrow) from = tomorrow;
      for (const d of after) {
        const next = addDays(d, 1);
        if (from < next) from = next;
      }
      return firstTeachingDateOnOrAfter(classRoom, holidays, from);
    };
    proposedDates.correzione = firstLessonFrom('correzione', []);
    proposedDates.suppletiva = firstLessonFrom('suppletiva', [proposedDates.correzione]);
    proposedDates.compensativa = firstLessonFrom('compensativa', [proposedDates.correzione]);
    proposedDates.recupero = firstLessonFrom('recupero', [
      proposedDates.correzione,
      proposedDates.suppletiva,
      proposedDates.compensativa,
    ]);
    for (const p of FOLLOW_UP_PURPOSES as FollowUpPurpose[]) {
      const meta = PURPOSE_META[p];
      init[p] = {
        enabled: p === 'correzione' && markDone && !existingPurposes.has('correzione'),
        title: `${meta.short} — ${parent.title}`,
        kind: meta.defaultKind ?? parent.kind,
        date: proposedDates[p],
        wholeLesson: meta.defaultMinutes === null,
        minutes: meta.defaultMinutes ?? 30,
        note: '',
      };
    }
    return init;
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (p: FollowUpPurpose, patch: Partial<RowState>) =>
    setRows((prev) => ({ ...prev, [p]: { ...prev[p], ...patch } }));

  const selected = (FOLLOW_UP_PURPOSES as FollowUpPurpose[]).filter((p) => rows[p].enabled);

  const writtenSameDay = (() => {
    const messages: string[] = [];
    for (const p of selected) {
      const r = rows[p];
      if (p === 'correzione' || r.kind !== 'scritta' || !r.date) continue;
      const other =
        classAssessments.find(
          (a) =>
            !a.deleted &&
            a.kind === 'scritta' &&
            (a.purpose ?? 'ordinaria') !== 'correzione' &&
            a.scheduledDate === r.date,
        ) ??
        (selected
          .filter((q) => q !== p && q !== 'correzione' && rows[q].kind === 'scritta')
          .some((q) => rows[q].date === r.date)
          ? ({ title: 'un’altra prova scelta qui' } as Assessment)
          : undefined);
      if (other) {
        messages.push(
          `${PURPOSE_META[p].label} il ${formatItalianDate(r.date)}: c’è già ${other.title.startsWith('un’') ? other.title : `"${other.title}"`}.`,
        );
      }
    }
    return [...new Set(messages)];
  })();

  const wholeLessonClash = (() => {
    const seen = new Map<string, FollowUpPurpose>();
    for (const p of selected) {
      if (!rows[p].wholeLesson || !rows[p].date) continue;
      const other = seen.get(rows[p].date);
      if (other) {
        return `${PURPOSE_META[other].label} e ${PURPOSE_META[p].label} occupano entrambe l'intera lezione del ${formatItalianDate(rows[p].date)}.`;
      }
      seen.set(rows[p].date, p);
    }
    return null;
  })();

  const handleSubmit = async () => {
    setError(null);
    for (const p of selected) {
      const r = rows[p];
      if (!r.date) {
        setError(`Scegli una data per "${PURPOSE_META[p].label}".`);
        return;
      }
      if (!r.wholeLesson && (!r.minutes || r.minutes < 5)) {
        setError(`Indica la durata in minuti per "${PURPOSE_META[p].label}".`);
        return;
      }
    }
    setSaving(true);
    try {
      await onSubmit(
        selected.map((p) => ({
          purpose: p,
          title: rows[p].title,
          kind: p === 'correzione' ? parent.kind : rows[p].kind,
          scheduledDate: rows[p].date,
          durationMinutes: rows[p].wholeLesson ? undefined : rows[p].minutes,
          participantsNote: rows[p].note,
        })),
        markDone,
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 rounded-lg border border-blue-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            {markDone ? 'Verifica svolta: cosa serve dopo?' : 'Aggiungi prove collegate'}
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Le prove scelte entrano nell&apos;agenda di {classRoom.name}. Quelle brevi
            vengono inserite dentro la lezione del giorno, senza occuparla tutta. Nessun
            dato sugli studenti: puoi aggiungere solo una nota generica (es. &ldquo;4
            studenti&rdquo;).
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Chiudi"
          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-2">
        {(FOLLOW_UP_PURPOSES as FollowUpPurpose[]).map((p) => {
          const meta = PURPOSE_META[p];
          const r = rows[p];
          const actKind = activityKindForAssessment({ ...parent, purpose: p });
          return (
            <div
              key={p}
              className={`rounded-lg border p-3 ${
                r.enabled ? 'border-blue-300 bg-blue-50/40' : 'border-slate-200 bg-white'
              }`}
            >
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={r.enabled}
                  onChange={(e) => update(p, { enabled: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300 text-blue-700"
                />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-block h-2 w-2 rounded-full ${ACTIVITY_META[actKind].bar}`}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-semibold text-slate-900">{meta.label}</span>
                    {existingPurposes.has(p) && (
                      <span className="text-[11px] font-medium text-slate-500">
                        (già presente: ne aggiungi un&apos;altra)
                      </span>
                    )}
                  </span>
                  <span className="block text-[11px] text-slate-600">{meta.description}</span>
                </span>
              </label>

              {r.enabled && (
                <div className="mt-3 grid grid-cols-1 gap-2.5 pl-6 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="lg:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Titolo in agenda
                    </label>
                    <input
                      type="text"
                      value={r.title}
                      onChange={(e) => update(p, { title: e.target.value })}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Quando
                    </label>
                    <input
                      type="date"
                      value={r.date}
                      min={classRoom.calendar.schoolYearStart}
                      max={classRoom.calendar.pentamestreEnd}
                      onChange={(e) => update(p, { date: e.target.value })}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-tabular"
                    />
                    {r.date && (
                      <span className="mt-0.5 block text-[11px] text-slate-500">
                        {formatItalianDate(r.date)}
                      </span>
                    )}
                  </div>
                  {p !== 'correzione' ? (
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        Modalità
                      </label>
                      <select
                        value={r.kind}
                        onChange={(e) => update(p, { kind: e.target.value as AssessmentKind })}
                        className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="scritta">Scritta</option>
                        <option value="orale">Orale</option>
                        <option value="pratica">Pratica</option>
                      </select>
                    </div>
                  ) : (
                    <div />
                  )}
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Durata
                    </label>
                    <select
                      value={r.wholeLesson ? 'whole' : 'part'}
                      onChange={(e) => update(p, { wholeLesson: e.target.value === 'whole' })}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="whole">Intera lezione</option>
                      <option value="part">Parte della lezione</option>
                    </select>
                    {!r.wholeLesson && (
                      <div className="mt-1 flex items-center gap-1">
                        <input
                          type="number"
                          min={5}
                          step={5}
                          value={r.minutes}
                          aria-label="Minuti"
                          onChange={(e) => update(p, { minutes: Number(e.target.value) || 0 })}
                          className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono-tabular"
                        />
                        <span className="text-[11px] text-slate-500">minuti</span>
                      </div>
                    )}
                  </div>
                  <div className="sm:col-span-2 lg:col-span-5">
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Nota (facoltativa, senza nomi)
                    </label>
                    <input
                      type="text"
                      value={r.note}
                      placeholder="es. 4 studenti · portare le tracce B"
                      onChange={(e) => update(p, { note: e.target.value })}
                      className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {writtenSameDay.length > 0 && (
        <div className="text-xs font-medium text-amber-700">
          Due prove scritte nello stesso giorno per la classe:
          <ul className="ml-4 list-disc">
            {writtenSameDay.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {wholeLessonClash && (
        <p className="text-xs font-medium text-amber-700">
          Attenzione: {wholeLessonClash} Scegli giorni diversi o riduci la durata.
        </p>
      )}
      {error && <p className="text-xs font-medium text-red-700">{error}</p>}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
        >
          Annulla
        </button>
        {markDone && (
          <button
            type="button"
            disabled={saving}
            onClick={() => onSubmit([], true)}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            <Check className="h-3.5 w-3.5" />
            Segna svolta senza altre prove
          </button>
        )}
        <button
          type="button"
          disabled={saving || selected.length === 0}
          onClick={handleSubmit}
          className="inline-flex items-center gap-1 rounded bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
        >
          <CalendarClock className="h-3.5 w-3.5" />
          {markDone ? 'Segna svolta e programma' : 'Programma'}
          {selected.length > 0 && ` (${selected.length})`}
        </button>
      </div>
    </div>
  );
};
