import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  RotateCcw,
} from 'lucide-react';
import {
  diffDays,
  formatItalianDate,
  getTodayIso,
} from '../engine/rescheduler';
import {
  ACTIVITY_META,
  getLessonActivities,
  lessonMinutes,
} from '../engine/activities';
import { ActivityDetails } from './LessonActivities';
import { SkippedLessonControls } from './SkippedLessonControls';
import {
  COMMITMENT_META,
  expandCommitments,
  getCorrectionTasks,
} from '../engine/agenda';
import type {
  Assessment,
  ClassRoom,
  Commitment,
  DidacticUnit,
  LessonSlot,
  LessonStatus,
  RescheduleSummary,
} from '../types/domain';

interface DailyLogViewProps {
  classes: ClassRoom[];
  units: DidacticUnit[];
  lessons: LessonSlot[];
  assessments: Assessment[];
  commitments: Commitment[];
  onSetCorrected: (assessmentId: string, corrected: boolean) => Promise<void>;
  onOpenAgenda: () => void;
  onSetTopicDropped?: (lessonId: string, dropped: boolean) => Promise<unknown>;
  onLogLesson: (
    lessonId: string,
    status: LessonStatus,
    completionRatio: number,
    notes?: string,
  ) => Promise<RescheduleSummary | null>;
  onSelectClassAndCalendar: (classId: string) => void;
}

