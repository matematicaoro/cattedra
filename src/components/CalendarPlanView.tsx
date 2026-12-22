import React, { useMemo, useState } from 'react';
import {
  CalendarPlus,
  CheckCheck,
  CheckCircle2,
  Info,
  Pencil,
  RefreshCw,
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import { formatItalianDate, getTodayIso } from '../engine/rescheduler';
import { periodLabel } from '../engine/periods';
import { unitNumber } from '../engine/unitFamily';
import { SkippedLessonControls } from './SkippedLessonControls';
import {
  ACTIVITY_META,
  deriveLegacyFields,
  getLessonActivities,
  lessonMinutes,
} from '../engine/activities';
import { ActivityDetails, ActivityEditor } from './LessonActivities';
import type {
  Assessment,
  LessonActivity,
  ClassRoom,
  DidacticUnit,
  LessonSlot,
  LessonStatus,
  RescheduleSummary,
  TermType,
} from '../types/domain';

interface CalendarPlanViewProps {
  classes: ClassRoom[];
  selectedClassId: string;
  onSelectClassId: (id: string) => void;
  units: DidacticUnit[];
  lessons: LessonSlot[];
  assessments: Assessment[];
  lastSummary?: RescheduleSummary;
  onReplanClass: (cls: ClassRoom) => Promise<RescheduleSummary>;
  onResetPlanFromStart: (classId: string) => Promise<RescheduleSummary | null>;
  onCompleteUnit: (unitId: string) => Promise<RescheduleSummary | null>;
  onUpdateLessonPlan: (
    lessonId: string,
    patch: {
      unitId?: string | null;
      lessonTopic: string;
      explanationPlan: string;
      exercisesPlan: string;
      activities?: LessonActivity[];
    },
  ) => Promise<void>;
  onSetTopicDropped?: (lessonId: string, dropped: boolean) => Promise<unknown>;
  onLogLesson: (
    lessonId: string,
    status: LessonStatus,
    completionRatio: number,
    notes?: string,
  ) => Promise<RescheduleSummary | null>;
  onQuickAddOuting: (input: {
    classId: string;
    startDate: string;
    endDate: string;
    reason: string;
  }) => Promise<void>;
}


export const CalendarPlanView: React.FC<CalendarPlanViewProps> = ({
  classes,
  selectedClassId,
  onSelectClassId,
  units,
  lessons,
  assessments,
  lastSummary,
  onReplanClass,
  onResetPlanFromStart,
  onCompleteUnit,
  onUpdateLessonPlan,
  onLogLesson,
  onSetTopicDropped,
  onQuickAddOuting,
}) => {
  const [termFilter, setTermFilter] = useState<'all' | TermType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'future'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [replanning, setReplanning] = useState(false);
  const [replanFeedback, setReplanFeedback] = useState<string | null>(null);
  const [showOutingForm, setShowOutingForm] = useState(false);
  const [outingDate, setOutingDate] = useState(getTodayIso());
  const [outingReason, setOutingReason] = useState('Uscita didattica / assemblea');
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [editUnitId, setEditUnitId] = useState<string>('');
  const [editTopic, setEditTopic] = useState('');
  const [editActivities, setEditActivities] = useState<LessonActivity[]>([]);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) ?? classes[0],
    [classes, selectedClassId],
  );

  const classUnits = useMemo(() => {
    if (!activeClass) return [];
    return units
      .filter((u) => u.classId === activeClass.id && !u.deleted)
      .sort((a, b) => (b.priorityScore ?? 0) - (a.priorityScore ?? 0));
  }, [activeClass, units]);

  const curricularUnits = useMemo(
    () => [...classUnits].sort((a, b) => a.order - b.order),
    [classUnits],
  );

  const unitMap = useMemo(
    () => new Map(classUnits.map((u) => [u.id, u])),
    [classUnits],
  );

  const classLessons = useMemo(() => {
    if (!activeClass) return [];
    const today = getTodayIso();
    return lessons
      .filter((l) => {
        if (l.classId !== activeClass.id || l.deleted) return false;
        if (termFilter !== 'all' && l.term !== termFilter) return false;
        if (statusFilter === 'future' && l.date < today) {
          return false;
        }
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          return (
            l.lessonTopic.toLowerCase().includes(q) ||
            l.unitTitle.toLowerCase().includes(q) ||
            l.explanationPlan.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) =>
        a.date === b.date
          ? a.startTime.localeCompare(b.startTime)
          : a.date.localeCompare(b.date),
      );
  }, [activeClass, lessons, searchQuery, statusFilter, termFilter]);


  if (!activeClass) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Crea una classe nella sezione &ldquo;Classi &amp; PDF&rdquo; per
        generare il calendario lezione per lezione.
      </div>
    );
  }

  const handleManualReplan = async () => {
    setReplanning(true);
    setReplanFeedback(null);
    try {
      const summary = await onReplanClass(activeClass);
      const timeLabel = new Date(summary.recalculatedAt).toLocaleTimeString('it-IT', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setReplanFeedback(
        `Piano ricalcolato alle ${timeLabel} a partire dal ${formatItalianDate(summary.anchorDate)}: ${summary.availableFutureHours}h disponibili, ${summary.shiftedAssessments.length} verifiche aggiornate${summary.hoursDeficit > 0 ? `, deficit residuo di ${summary.hoursDeficit}h` : ''}.`,
      );
    } finally {
      setReplanning(false);
    }
  };

  const handleResetFromDayOne = async () => {
    setReplanning(true);
    setReplanFeedback(null);
    try {
      const summary = await onResetPlanFromStart(activeClass.id);
      if (summary) {
        setReplanFeedback(
          `Pianificazione rigenerata da zero dal ${formatItalianDate(summary.anchorDate)}: ${summary.availableFutureHours}h distribuite e verifiche riallineate alle unità didattiche.`,
        );
      }
    } finally {
      setReplanning(false);
    }
  };

  const handleStartEditLesson = (lesson: LessonSlot) => {
    setEditingLessonId(lesson.id);
    setEditUnitId(lesson.unitId ?? '');
    setEditTopic(lesson.lessonTopic);
    setEditActivities(getLessonActivities(lesson).map((a) => ({ ...a })));
  };

  const handleSaveLessonEdit = async (lesson: LessonSlot) => {
    const legacy = deriveLegacyFields(editActivities, lesson.lessonType);
    await onUpdateLessonPlan(lesson.id, {
      unitId: editUnitId || null,
      lessonTopic: editTopic,
      explanationPlan: legacy.explanationPlan,
      exercisesPlan: legacy.exercisesPlan,
      activities: editActivities,
    });
    setEditingLessonId(null);
    setReplanFeedback(
      'Lezione salvata e bloccata: le ore assegnate a questo argomento vengono mantenute anche nei ricalcoli successivi.',
    );
  };

  const handleCompleteUnit = async (unitId: string) => {
    const targetUnit = unitMap.get(unitId);
    setReplanning(true);
    setReplanFeedback(null);
    try {
      const summary = await onCompleteUnit(unitId);
      if (summary) {
        setReplanFeedback(
          `Unità "${targetUnit?.title ?? 'selezionata'}" conclusa: le lezioni future sono state spostate subito sull'argomento successivo (${summary.availableFutureHours}h disponibili).`,
        );
      }
    } finally {
      setReplanning(false);
    }
  };

  const handleOutingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outingDate || !outingReason.trim()) return;
    await onQuickAddOuting({
      classId: activeClass.id,
      startDate: outingDate,
      endDate: outingDate,
      reason: outingReason.trim(),
    });
    setShowOutingForm(false);
  };

  return (
    <div className="space-y-6">
      {/* Header + Class Selector */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Calendario e piano lezione per lezione
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {activeClass.name} · {activeClass.subject} ·{' '}
            <span className="font-mono-tabular">
              {activeClass.weeklyHours}h/settimana
            </span>
            {activeClass.parallelTracks?.enabled && (
              <>
                {' '}
                ·{' '}
                <span className="text-blue-800 font-medium">
                  In contemporanea dal{' '}
                  {formatItalianDate(activeClass.parallelTracks.startDate)}:{' '}
                  {activeClass.parallelTracks.primaryLabel} /{' '}
                  {activeClass.parallelTracks.secondaryLabel}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            aria-label="Seleziona classe"
            value={activeClass.id}
            onChange={(e) => onSelectClassId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} — {c.subject}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowOutingForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <CalendarPlus className="w-3.5 h-3.5 text-slate-600" />
            Togli ora / Uscita
          </button>

          <button
            type="button"
            disabled={replanning}
            onClick={handleResetFromDayOne}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap disabled:opacity-60"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-600" />
            Rigenera dal 1° giorno
          </button>

          <button
            type="button"
            disabled={replanning}
            onClick={handleManualReplan}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${replanning ? 'animate-spin' : ''}`}
            />
            {replanning ? 'Ricalcolo...' : 'Ricalcola piano'}
          </button>
        </div>
      </div>

      {replanFeedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            <span>{replanFeedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setReplanFeedback(null)}
            className="text-emerald-700 hover:text-emerald-950 p-0.5"
            aria-label="Chiudi avviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Inline Outing / Holiday Form */}
      {showOutingForm && (
        <form
          onSubmit={handleOutingSubmit}
          className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 gap-3 sm:grid-cols-4 sm:items-end"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Data sospensione
            </label>
            <input
              type="date"
              required
              value={outingDate}
              onChange={(e) => setOutingDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Motivo (uscita didattica, assemblea, vacanza)
            </label>
            <input
              type="text"
              required
              value={outingReason}
              onChange={(e) => setOutingReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
            >
              Escludi e riprogramma
            </button>
          </div>
        </form>
      )}


      {/* Action Guide Strip */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600 flex items-start gap-3">
        <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 leading-relaxed">
          <div>
            <span className="font-semibold text-slate-900">
              Salta:
            </span>{' '}
            l&apos;argomento passa alla lezione successiva e il resto slitta di
            una lezione; le verifiche restano ferme. Se non serve recuperarlo,
            premi &quot;Elimina argomento&quot; sulla lezione saltata.
          </div>
          <div>
            <span className="font-semibold text-slate-900">Modifica:</span>{' '}
            cambia testo o unità didattica della lezione; le lezioni modificate
            restano bloccate nei ricalcoli futuri.
          </div>
          <div>
            <span className="font-semibold text-slate-900">Concludi unità:</span>{' '}
            chiude subito l&apos;argomento attuale (anche dopo una verifica) e
            fa proseguire il calendario dal modulo successivo.
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                ['all', 'Tutto l’anno'],
                ['trimestre', periodLabel(activeClass, 'trimestre')],
                ['pentamestre', periodLabel(activeClass, 'pentamestre')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setTermFilter(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  termFilter === val
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                ['all', 'Dal 1° giorno'],
                ['future', 'Da oggi in poi'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === val
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cerca argomento, unità o esercizio..."
          className="w-full sm:w-64 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
        />
      </div>

      {/* Lesson-by-lesson Timeline */}
      <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {classLessons.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Nessuna lezione corrispondente ai filtri selezionati.
          </div>
        ) : (
          classLessons.map((lesson, idx) => {
            const lessonUnit = lesson.unitId
              ? unitMap.get(lesson.unitId)
              : undefined;
            const canConcludeUnit =
              Boolean(lessonUnit) &&
              lessonUnit!.status !== 'completata' &&
              !lessonUnit!.manuallyCompleted;

            return (
              <div key={lesson.id} className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono-tabular font-semibold text-slate-800">
                        #{String(idx + 1).padStart(2, '0')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {formatItalianDate(lesson.date)} · {lesson.startTime} (
                        {lesson.durationHours}h)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{periodLabel(activeClass, lesson.term)}</span>
                      {lesson.trackLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-blue-800">
                            {lesson.trackLabel}
                          </span>
                        </>
                      )}
                      {lesson.manuallyEdited && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-slate-700">
                            Modificata manualmente
                          </span>
                        </>
                      )}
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
                    <h3 className="text-sm font-semibold text-slate-900">
                      {lesson.lessonTopic}
                    </h3>
                    <p className="text-xs text-slate-500">{lesson.unitTitle}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {lesson.status === 'svolta' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Svolta
                      </span>
                    ) : lesson.status === 'da_riprogrammare' ? (
                      <SkippedLessonControls
                        lesson={lesson}
                        onSetTopicDropped={onSetTopicDropped}
                      />
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleStartEditLesson(lesson)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Modifica
                        </button>
                        {canConcludeUnit && lesson.unitId && (
                          <button
                            type="button"
                            disabled={replanning}
                            onClick={() => handleCompleteUnit(lesson.unitId!)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-800 whitespace-nowrap disabled:opacity-60"
                          >
                            <CheckCheck className="w-3.5 h-3.5" />
                            Concludi unità
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onLogLesson(lesson.id, 'svolta', 1)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800 whitespace-nowrap"
                        >
                          Segna svolta
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onLogLesson(
                              lesson.id,
                              'da_riprogrammare',
                              0,
                              'Posticipata dal calendario',
                            )
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-red-50 hover:border-red-300 hover:text-red-800 whitespace-nowrap"
                        >
                          Salta
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {editingLessonId === lesson.id ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Unità didattica associata
                        </label>
                        <select
                          value={editUnitId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            setEditUnitId(nextId);
                            const nextUnit = curricularUnits.find(
                              (u) => u.id === nextId,
                            );
                            if (
                              nextUnit &&
                              nextId !== (lesson.unitId ?? '') &&
                              editTopic.trim() === lesson.lessonTopic.trim()
                            ) {
                              setEditTopic(
                                `Proseguimento: ${nextUnit.title}`,
                              );
                            }
                          }}
                          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                        >
                          <option value="">Nessuna unità specifica</option>
                          {curricularUnits.map((u) => (
                            <option key={u.id} value={u.id}>
                              {unitNumber(u, classUnits)}. {u.title} ({u.term})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Argomento della lezione
                        </label>
                        <input
                          type="text"
                          value={editTopic}
                          onChange={(e) => setEditTopic(e.target.value)}
                          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                        />
                      </div>
                    </div>
                    <ActivityEditor
                      activities={editActivities}
                      totalMinutes={lessonMinutes(lesson)}
                      onChange={setEditActivities}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        Le lezioni modificate vengono preservate automaticamente al
                        prossimo ricalcolo.
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingLessonId(null)}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                        >
                          <X className="w-3.5 h-3.5" />
                          Annulla
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveLessonEdit(lesson)}
                          className="inline-flex items-center gap-1 rounded bg-blue-700 px-3 py-1 text-xs font-medium text-white hover:bg-blue-800"
                        >
                          <Save className="w-3.5 h-3.5" />
                          Salva lezione
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                <div className="pt-2 border-t border-slate-100">
                  <ActivityDetails
                    activities={getLessonActivities(lesson)}
                    totalMinutes={lessonMinutes(lesson)}
                  />
                </div>
              )}
            </div>
            );
          })
        )}
      </div>
    </div>
  );
};
