import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarOff,
  CheckCircle2,
  ClipboardList,
  FileUp,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { formatItalianDate } from '../engine/rescheduler';
import { cleanPeriodOverrides } from '../engine/tracks';
import { STANDALONE } from '../config';
import {
  DEFAULT_TEACHING_PROFILE,
  isMainAssessment,
  resolveTeachingProfile,
} from '../engine/activities';
import { DEFAULT_CORRECTION_DAYS } from '../engine/agenda';
import { periodLabel, periodShortLabel } from '../engine/periods';
import { continuationsOf, visibleUnits } from '../engine/unitFamily';
import { SavedPlanPanel, type ImportPlanResult } from './SavedPlanPanel';
import {
  ClassPlanningSettings,
  type ClassPlanningDraft,
} from './ClassPlanningSettings';
import type { AssessmentDraftInput } from '../hooks/useTeacherWorkspace';
import type {
  Assessment,
  ClassRoom,
  DidacticUnit,
  HolidayExclusion,
  ParallelTrackDayMode,
  TermType,
  TrackPeriodOverride,
  UnitPriority,
  UnitTrack,
  WeeklyScheduleSlot,
} from '../types/domain';
import { AssessmentConfigPanel } from './AssessmentConfigPanel';

interface ClassesAndPdfViewProps {
  classes: ClassRoom[];
  units: DidacticUnit[];
  assessments: Assessment[];
  holidays: HolidayExclusion[];
  onCreateClass: (
    input: Omit<ClassRoom, 'id' | 'updatedAt' | 'version'>,
  ) => Promise<ClassRoom>;
  onUpdateClass: (updated: ClassRoom) => Promise<void>;
  onDeleteClass: (classId: string) => Promise<void>;
  onResetPlanFromStart: (classId: string) => Promise<unknown>;
  onExportPlan?: (classId: string) => string | null;
  onImportPlan?: (classId: string, text: string) => Promise<ImportPlanResult>;
  onImportPdf: (
    classId: string,
    file: File,
    mode?: 'ai' | 'local',
  ) => Promise<number>;
  onSaveBatchAssessments: (
    classId: string,
    drafts: AssessmentDraftInput[],
    deleteIds?: string[],
  ) => Promise<void>;
  onAddManualUnit: (
    classId: string,
    input: {
      title: string;
      term: TermType;
      plannedHours: number;
      priority: UnitPriority;
      track?: UnitTrack;
      explanationSummary: string;
      exercisesSummary: string;
    },
  ) => Promise<void>;
  onUpdateUnit: (updated: DidacticUnit) => Promise<void>;
  onDeleteUnit: (unitId: string) => Promise<void>;
  onAddHoliday: (input: {
    classId: string | 'ALL';
    startDate: string;
    endDate: string;
    reason: string;
  }) => Promise<void>;
  onRemoveHoliday: (holidayId: string) => Promise<void>;
}

const WEEKDAYS: Array<{ day: 1 | 2 | 3 | 4 | 5 | 6; label: string }> = [
  { day: 1, label: 'Lun' },
  { day: 2, label: 'Mar' },
  { day: 3, label: 'Mer' },
  { day: 4, label: 'Gio' },
  { day: 5, label: 'Ven' },
  { day: 6, label: 'Sab' },
];