export const DailyLogView: React.FC<DailyLogViewProps> = ({
  classes,
  units,
  lessons,
  assessments,
  commitments,
  onSetCorrected,
  onOpenAgenda,
  onLogLesson,
  onSetTopicDropped,
  onSelectClassAndCalendar,
}) => {
  const todayIso = getTodayIso();
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [partialEditingId, setPartialEditingId] = useState<string | null>(null);
  const [partialRatio, setPartialRatio] = useState<number>(0.5);
  const [notesDraft, setNotesDraft] = useState<string>('');
  const [busyLessonId, setBusyLessonId] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<RescheduleSummary | null>(
    null,
  );

  const classMap = useMemo(
    () => new Map(classes.map((c) => [c.id, c])),
    [classes],
  );

  // Lessons on selectedDate, plus any recent unlogged past lessons up to selectedDate
  const dailyLessons = useMemo(() => {
    return lessons
      .filter((l) => !l.deleted && l.date === selectedDate)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [lessons, selectedDate]);

  const upcomingLessons = useMemo(() => {
    return lessons
      .filter(
        (l) =>
          !l.deleted &&
          l.date > selectedDate &&
          l.status === 'programmata',
      )
      .sort((a, b) =>
        a.date === b.date
          ? a.startTime.localeCompare(b.startTime)
          : a.date.localeCompare(b.date),
      )
      .slice(0, 6);
  }, [lessons, selectedDate]);

  const pendingPastLessons = useMemo(() => {
    return lessons
      .filter(
        (l) =>
          !l.deleted &&
          l.date < todayIso &&
          l.status === 'programmata',
      )
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5);
  }, [lessons, todayIso]);

  const classMetrics = useMemo(() => {
    return classes.map((cls) => {
      const clsUnits = units.filter((u) => u.classId === cls.id && !u.deleted);
      const totalPlanned = clsUnits.reduce((s, u) => s + u.plannedHours, 0);
      const totalCompleted = clsUnits.reduce(
        (s, u) => s + Math.min(u.plannedHours, u.completedHours),
        0,
      );
      const delayedUnitsCount = clsUnits.filter(
        (u) => u.status === 'in_ritardo',
      ).length;
      const nextTest = assessments
        .filter(
          (a) =>
            a.classId === cls.id &&
            !a.deleted &&
            a.status !== 'svolta' &&
            a.scheduledDate >= todayIso,
        )
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0];
      const pct =
        totalPlanned > 0 ? Math.round((totalCompleted / totalPlanned) * 100) : 0;

      return {
        cls,
        totalPlanned,
        totalCompleted: Number(totalCompleted.toFixed(1)),
        pct,
        delayedUnitsCount,
        nextTest,
        daysToNextTest: nextTest
          ? diffDays(nextTest.scheduledDate, todayIso)
          : null,
      };
    });
  }, [assessments, classes, todayIso, units]);

  const handleQuickAction = async (
    lesson: LessonSlot,
    status: LessonStatus,
    ratio: number,
    notes?: string,
  ) => {
    setBusyLessonId(lesson.id);
    try {
      const summary = await onLogLesson(lesson.id, status, ratio, notes);
      if (summary) {
        setLastFeedback(summary);
      }
      setPartialEditingId(null);
      setNotesDraft('');
    } finally {
      setBusyLessonId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Top Action & Date Filter Row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Registro rapido giornaliero
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Conferma lo svolgimento delle lezioni di oggi o segnala ritardi per
            riprogrammare automaticamente calendario e verifiche.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <label
            htmlFor="daily-date-input"
            className="text-xs font-medium text-slate-600 whitespace-nowrap"
          >
            Data registro
          </label>
          <input
            id="daily-date-input"
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono-tabular text-slate-900 focus:border-blue-600 focus:outline-none"
          />
          {selectedDate !== todayIso && (
            <button
              type="button"
              onClick={() => setSelectedDate(todayIso)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Torna a oggi
            </button>
          )}
        </div>
      </div>

      {/* Live Reschedule Feedback Banner (only shown after a reschedule event) */}
      {lastFeedback && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-blue-950">
                <CalendarClock className="w-4 h-4 text-blue-700 shrink-0" />
                <span>
                  Calendario ricalcolato automaticamente —{' '}
                  {classMap.get(lastFeedback.classId)?.name}
                </span>
              </div>
              <p className="text-xs text-blue-900 leading-relaxed">
                Ore disponibili residue:{' '}
                <strong className="font-mono-tabular">
                  {lastFeedback.availableFutureHours}h
                </strong>{' '}
                · Fabbisogno unità:{' '}
                <strong className="font-mono-tabular">
                  {lastFeedback.requiredUnitHours}h
                </strong>
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onSelectClassAndCalendar(lastFeedback.classId)}
                className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
              >
                Vedi piano aggiornato
              </button>
              <button
                type="button"
                onClick={() => setLastFeedback(null)}
                className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-medium text-blue-900 hover:bg-blue-50"
              >
                Chiudi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pending past lessons needing confirmation */}
      {pendingPastLessons.length > 0 && (
        <section className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Lezioni precedenti in attesa di conferma (
              <span className="font-mono-tabular">
                {pendingPastLessons.length}
              </span>
              )
            </span>
          </div>
          <div className="mt-3 divide-y divide-amber-200/70">
            {pendingPastLessons.map((les) => {
              const cls = classMap.get(les.classId);
              return (
                <div
                  key={les.id}
                  className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="text-xs text-amber-900">
                      <span className="font-mono-tabular font-medium">
                        {formatItalianDate(les.date)}
                      </span>{' '}
                      · <span>{cls?.name}</span> ·{' '}
                      <span className="font-mono-tabular">
                        {les.durationHours}h
                      </span>
                    </div>
                    <div className="truncate text-sm font-medium text-slate-900">
                      {les.lessonTopic}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyLessonId === les.id}
                      onClick={() => handleQuickAction(les, 'svolta', 1)}
                      className="rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-50 whitespace-nowrap"
                    >
                      Svolta
                    </button>
                    <button
                      type="button"
                      disabled={busyLessonId === les.id}
                      onClick={() =>
                        handleQuickAction(les, 'da_riprogrammare', 0)
                      }
                      className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
                    >
                      Riprogramma
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <DayExtras
        selectedDate={selectedDate}
        todayIso={todayIso}
        classes={classes}
        assessments={assessments}
        commitments={commitments}
        onSetCorrected={onSetCorrected}
        onOpenAgenda={onOpenAgenda}
      />

      {/* Selected Day Lessons */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Lezioni del{' '}
            <span className="font-mono-tabular">
              {formatItalianDate(selectedDate)}
            </span>
          </h2>
          <span className="text-xs text-slate-500 font-mono-tabular">
            {dailyLessons.length}{' '}
            {dailyLessons.length === 1 ? 'lezione' : 'lezioni'}
          </span>
        </div>

        {dailyLessons.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <BookOpen className="mx-auto h-7 w-7 text-slate-400" />
            <h3 className="mt-3 text-sm font-semibold text-slate-900">
              Nessuna lezione in programma per questa data
            </h3>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
              Potrebbe trattarsi di un giorno senza ore in orario o di una
              sospensione/vacanza. Qui sotto trovi le prossime lezioni previste.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {dailyLessons.map((lesson) => {
              const cls = classMap.get(lesson.classId);
              const isEditingPartial = partialEditingId === lesson.id;
              const isBusy = busyLessonId === lesson.id;

              return (
                <div key={lesson.id} className="p-5 space-y-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-slate-900">
                          {cls?.name ?? 'Classe'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{cls?.subject}</span>
                        {lesson.trackLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-blue-800">
                              {lesson.trackLabel}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">
                          {lesson.startTime} ({lesson.durationHours}h)
                        </span>
                        {getLessonActivities(lesson)
                          .filter(
                            (a) =>
                              ACTIVITY_META[a.kind].isAssessment ||
                              a.kind === 'correzione_consegna',
                          )
                          .map((a) => (
                            <span
                              key={a.id}
                              className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${ACTIVITY_META[a.kind].chip}`}
                            >
                              {ACTIVITY_META[a.kind].label}
                            </span>
                          ))}
                      </div>

                      <h3 className="text-base font-semibold text-slate-900">
                        {lesson.lessonTopic}
                      </h3>
                      <p className="text-xs text-slate-500">
                        Unità: {lesson.unitTitle}
                      </p>
                    </div>

                    {/* Status indicator or quick 1-click log controls */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {lesson.status === 'svolta' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                          <CheckCircle2 className="w-4 h-4" />
                          Svolta 100%
                        </span>
                      ) : lesson.status === 'parziale' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                          <Clock className="w-4 h-4" />
                          Svolta al{' '}
                          <span className="font-mono-tabular">
                            {Math.round((lesson.completionRatio ?? 0.5) * 100)}%
                          </span>
                        </span>
                      ) : lesson.status === 'da_riprogrammare' ? (
                        <SkippedLessonControls
                          lesson={lesson}
                          onSetTopicDropped={onSetTopicDropped}
                        />
                      ) : null}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleQuickAction(lesson, 'svolta', 1)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          lesson.status === 'svolta'
                            ? 'bg-emerald-700 text-white'
                            : 'border border-slate-200 bg-white text-slate-800 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Svolta tutta
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setPartialEditingId(
                            isEditingPartial ? null : lesson.id,
                          );
                          setPartialRatio(0.5);
                          setNotesDraft(lesson.teacherNotes ?? '');
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          isEditingPartial || lesson.status === 'parziale'
                            ? 'bg-amber-600 text-white'
                            : 'border border-slate-200 bg-white text-slate-800 hover:bg-amber-50 hover:border-amber-300 hover:text-amber-900'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        Rimasta indietro
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleQuickAction(
                            lesson,
                            'da_riprogrammare',
                            0,
                            'Lezione non svolta',
                          )
                        }
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          lesson.status === 'da_riprogrammare'
                            ? 'bg-red-700 text-white'
                            : 'border border-slate-200 bg-white text-slate-800 hover:bg-red-50 hover:border-red-300 hover:text-red-800'
                        }`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Non svolta
                      </button>
                    </div>
                  </div>

                  {/* Suddivisione della lezione in attività */}
                  <div className="pt-2 border-t border-slate-100">
                    <ActivityDetails
                      activities={getLessonActivities(lesson)}
                      totalMinutes={lessonMinutes(lesson)}
                    />
                  </div>

                  {lesson.teacherNotes && !isEditingPartial && (
                    <p className="text-xs text-slate-500">
                      Nota docente: {lesson.teacherNotes}
                    </p>
                  )}

                  {/* Inline Partial Completion Drawer */}
                  {isEditingPartial && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4 space-y-3">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <label className="text-xs font-semibold text-amber-950">
                          Quota effettivamente svolta:{' '}
                          <span className="font-mono-tabular">
                            {Math.round(partialRatio * 100)}%
                          </span>
                        </label>
                        <div className="flex items-center gap-2">
                          {[0.25, 0.5, 0.75].map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => setPartialRatio(r)}
                              className={`rounded-md px-2.5 py-1 text-xs font-mono-tabular font-medium transition-colors ${
                                partialRatio === r
                                  ? 'bg-amber-700 text-white'
                                  : 'border border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                              }`}
                            >
                              {Math.round(r * 100)}%
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="text"
                        value={notesDraft}
                        onChange={(e) => setNotesDraft(e.target.value)}
                        placeholder="Es. Completata spiegazione teorica, esercizi da recuperare alla prossima lezione"
                        className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPartialEditingId(null)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Annulla
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleQuickAction(
                              lesson,
                              'parziale',
                              partialRatio,
                              notesDraft,
                            )
                          }
                          className="rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-amber-800"
                        >
                          Salva e ricalcola calendario
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Class Progress Table + Upcoming Lessons */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="lg:col-span-7 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">
            Avanzamento classi
          </h2>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Classe</th>
                  <th className="px-4 py-3 font-semibold text-right">Ore</th>
                  <th className="px-4 py-3 font-semibold">Stato programma</th>
                  <th className="px-4 py-3 font-semibold">Prossima verifica</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {classMetrics.map((m) => (
                  <tr
                    key={m.cls.id}
                    onClick={() => onSelectClassAndCalendar(m.cls.id)}
                    className="cursor-pointer hover:bg-slate-50 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">
                        {m.cls.name}
                      </div>
                      <div className="text-slate-500">{m.cls.subject}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono-tabular text-slate-700 whitespace-nowrap">
                      {m.totalCompleted} / {m.totalPlanned}h ({m.pct}%)
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {m.delayedUnitsCount > 0 ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {m.delayedUnitsCount} unità in ritardo
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          In linea
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {m.nextTest ? (
                        <span className="font-mono-tabular">
                          {formatItalianDate(m.nextTest.scheduledDate)} (tra{' '}
                          {m.daysToNextTest} gg)
                        </span>
                      ) : (
                        <span className="text-slate-400">Nessuna pianificata</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">
            Prossime lezioni in agenda
          </h2>
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {upcomingLessons.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">
                Nessuna lezione futura programmata.
              </div>
            ) : (
              upcomingLessons.map((les) => {
                const cls = classMap.get(les.classId);
                return (
                  <div
                    key={les.id}
                    className="flex items-start justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500">
                        <span className="font-mono-tabular font-medium text-slate-800">
                          {formatItalianDate(les.date)} · {les.startTime}
                        </span>{' '}
                        · {cls?.name}
                      </div>
                      <div className="mt-0.5 truncate text-xs font-medium text-slate-900">
                        {les.lessonTopic}
                      </div>
                    </div>
                    <span className="text-xs font-mono-tabular text-slate-500 shrink-0">
                      {les.durationHours}h
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

/** Impegni del giorno e correzioni in scadenza, sopra l'elenco delle lezioni. */
const DayExtras: React.FC<{
  selectedDate: string;
  todayIso: string;
  classes: ClassRoom[];
  assessments: Assessment[];
  commitments: Commitment[];
  onSetCorrected: (assessmentId: string, corrected: boolean) => Promise<void>;
  onOpenAgenda: () => void;
}> = ({ selectedDate, todayIso, classes, assessments, commitments, onSetCorrected, onOpenAgenda }) => {
  const dayCommitments = useMemo(
    () => expandCommitments(commitments, selectedDate, selectedDate).map((o) => o.commitment),
    [commitments, selectedDate],
  );
  const urgentCorrections = useMemo(
    () => getCorrectionTasks(classes, assessments, todayIso).filter((t) => t.daysLeft <= 3),
    [classes, assessments, todayIso],
  );
  const classById = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  if (dayCommitments.length === 0 && urgentCorrections.length === 0) return null;

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {dayCommitments.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Altri impegni del giorno</h2>
            <button type="button" onClick={onOpenAgenda} className="text-xs font-medium text-blue-700 hover:underline">
              Agenda
            </button>
          </div>
          <ul className="space-y-2">
            {dayCommitments.map((c) => (
              <li key={c.id} className="flex items-start gap-2 text-xs">
                <span className={`mt-1 inline-block h-2 w-2 shrink-0 rounded-sm ${COMMITMENT_META[c.kind].bar}`} />
                <span className="font-mono-tabular text-slate-500">
                  {c.startTime}
                  {c.endTime ? `–${c.endTime}` : ''}
                </span>
                <span className="min-w-0">
                  <span className="font-medium text-slate-900">{c.title}</span>
                  {c.classId && classById.get(c.classId) && (
                    <span className="text-slate-500"> · {classById.get(c.classId)!.name}</span>
                  )}
                  {c.location && <span className="text-slate-500"> · {c.location}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {urgentCorrections.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
          <h2 className="mb-2 text-sm font-semibold text-amber-950">Correzioni da consegnare</h2>
          <ul className="space-y-2">
            {urgentCorrections.map((t) => (
              <li key={t.assessment.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0">
                  <span className="font-medium text-slate-900">{t.classRoom.name}</span>
                  <span className="text-slate-700"> · {t.assessment.title}</span>
                  <span className={`block ${t.overdue ? 'font-semibold text-red-700' : 'text-amber-800'}`}>
                    {t.overdue
                      ? `In ritardo dal ${formatItalianDate(t.dueDate)}`
                      : t.daysLeft === 0
                        ? 'Consegna oggi'
                        : `Entro ${formatItalianDate(t.dueDate)}`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onSetCorrected(t.assessment.id, true)}
                  className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                >
                  Corrette
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