export const ClassesAndPdfView: React.FC<ClassesAndPdfViewProps> = ({
  classes,
  units,
  assessments,
  holidays,
  onCreateClass,
  onUpdateClass,
  onDeleteClass,
  onResetPlanFromStart,
  onImportPdf,
  onExportPlan,
  onImportPlan,
  onSaveBatchAssessments,
  onAddManualUnit,
  onUpdateUnit,
  onDeleteUnit,
  onAddHoliday,
  onRemoveHoliday,
}) => {
  const [selectedClassId, setSelectedClassId] = useState<string>(
    classes[0]?.id ?? '',
  );
  const [showNewClassForm, setShowNewClassForm] = useState(false);
  const [configTestsClassId, setConfigTestsClassId] = useState<string | null>(
    null,
  );

  // New class state
  const [clsName, setClsName] = useState('');
  const [clsSubject, setClsSubject] = useState('');
  const [minTrim, setMinTrim] = useState(2);
  const [minPent, setMinPent] = useState(3);
  const [yearStart, setYearStart] = useState('2026-09-14');
  const [trimEnd, setTrimEnd] = useState('2026-12-22');
  const [pentStart, setPentStart] = useState('2027-01-07');
  const [pentEnd, setPentEnd] = useState('2027-06-08');
  const [dayHours, setDayHours] = useState<Record<number, number>>({
    1: 1,
    2: 0,
    3: 1,
    4: 0,
    5: 1,
    6: 0,
  });

  // PDF upload state
  const [pdfBusy, setPdfBusy] = useState(false);
  const [lastPdfFile, setLastPdfFile] = useState<File | null>(null);
  const [pdfStatus, setPdfStatus] = useState<{
    type: 'ok' | 'err';
    msg: string;
  } | null>(null);

  // Edit active class draft state
  const [editClassOpen, setEditClassOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftSubject, setDraftSubject] = useState('');
  const [draftMinTrim, setDraftMinTrim] = useState(2);
  const [draftMinPent, setDraftMinPent] = useState(3);
  const [draftYearStart, setDraftYearStart] = useState('2026-09-14');
  const [draftTrimEnd, setDraftTrimEnd] = useState('2026-12-22');
  const [draftPentStart, setDraftPentStart] = useState('2027-01-07');
  const [draftPentEnd, setDraftPentEnd] = useState('2027-06-08');
  const [draftDayHours, setDraftDayHours] = useState<Record<number, number>>({
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
  });
  const [draftParallelEnabled, setDraftParallelEnabled] = useState(false);
  const [draftParallelStart, setDraftParallelStart] = useState('2026-11-02');
  const [draftPrimaryLabel, setDraftPrimaryLabel] = useState('Algebra');
  const [draftSecondaryLabel, setDraftSecondaryLabel] = useState('Geometria');
  const [draftDayTracks, setDraftDayTracks] = useState<
    Record<number, ParallelTrackDayMode>
  >({
    1: 'primary',
    2: 'primary',
    3: 'secondary',
    4: 'primary',
    5: 'secondary',
    6: 'alternato',
  });
  const [draftPeriodOverrides, setDraftPeriodOverrides] = useState<
    TrackPeriodOverride[]
  >([]);
  const [classSaveBusy, setClassSaveBusy] = useState(false);
  const [classSaveMsg, setClassSaveMsg] = useState<string | null>(null);

  // Manual unit form
  const [showUnitForm, setShowUnitForm] = useState(false);
  const [unitTitle, setUnitTitle] = useState('');
  const [unitTerm, setUnitTerm] = useState<TermType>('pentamestre');
  const [unitHours, setUnitHours] = useState(10);
  const [unitPriority, setUnitPriority] = useState<UnitPriority>('essenziale');
  const [unitTrack, setUnitTrack] = useState<UnitTrack>('primary');
  const [unitExpl, setUnitExpl] = useState('');
  const [unitEx, setUnitEx] = useState('');

  // Inline unit editing state
  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [editUnitTitle, setEditUnitTitle] = useState('');
  const [editUnitTerm, setEditUnitTerm] = useState<TermType>('trimestre');
  const [editUnitHours, setEditUnitHours] = useState(10);
  const [editUnitPriority, setEditUnitPriority] =
    useState<UnitPriority>('standard');
  const [editUnitTrack, setEditUnitTrack] = useState<UnitTrack>('primary');
  const [editUnitExpl, setEditUnitExpl] = useState('');
  const [editUnitEx, setEditUnitEx] = useState('');

  // Holiday form
  const [holScope, setHolScope] = useState<string>('ALL');
  const [holStart, setHolStart] = useState('2027-02-15');
  const [holEnd, setHolEnd] = useState('2027-02-15');
  const [holReason, setHolReason] = useState('');

  const activeClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) ?? classes[0],
    [classes, selectedClassId],
  );

  const [draftPlanning, setDraftPlanning] = useState<ClassPlanningDraft>({
    periodScheme: 'trimestre_pentamestre',
    profile: DEFAULT_TEACHING_PROFILE,
    reserveEveryNWeeks: 0,
    correctionDeadlineDays: DEFAULT_CORRECTION_DAYS,
  });
  const draftPeriods = { calendar: { periodScheme: draftPlanning.periodScheme } } as Pick<
    ClassRoom,
    'calendar'
  >;

  // Sync draft editor fields whenever activeClass switches
  useEffect(() => {
    if (!activeClass) return;
    setDraftName(activeClass.name);
    setDraftSubject(activeClass.subject);
    setDraftMinTrim(activeClass.minVerificheTrimestre);
    setDraftMinPent(activeClass.minVerifichePentamestre);
    setDraftYearStart(activeClass.calendar.schoolYearStart);
    setDraftTrimEnd(activeClass.calendar.trimestreEnd);
    setDraftPentStart(activeClass.calendar.pentamestreStart);
    setDraftPentEnd(activeClass.calendar.pentamestreEnd);
    setDraftPlanning({
      periodScheme: activeClass.calendar.periodScheme ?? 'trimestre_pentamestre',
      profile: resolveTeachingProfile(activeClass.teachingProfile),
      reserveEveryNWeeks: activeClass.reserveEveryNWeeks ?? 0,
      correctionDeadlineDays: activeClass.correctionDeadlineDays ?? DEFAULT_CORRECTION_DAYS,
    });
    const hoursMap: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    for (const s of activeClass.weeklySchedule) {
      hoursMap[s.dayOfWeek] = s.hours;
    }
    setDraftDayHours(hoursMap);

    const pt = activeClass.parallelTracks;
    setDraftParallelEnabled(Boolean(pt?.enabled));
    setDraftParallelStart(
      pt?.startDate || activeClass.calendar.schoolYearStart,
    );
    setDraftPrimaryLabel(pt?.primaryLabel || 'Algebra');
    setDraftSecondaryLabel(pt?.secondaryLabel || 'Geometria');
    const activeDays = WEEKDAYS.filter((w) => (hoursMap[w.day] ?? 0) > 0);
    const defaultTracks: Record<number, ParallelTrackDayMode> = {
      1: 'primary',
      2: 'primary',
      3: 'primary',
      4: 'primary',
      5: 'primary',
      6: 'primary',
    };
    activeDays.forEach((w, idx) => {
      const saved = pt?.dayAssignments?.[w.day];
      if (saved) {
        defaultTracks[w.day] = saved;
      } else if (activeDays.length === 1) {
        defaultTracks[w.day] = 'alternato';
      } else {
        defaultTracks[w.day] =
          idx === activeDays.length - 1 ? 'secondary' : 'primary';
      }
    });
    setDraftDayTracks(defaultTracks);
    setDraftPeriodOverrides(pt?.periodOverrides ?? []);

    setClassSaveMsg(null);
    setEditingUnitId(null);
  }, [activeClass]);

  const activeUnits = useMemo(
    () =>
      activeClass
        ? visibleUnits(units)
            .filter((u) => u.classId === activeClass.id && !u.deleted)
            .sort((a, b) => a.order - b.order)
        : [],
    [activeClass, units],
  );

  const activeAssessments = useMemo(
    () =>
      activeClass
        ? assessments.filter(
            (a) => a.classId === activeClass.id && !a.deleted && isMainAssessment(a),
          )
        : [],
    [activeClass, assessments],
  );

  const missingTestsCount = useMemo(() => {
    if (!activeClass) return 0;
    const trimDone = activeAssessments.filter(
      (a) => a.term === 'trimestre',
    ).length;
    const pentDone = activeAssessments.filter(
      (a) => a.term === 'pentamestre',
    ).length;
    return (
      Math.max(0, activeClass.minVerificheTrimestre - trimDone) +
      Math.max(0, activeClass.minVerifichePentamestre - pentDone)
    );
  }, [activeAssessments, activeClass]);

  const configTestsClass = useMemo(
    () => classes.find((c) => c.id === configTestsClassId) ?? null,
    [classes, configTestsClassId],
  );

  const computedWeeklyHours = Object.values(dayHours).reduce(
    (s, h) => s + (h || 0),
    0,
  );

  const draftWeeklyHours = Object.values(draftDayHours).reduce(
    (s, h) => s + (h || 0),
    0,
  );

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clsName.trim() || !clsSubject.trim() || computedWeeklyHours <= 0) {
      return;
    }
    const weeklySchedule: WeeklyScheduleSlot[] = WEEKDAYS.filter(
      (w) => (dayHours[w.day] ?? 0) > 0,
    ).map((w) => ({
      dayOfWeek: w.day,
      hours: dayHours[w.day],
      startTime: '09:00',
    }));

    const created = await onCreateClass({
      name: clsName.trim(),
      subject: clsSubject.trim(),
      weeklyHours: computedWeeklyHours,
      weeklySchedule,
      minVerificheTrimestre: minTrim,
      minVerifichePentamestre: minPent,
      calendar: {
        schoolYearStart: yearStart,
        trimestreEnd: trimEnd,
        pentamestreStart: pentStart,
        pentamestreEnd: pentEnd,
        verificationLeadDays: 21,
      },
    });
    setSelectedClassId(created.id);
    setShowNewClassForm(false);
    setClsName('');
    setClsSubject('');
  };

  const handleSaveClassSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClass || draftWeeklyHours <= 0) return;
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(draftYearStart) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(draftTrimEnd) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(draftPentStart) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(draftPentEnd)
    ) {
      setClassSaveMsg('Inserisci date valide nel formato GG/MM/AAAA.');
      return;
    }

    setClassSaveBusy(true);
    setClassSaveMsg(null);
    try {
      const existingStartMap = new Map(
        activeClass.weeklySchedule.map((s) => [s.dayOfWeek, s.startTime]),
      );
      const weeklySchedule: WeeklyScheduleSlot[] = WEEKDAYS.filter(
        (w) => (draftDayHours[w.day] ?? 0) > 0,
      ).map((w) => ({
        dayOfWeek: w.day,
        hours: draftDayHours[w.day],
        startTime: existingStartMap.get(w.day) ?? '09:00',
      }));

      const dayAssignments: Partial<
        Record<1 | 2 | 3 | 4 | 5 | 6, ParallelTrackDayMode>
      > = {};
      for (const s of weeklySchedule) {
        dayAssignments[s.dayOfWeek] = draftDayTracks[s.dayOfWeek] ?? 'primary';
      }

      await onUpdateClass({
        ...activeClass,
        name: draftName.trim() || activeClass.name,
        subject: draftSubject.trim() || activeClass.subject,
        weeklyHours: draftWeeklyHours,
        weeklySchedule,
        minVerificheTrimestre: Math.max(1, draftMinTrim),
        minVerifichePentamestre: Math.max(1, draftMinPent),
        calendar: {
          ...activeClass.calendar,
          schoolYearStart: draftYearStart,
          trimestreEnd: draftTrimEnd,
          pentamestreStart: draftPentStart,
          pentamestreEnd: draftPentEnd,
          periodScheme: draftPlanning.periodScheme,
        },
        teachingProfile: draftPlanning.profile,
        reserveEveryNWeeks: draftPlanning.reserveEveryNWeeks,
        correctionDeadlineDays: draftPlanning.correctionDeadlineDays,
        parallelTracks: {
          enabled: draftParallelEnabled,
          startDate: draftParallelStart || draftYearStart,
          primaryLabel: draftPrimaryLabel.trim() || 'Algebra',
          secondaryLabel: draftSecondaryLabel.trim() || 'Geometria',
          dayAssignments,
          periodOverrides: cleanPeriodOverrides(draftPeriodOverrides),
        },
      });
      setClassSaveMsg(
        'Impostazioni salvate. Calendario lezioni e verifiche aggiornati.',
      );
    } finally {
      setClassSaveBusy(false);
    }
  };

  const handleResetClassFromDayOne = async () => {
    if (!activeClass) return;
    setClassSaveBusy(true);
    setClassSaveMsg(null);
    try {
      await onResetPlanFromStart(activeClass.id);
      setClassSaveMsg(
        `Pianificazione di ${activeClass.name} rigenerata da zero a partire dal ${formatItalianDate(activeClass.calendar.schoolYearStart)}.`,
      );
    } finally {
      setClassSaveBusy(false);
    }
  };

  const runPdfImport = async (file: File, mode: 'ai' | 'local') => {
    if (!activeClass) return;
    setPdfBusy(true);
    setPdfStatus(null);
    setLastPdfFile(file);
    try {
      const count = await onImportPdf(activeClass.id, file, mode);
      setLastPdfFile(null);
      setPdfStatus({
        type: 'ok',
        msg:
          mode === 'local'
            ? `Estratte ${count} unità didattiche direttamente dal testo del PDF "${file.name}" (senza AI). Ora scegli come, quando e su cosa fare le verifiche.`
            : `Estratte ${count} unità didattiche da "${file.name}". Ora scegli come, quando e su cosa fare le verifiche.`,
      });
      setConfigTestsClassId(activeClass.id);
    } catch (err) {
      setPdfStatus({
        type: 'err',
        msg:
          err instanceof Error
            ? err.message
            : 'Impossibile elaborare il PDF.',
      });
    } finally {
      setPdfBusy(false);
    }
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeClass) return;
    e.target.value = '';
    // Nella versione di prova online non c'è il server AI: lettura diretta nel browser
    await runPdfImport(file, STANDALONE ? 'local' : 'ai');
  };

  const handleManualUnitSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClass || !unitTitle.trim()) return;
    await onAddManualUnit(activeClass.id, {
      title: unitTitle.trim(),
      term: unitTerm,
      plannedHours: unitHours,
      priority: unitPriority,
      track: unitTrack,
      explanationSummary:
        unitExpl.trim() || 'Spiegazione concetti fondamentali dell’unità.',
      exercisesSummary:
        unitEx.trim() || 'Esercizi applicativi e consolidamento in classe.',
    });
    setUnitTitle('');
    setUnitExpl('');
    setUnitEx('');
    setShowUnitForm(false);
  };

  const startEditUnit = (u: DidacticUnit) => {
    setEditingUnitId(u.id);
    setEditUnitTitle(u.title);
    setEditUnitTerm(u.term);
    setEditUnitHours(u.plannedHours);
    setEditUnitPriority(u.priority);
    setEditUnitTrack(u.track === 'secondary' ? 'secondary' : 'primary');
    setEditUnitExpl(u.explanationSummary);
    setEditUnitEx(u.exercisesSummary);
  };

  const handleSaveEditedUnit = async (u: DidacticUnit) => {
    await onUpdateUnit({
      ...u,
      title: editUnitTitle.trim() || u.title,
      term: editUnitTerm,
      plannedHours: Math.max(1, editUnitHours),
      priority: editUnitPriority,
      track: editUnitTrack,
      explanationSummary: editUnitExpl.trim() || u.explanationSummary,
      exercisesSummary: editUnitEx.trim() || u.exercisesSummary,
    });
    setEditingUnitId(null);
  };

  const handleHolidaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!holStart || !holEnd || !holReason.trim()) return;
    await onAddHoliday({
      classId: holScope as string | 'ALL',
      startDate: holStart,
      endDate: holEnd >= holStart ? holEnd : holStart,
      reason: holReason.trim(),
    });
    setHolReason('');
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Classi, programmazione PDF e sospensioni
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Configura N classi, monte ore settimanale, verifiche minime per
            periodo, carica il PDF annuale ed escludi vacanze o uscite.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewClassForm((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nuova classe
        </button>
      </div>

      {/* Create New Class Form */}
      {showNewClassForm && (
        <form
          onSubmit={handleCreateClass}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-5"
        >
          <h2 className="text-base font-semibold text-slate-900">
            Configura nuova classe
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nome classe
              </label>
              <input
                type="text"
                required
                placeholder="Es. 2ª C Liceo"
                value={clsName}
                onChange={(e) => setClsName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Materia
              </label>
              <input
                type="text"
                required
                placeholder="Es. Fisica"
                value={clsSubject}
                onChange={(e) => setClsSubject(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Verifiche min. Trimestre
              </label>
              <input
                type="number"
                min={1}
                max={8}
                value={minTrim}
                onChange={(e) => setMinTrim(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Verifiche min. Pentamestre
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={minPent}
                onChange={(e) => setMinPent(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Primo giorno di scuola
              </label>
              <input
                type="date"
                value={yearStart}
                onChange={(e) => setYearStart(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Fine Trimestre
              </label>
              <input
                type="date"
                value={trimEnd}
                onChange={(e) => setTrimEnd(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Inizio Pentamestre
              </label>
              <input
                type="date"
                value={pentStart}
                onChange={(e) => setPentStart(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Fine Pentamestre
              </label>
              <input
                type="date"
                value={pentEnd}
                onChange={(e) => setPentEnd(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
              />
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-700 mb-2">
              Distribuzione ore settimanali (totale:{' '}
              <span className="font-mono-tabular font-semibold">
                {computedWeeklyHours}h/sett
              </span>
              )
            </div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {WEEKDAYS.map((w) => (
                <div
                  key={w.day}
                  className="rounded-lg border border-slate-200 p-2.5 text-center"
                >
                  <div className="text-xs font-semibold text-slate-700">
                    {w.label}
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={4}
                    value={dayHours[w.day] ?? 0}
                    onChange={(e) =>
                      setDayHours((prev) => ({
                        ...prev,
                        [w.day]: Math.max(0, Number(e.target.value)),
                      }))
                    }
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-center text-xs font-mono-tabular"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewClassForm(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Annulla
            </button>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              Salva classe
            </button>
          </div>
        </form>
      )}

      {/* Class Selector Tabs + Selected Class Details */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: N Classes list */}
        <div className="lg:col-span-4 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Le tue classi (<span className="font-mono-tabular">{classes.length}</span>)
          </h2>
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {classes.map((cls) => {
              const isSelected = activeClass?.id === cls.id;
              return (
                <div
                  key={cls.id}
                  onClick={() => setSelectedClassId(cls.id)}
                  className={`flex items-start justify-between gap-2 p-4 cursor-pointer transition-colors ${
                    isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {cls.name}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-600">
                      {cls.subject} ·{' '}
                      <span className="font-mono-tabular">
                        {cls.weeklyHours}h/sett
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500 font-mono-tabular">
                      Min. verifiche: {cls.minVerificheTrimestre}{' '}
                      {periodShortLabel(cls, 'trimestre')} /{' '}
                      {cls.minVerifichePentamestre} {periodShortLabel(cls, 'pentamestre')}
                    </div>
                  </div>
                  {classes.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteClass(cls.id);
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                      aria-label={`Elimina ${cls.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: PDF Syllabus Upload, Class Settings Editor & Didactic Units */}
        <div className="lg:col-span-8 space-y-6">
          {activeClass && (
            <>
              {/* PDF Upload + Class Planning Settings Box */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Programmazione e impostazioni — {activeClass.name}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {activeClass.syllabusFileName
                        ? `File attuale: ${activeClass.syllabusFileName}`
                        : 'Carica il PDF annuale o modifica orario settimanale, verifiche minime e date.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditClassOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      {editClassOpen ? 'Chiudi modifica' : 'Modifica orario e date'}
                    </button>

                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap">
                      <UploadCloud className="w-4 h-4" />
                      {pdfBusy ? 'Analisi PDF in corso...' : 'Carica PDF'}
                      <input
                        type="file"
                        accept="application/pdf"
                        disabled={pdfBusy}
                        onChange={handlePdfUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {onExportPlan && onImportPlan && (
                  <SavedPlanPanel
                    classRoom={activeClass}
                    onExport={onExportPlan}
                    onImport={onImportPlan}
                  />
                )}

                {pdfStatus && (
                  <div
                    className={`rounded-lg border p-3 text-xs space-y-2.5 ${
                      pdfStatus.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-red-200 bg-red-50 text-red-900'
                    }`}
                  >
                    <div>{pdfStatus.msg}</div>
                    {pdfStatus.type === 'err' && lastPdfFile && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          hidden={STANDALONE}
                          disabled={pdfBusy}
                          onClick={() => runPdfImport(lastPdfFile, 'ai')}
                          className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100/60 disabled:opacity-50 whitespace-nowrap"
                        >
                          Riprova analisi AI
                        </button>
                        <button
                          type="button"
                          disabled={pdfBusy}
                          onClick={() => runPdfImport(lastPdfFile, 'local')}
                          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          Importa struttura dal PDF (senza AI)
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {classSaveMsg && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{classSaveMsg}</span>
                  </div>
                )}

                {missingTestsCount > 0 && activeUnits.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-2 text-xs text-amber-950">
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold">
                          Verifiche da configurare ({missingTestsCount} rimanenti):
                        </span>{' '}
                        scegli modalità (scritta, orale, pratica), data e
                        singoli argomenti su cui svolgerle.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setConfigTestsClassId(activeClass.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 whitespace-nowrap shrink-0"
                    >
                      <ClipboardList className="w-3.5 h-3.5" />
                      Configura verifiche
                    </button>
                  </div>
                )}

                {/* Compact summary of current dates & hours when editor is collapsed */}
                {!editClassOpen ? (
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                    <div className="space-y-1">
                      <div className="space-x-3 font-mono-tabular">
                        <span>Avvio: {formatItalianDate(activeClass.calendar.schoolYearStart)}</span>
                        <span>·</span>
                        <span>
                          Fine {periodShortLabel(activeClass, 'trimestre')}:{' '}
                          {formatItalianDate(activeClass.calendar.trimestreEnd)}
                        </span>
                        <span>·</span>
                        <span>
                          Fine {periodShortLabel(activeClass, 'pentamestre')}:{' '}
                          {formatItalianDate(activeClass.calendar.pentamestreEnd)}
                        </span>
                      </div>
                      <div className="text-slate-600">
                        {activeClass.parallelTracks?.enabled ? (
                          <span className="font-medium text-blue-800">
                            Moduli in contemporanea dal{' '}
                            {formatItalianDate(activeClass.parallelTracks.startDate)}
                            : {activeClass.parallelTracks.primaryLabel} +{' '}
                            {activeClass.parallelTracks.secondaryLabel}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditClassOpen(true);
                              setDraftParallelEnabled(true);
                            }}
                            className="text-blue-700 hover:underline font-medium"
                          >
                            Imposta due moduli in contemporanea (es. Algebra e Geometria)
                          </button>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={classSaveBusy}
                      onClick={handleResetClassFromDayOne}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Rigenera dal 1° giorno
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={handleSaveClassSettings}
                    className="pt-4 border-t border-slate-200 space-y-4"
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                      <div>
                        <label className="block text-slate-600 mb-1 font-medium">
                          Nome classe
                        </label>
                        <input
                          type="text"
                          required
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1 font-medium">
                          Materia
                        </label>
                        <input
                          type="text"
                          required
                          value={draftSubject}
                          onChange={(e) => setDraftSubject(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1 font-medium">
                          Verifiche min. {periodShortLabel(draftPeriods, 'trimestre')}
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={8}
                          value={draftMinTrim}
                          onChange={(e) =>
                            setDraftMinTrim(Math.max(1, Number(e.target.value)))
                          }
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-tabular text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1 font-medium">
                          Verifiche min. {periodShortLabel(draftPeriods, 'pentamestre')}
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={draftMinPent}
                          onChange={(e) =>
                            setDraftMinPent(Math.max(1, Number(e.target.value)))
                          }
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-tabular text-slate-900"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                      <div>
                        <label className="block text-slate-600 mb-1 font-medium">
                          Primo giorno di scuola
                        </label>
                        <input
                          type="date"
                          required
                          value={draftYearStart}
                          onChange={(e) => setDraftYearStart(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-tabular text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1 font-medium">
                          Fine {periodLabel(draftPeriods, 'trimestre').toLowerCase()}
                        </label>
                        <input
                          type="date"
                          required
                          value={draftTrimEnd}
                          onChange={(e) => setDraftTrimEnd(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-tabular text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1 font-medium">
                          Inizio {periodLabel(draftPeriods, 'pentamestre').toLowerCase()}
                        </label>
                        <input
                          type="date"
                          required
                          value={draftPentStart}
                          onChange={(e) => setDraftPentStart(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-tabular text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1 font-medium">
                          Fine {periodLabel(draftPeriods, 'pentamestre').toLowerCase()}
                        </label>
                        <input
                          type="date"
                          required
                          value={draftPentEnd}
                          onChange={(e) => setDraftPentEnd(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-tabular text-slate-900"
                        />
                      </div>
                    </div>

                    <ClassPlanningSettings
                      value={draftPlanning}
                      onChange={setDraftPlanning}
                    />

                    <div>
                      <div className="text-xs font-medium text-slate-700 mb-2">
                        Ore settimanali per giorno (totale:{' '}
                        <span className="font-mono-tabular font-semibold">
                          {draftWeeklyHours}h/sett
                        </span>
                        )
                      </div>
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                        {WEEKDAYS.map((w) => (
                          <div
                            key={w.day}
                            className="rounded-lg border border-slate-200 p-2 text-center"
                          >
                            <div className="text-xs font-semibold text-slate-700">
                              {w.label}
                            </div>
                            <input
                              type="number"
                              min={0}
                              max={4}
                              value={draftDayHours[w.day] ?? 0}
                              onChange={(e) =>
                                setDraftDayHours((prev) => ({
                                  ...prev,
                                  [w.day]: Math.max(0, Number(e.target.value)),
                                }))
                              }
                              className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-center text-xs font-mono-tabular"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Parallel Tracks (e.g., Algebra & Geometria in contemporanea) */}
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draftParallelEnabled}
                          onChange={(e) =>
                            setDraftParallelEnabled(e.target.checked)
                          }
                          className="mt-0.5 rounded border-slate-300 text-blue-700"
                        />
                        <span>
                          <span className="font-semibold text-slate-900 block">
                            Due moduli in contemporanea da una data (es. Algebra e Geometria)
                          </span>
                          <span className="text-slate-600">
                            Prima della data scelta le lezioni seguono il programma
                            principale; dalla data in poi i giorni vengono ripartiti
                            tra i due filoni. Quando carichi un piano con due filoni,
                            la data diventa quella della prima lezione del 2° filone.
                          </span>
                        </span>
                      </label>

                      {draftParallelEnabled && (
                        <div className="space-y-3 pt-2 border-t border-slate-200">
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                In contemporanea dal
                              </label>
                              <input
                                type="date"
                                value={draftParallelStart}
                                onChange={(e) =>
                                  setDraftParallelStart(e.target.value)
                                }
                                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-tabular"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Nome 1° filone
                              </label>
                              <input
                                type="text"
                                value={draftPrimaryLabel}
                                onChange={(e) =>
                                  setDraftPrimaryLabel(e.target.value)
                                }
                                placeholder="Es. Algebra"
                                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Nome 2° filone
                              </label>
                              <input
                                type="text"
                                value={draftSecondaryLabel}
                                onChange={(e) =>
                                  setDraftSecondaryLabel(e.target.value)
                                }
                                placeholder="Es. Geometria"
                                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                          </div>

                          <div>
                            <div className="text-[11px] font-medium text-slate-600 mb-1.5">
                              Assegnazione dei giorni della settimana (dal{' '}
                              {formatItalianDate(draftParallelStart)}):
                            </div>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                              {WEEKDAYS.filter(
                                (w) => (draftDayHours[w.day] ?? 0) > 0,
                              ).map((w) => (
                                <div
                                  key={w.day}
                                  className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5"
                                >
                                  <span className="font-semibold text-slate-800 whitespace-nowrap">
                                    {w.label} ({draftDayHours[w.day]}h)
                                  </span>
                                  <select
                                    value={draftDayTracks[w.day] ?? 'primary'}
                                    onChange={(e) =>
                                      setDraftDayTracks((prev) => ({
                                        ...prev,
                                        [w.day]: e.target
                                          .value as ParallelTrackDayMode,
                                      }))
                                    }
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
                                  >
                                    <option value="primary">
                                      {draftPrimaryLabel || 'Algebra'}
                                    </option>
                                    <option value="secondary">
                                      {draftSecondaryLabel || 'Geometria'}
                                    </option>
                                    <option value="alternato">Alternato</option>
                                  </select>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div>
                            <div className="text-[11px] font-medium text-slate-600 mb-1">
                              Periodi con tutte le ore a un solo filone
                            </div>
                            <p className="text-[11px] text-slate-500 mb-1.5">
                              In queste date il giorno della settimana non conta: per
                              esempio, a gennaio recupero e retta anche il giovedì e il
                              sabato.
                            </p>
                            <div className="space-y-1.5">
                              {draftPeriodOverrides.map((p, idx) => (
                                <div
                                  key={idx}
                                  className="flex flex-wrap items-center gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5"
                                >
                                  <span className="text-slate-600">dal</span>
                                  <input
                                    type="date"
                                    value={p.from}
                                    onChange={(e) =>
                                      setDraftPeriodOverrides((prev) =>
                                        prev.map((x, i) =>
                                          i === idx ? { ...x, from: e.target.value } : x,
                                        ),
                                      )
                                    }
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono-tabular"
                                  />
                                  <span className="text-slate-600">al</span>
                                  <input
                                    type="date"
                                    value={p.to}
                                    onChange={(e) =>
                                      setDraftPeriodOverrides((prev) =>
                                        prev.map((x, i) =>
                                          i === idx ? { ...x, to: e.target.value } : x,
                                        ),
                                      )
                                    }
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono-tabular"
                                  />
                                  <span className="text-slate-600">tutte le ore a</span>
                                  <select
                                    value={p.track}
                                    onChange={(e) =>
                                      setDraftPeriodOverrides((prev) =>
                                        prev.map((x, i) =>
                                          i === idx
                                            ? {
                                                ...x,
                                                track: e.target.value as
                                                  | 'primary'
                                                  | 'secondary',
                                              }
                                            : x,
                                        ),
                                      )
                                    }
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
                                  >
                                    <option value="primary">
                                      {draftPrimaryLabel || 'Algebra'}
                                    </option>
                                    <option value="secondary">
                                      {draftSecondaryLabel || 'Geometria'}
                                    </option>
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDraftPeriodOverrides((prev) =>
                                        prev.filter((_, i) => i !== idx),
                                      )
                                    }
                                    className="ml-auto inline-flex items-center rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-red-600"
                                    aria-label="Togli periodo"
                                    title="Togli periodo"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftPeriodOverrides((prev) => [
                                    ...prev,
                                    {
                                      from: draftParallelStart || draftYearStart,
                                      to: draftParallelStart || draftYearStart,
                                      track: 'primary',
                                    },
                                  ])
                                }
                                className="inline-flex items-center gap-1 rounded border border-dashed border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                Aggiungi periodo
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                      <button
                        type="button"
                        disabled={classSaveBusy}
                        onClick={handleResetClassFromDayOne}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Azzera e rigenera dal 1° giorno
                      </button>

                      <button
                        type="submit"
                        disabled={classSaveBusy || draftWeeklyHours <= 0}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {classSaveBusy
                          ? 'Salvataggio...'
                          : 'Salva modifiche e ricalcola'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Units Breakdown (with Edit & Delete) */}
              <div className="rounded-xl border border-slate-200 bg-white">
                <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Unità didattiche programmate (
                    <span className="font-mono-tabular">
                      {activeUnits.length}
                    </span>
                    )
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowUnitForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <FileUp className="w-3.5 h-3.5" />
                    Aggiungi unità
                  </button>
                </div>

                {showUnitForm && (
                  <form
                    onSubmit={handleManualUnitSubmit}
                    className="border-b border-slate-200 bg-slate-50 p-4 space-y-3"
                  >
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <input
                        type="text"
                        required
                        placeholder="Titolo unità didattica"
                        value={unitTitle}
                        onChange={(e) => setUnitTitle(e.target.value)}
                        className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                      <select
                        value={unitTerm}
                        onChange={(e) =>
                          setUnitTerm(e.target.value as TermType)
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      >
                        <option value="trimestre">{periodLabel(activeClass, 'trimestre')}</option>
                        <option value="pentamestre">{periodLabel(activeClass, 'pentamestre')}</option>
                      </select>
                      <select
                        value={unitPriority}
                        onChange={(e) =>
                          setUnitPriority(e.target.value as UnitPriority)
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      >
                        <option value="essenziale">Priorità: Essenziale</option>
                        <option value="standard">Priorità: Standard</option>
                        <option value="approfondimento">
                          Priorità: Approfondimento
                        </option>
                      </select>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={unitHours}
                        onChange={(e) => setUnitHours(Number(e.target.value))}
                        placeholder="Ore"
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono-tabular"
                      />
                      <select
                        value={unitTrack}
                        onChange={(e) =>
                          setUnitTrack(e.target.value as UnitTrack)
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      >
                        <option value="primary">
                          Filone:{' '}
                          {activeClass.parallelTracks?.primaryLabel || 'Algebra'}
                        </option>
                        <option value="secondary">
                          Filone:{' '}
                          {activeClass.parallelTracks?.secondaryLabel ||
                            'Geometria'}
                        </option>
                      </select>
                      <input
                        type="text"
                        placeholder="Sintesi spiegazione"
                        value={unitExpl}
                        onChange={(e) => setUnitExpl(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Esercizi previsti"
                        value={unitEx}
                        onChange={(e) => setUnitEx(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowUnitForm(false)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                      >
                        Annulla
                      </button>
                      <button
                        type="submit"
                        className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                      >
                        Salva unità
                      </button>
                    </div>
                  </form>
                )}

                <div className="divide-y divide-slate-200">
                  {activeUnits.length === 0 ? (
                    <div className="p-6 text-xs text-slate-500 text-center">
                      Nessuna unità didattica presente. Carica un PDF o aggiungi
                      un’unità manualmente.
                    </div>
                  ) : (
                    activeUnits.map((u) => {
                      const isEditing = editingUnitId === u.id;
                      const primaryName =
                        activeClass.parallelTracks?.primaryLabel || 'Algebra';
                      const secondaryName =
                        activeClass.parallelTracks?.secondaryLabel ||
                        'Geometria';
                      const trackDisplay =
                        u.track === 'secondary' ? secondaryName : primaryName;
                      return (
                        <div key={u.id} className="p-4 space-y-2">
                          {isEditing ? (
                            <div className="space-y-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                                <input
                                  type="text"
                                  value={editUnitTitle}
                                  onChange={(e) => setEditUnitTitle(e.target.value)}
                                  className="sm:col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                                />
                                <select
                                  value={editUnitTerm}
                                  onChange={(e) =>
                                    setEditUnitTerm(e.target.value as TermType)
                                  }
                                  className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                                >
                                  <option value="trimestre">{periodLabel(activeClass, 'trimestre')}</option>
                                  <option value="pentamestre">{periodLabel(activeClass, 'pentamestre')}</option>
                                </select>
                                <input
                                  type="number"
                                  min={1}
                                  max={80}
                                  value={editUnitHours}
                                  onChange={(e) =>
                                    setEditUnitHours(Number(e.target.value))
                                  }
                                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-tabular"
                                />
                              </div>
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                                <select
                                  value={editUnitPriority}
                                  onChange={(e) =>
                                    setEditUnitPriority(
                                      e.target.value as UnitPriority,
                                    )
                                  }
                                  className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                                >
                                  <option value="essenziale">
                                    Priorità: Essenziale
                                  </option>
                                  <option value="standard">
                                    Priorità: Standard
                                  </option>
                                  <option value="approfondimento">
                                    Priorità: Approfondimento
                                  </option>
                                </select>
                                <select
                                  value={editUnitTrack}
                                  onChange={(e) =>
                                    setEditUnitTrack(e.target.value as UnitTrack)
                                  }
                                  className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                                >
                                  <option value="primary">
                                    Filone: {primaryName}
                                  </option>
                                  <option value="secondary">
                                    Filone: {secondaryName}
                                  </option>
                                </select>
                                <input
                                  type="text"
                                  value={editUnitExpl}
                                  onChange={(e) => setEditUnitExpl(e.target.value)}
                                  placeholder="Spiegazione"
                                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                />
                                <input
                                  type="text"
                                  value={editUnitEx}
                                  onChange={(e) => setEditUnitEx(e.target.value)}
                                  placeholder="Esercizi"
                                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                />
                              </div>
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingUnitId(null)}
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  Annulla
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveEditedUnit(u)}
                                  className="inline-flex items-center gap-1 rounded bg-blue-700 px-3 py-1 text-xs font-medium text-white hover:bg-blue-800"
                                >
                                  <Save className="w-3.5 h-3.5" />
                                  Salva e ricalcola
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <div className="text-sm font-semibold text-slate-900">
                                  {u.order}. {u.title}
                                  {activeClass.parallelTracks?.enabled && (
                                    <span className="ml-2 text-xs font-medium text-blue-700">
                                      · {trackDisplay}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-3 shrink-0">
                                  <span className="text-xs text-slate-500 font-mono-tabular whitespace-nowrap">
                                    {(() => {
                                      const parts = continuationsOf(u.id, units);
                                      if (parts.length === 0) {
                                        return (
                                          <>
                                            {u.completedHours}/{u.plannedHours}h ·{' '}
                                            <span>{periodLabel(activeClass, u.term)}</span>
                                          </>
                                        );
                                      }
                                      const all = [u, ...parts];
                                      const done = all.reduce((t, x) => t + x.completedHours, 0);
                                      const planned = all.reduce((t, x) => t + x.plannedHours, 0);
                                      return (
                                        <>
                                          {done}/{planned}h ·{' '}
                                          <span>
                                            {all
                                              .map((x) => `${periodLabel(activeClass, x.term)} ${x.plannedHours}h`)
                                              .join(' + ')}
                                          </span>
                                        </>
                                      );
                                    })()}{' '}
                                    ·{' '}
                                    <span className="capitalize">{u.priority}</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => startEditUnit(u)}
                                    className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                    aria-label={`Modifica ${u.title}`}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteUnit(u.id)}
                                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                    aria-label={`Elimina ${u.title}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              <p className="text-xs text-slate-600">
                                <strong className="text-slate-800">
                                  Spiegazione:
                                </strong>{' '}
                                {[u, ...continuationsOf(u.id, units)]
                                  .map((x) => x.explanationSummary)
                                  .filter(Boolean)
                                  .join('; ')}
                              </p>
                              <p className="text-xs text-slate-600">
                                <strong className="text-slate-800">
                                  Esercizi:
                                </strong>{' '}
                                {u.exercisesSummary}
                              </p>
                            </>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Holidays, Field Trips & Closures Manager */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center gap-2">
          <CalendarOff className="w-4 h-4 text-slate-700" />
          <h2 className="text-base font-semibold text-slate-900">
            Vacanze, uscite didattiche e ore da sottrarre
          </h2>
        </div>

        <form
          onSubmit={handleHolidaySubmit}
          className="grid grid-cols-1 gap-3 sm:grid-cols-5 sm:items-end"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Ambito
            </label>
            <select
              value={holScope}
              onChange={(e) => setHolScope(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="ALL">Tutte le classi (Vacanza/Festa)</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  Solo {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Dal
            </label>
            <input
              type="date"
              required
              value={holStart}
              onChange={(e) => setHolStart(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Al
            </label>
            <input
              type="date"
              required
              value={holEnd}
              onChange={(e) => setHolEnd(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Descrizione
            </label>
            <input
              type="text"
              required
              placeholder="Es. Uscita didattica / Carnevale"
              value={holReason}
              onChange={(e) => setHolReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
          >
            Escludi e aggiorna
          </button>
        </form>

        <div className="divide-y divide-slate-200 border-t border-slate-200 pt-2">
          {holidays.map((h) => {
            const clsName =
              h.classId === 'ALL'
                ? 'Tutte le classi'
                : classes.find((c) => c.id === h.classId)?.name ?? h.classId;
            return (
              <div
                key={h.id}
                className="flex items-center justify-between gap-4 py-2.5 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900">
                    {h.reason}
                  </span>{' '}
                  <span className="text-slate-500">
                    · {clsName} ·{' '}
                    <span className="font-mono-tabular">
                      {formatItalianDate(h.startDate)}
                      {h.endDate !== h.startDate
                        ? ` – ${formatItalianDate(h.endDate)}`
                        : ''}
                    </span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveHoliday(h.id)}
                  className="text-slate-400 hover:text-red-700 p-1"
                  aria-label={`Rimuovi ${h.reason}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {configTestsClass && (
        <AssessmentConfigPanel
          classRoom={configTestsClass}
          units={units}
          existingAssessments={assessments}
          holidays={holidays}
          onClose={() => setConfigTestsClassId(null)}
          onSaveBatch={onSaveBatchAssessments}
        />
      )}
    </div>
  );
};
