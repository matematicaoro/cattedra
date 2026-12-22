import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CalendarCog,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  CornerDownRight,
  Info,
  Link2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  diffDays,
  formatItalianDate,
  getAvailableAssessmentDates,
  getTodayIso,
} from '../engine/rescheduler';
import { periodLabel } from '../engine/periods';
import { familySelected, toggleUnitFamily, visibleUnits } from '../engine/unitFamily';
import type {
  AssessmentDraftInput,
  FollowUpDraftInput,
} from '../hooks/useTeacherWorkspace';
import {
  ACTIVITY_META,
  activityKindForAssessment,
  formatMinutes,
  getPurpose,
  isMainAssessment,
  PURPOSE_META,
} from '../engine/activities';
import { FollowUpPanel } from './FollowUpPanel';
import type {
  Assessment,
  AssessmentKind,
  AssessmentScope,
  ClassRoom,
  DidacticUnit,
  HolidayExclusion,
  TermType,
} from '../types/domain';
import { AssessmentConfigPanel } from './AssessmentConfigPanel';

interface AssessmentsViewProps {
  classes: ClassRoom[];
  assessments: Assessment[];
  units: DidacticUnit[];
  holidays: HolidayExclusion[];
  pushPermission: NotificationPermission;
  onRequestPush: () => Promise<NotificationPermission>;
  onSaveAssessment: (
    classId: string,
    input: {
      id?: string;
      title: string;
      term: TermType;
      kind: AssessmentKind;
      scope?: AssessmentScope;
      scheduledDate: string;
      status?: Assessment['status'];
      unitIds?: string[];
      durationMinutes?: number | null;
      participantsNote?: string;
    },
  ) => Promise<void>;
  onAddFollowUps: (
    parentId: string,
    drafts: FollowUpDraftInput[],
    options?: { markParentDone?: boolean },
  ) => Promise<void>;
  onSaveBatchAssessments: (
    classId: string,
    drafts: AssessmentDraftInput[],
    deleteIds?: string[],
  ) => Promise<void>;
  onDeleteAssessment: (assessmentId: string) => Promise<void>;
  onSetCorrected: (assessmentId: string, corrected: boolean) => Promise<void>;
  onRedistributeAssessments: (
    classId: string | 'ALL',
  ) => Promise<{ classesUpdated: number; shiftedTotal: number }>;
}

export const AssessmentsView: React.FC<AssessmentsViewProps> = ({
  classes,
  assessments,
  units,
  holidays,
  pushPermission,
  onRequestPush,
  onSaveAssessment,
  onAddFollowUps,
  onSaveBatchAssessments,
  onDeleteAssessment,
  onSetCorrected,
  onRedistributeAssessments,
}) => {
  const todayIso = getTodayIso();
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('ALL');
  const [configClassId, setConfigClassId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [checkingCompat, setCheckingCompat] = useState(false);
  const [compatFeedback, setCompatFeedback] = useState<string | null>(null);

  // Full inline editing state (come, quando, su cosa)
  const [editingAssessmentId, setEditingAssessmentId] = useState<string | null>(
    null,
  );
  const [editTitle, setEditTitle] = useState('');
  const [editKind, setEditKind] = useState<AssessmentKind>('scritta');
  const [editScope, setEditScope] = useState<AssessmentScope>('conclusiva');
  const [editTerm, setEditTerm] = useState<TermType>('trimestre');
  const [editDateValue, setEditDateValue] = useState('');
  const [editUnitIds, setEditUnitIds] = useState<string[]>([]);
  const [editWholeLesson, setEditWholeLesson] = useState(true);
  const [editMinutes, setEditMinutes] = useState(20);
  const [editNote, setEditNote] = useState('');

  // Pannello prove collegate (recupero, compensativa, suppletiva, correzione)
  const [followUpFor, setFollowUpFor] = useState<{
    id: string;
    markDone: boolean;
  } | null>(null);

  // Single add form state
  const [newClassId, setNewClassId] = useState(classes[0]?.id ?? '');
  const [newTitle, setNewTitle] = useState('');
  const [newTerm, setNewTerm] = useState<TermType>('trimestre');
  const [newKind, setNewKind] = useState<AssessmentKind>('scritta');
  const [newScope, setNewScope] = useState<AssessmentScope>('conclusiva');
  const [newDate, setNewDate] = useState('');
  const [newUnitIds, setNewUnitIds] = useState<string[]>([]);
  const [addFormError, setAddFormError] = useState<string | null>(null);

  const classMap = useMemo(
    () => new Map(classes.map((c) => [c.id, c])),
    [classes],
  );

  const unitMap = useMemo(
    () => new Map(units.map((u) => [u.id, u])),
    [units],
  );

  const liveIds = useMemo(
    () => new Set(assessments.filter((a) => !a.deleted).map((a) => a.id)),
    [assessments],
  );

  /** Prove collegate per verifica di origine, in ordine di data. */
  const childrenByParent = useMemo(() => {
    const map = new Map<string, Assessment[]>();
    for (const a of assessments) {
      if (a.deleted || !a.parentAssessmentId || !liveIds.has(a.parentAssessmentId)) continue;
      const list = map.get(a.parentAssessmentId) ?? [];
      list.push(a);
      map.set(a.parentAssessmentId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
    }
    return map;
  }, [assessments, liveIds]);

  const filteredAssessments = useMemo(() => {
    return assessments
      .filter((a) => {
        if (a.deleted) return false;
        // Le prove collegate compaiono sotto la verifica di origine
        if (a.parentAssessmentId && liveIds.has(a.parentAssessmentId)) return false;
        if (selectedClassFilter !== 'ALL' && a.classId !== selectedClassFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  }, [assessments, selectedClassFilter, liveIds]);

  /** Chiavi classe|data con più di una prova scritta. */
  const writtenClashKeys = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of assessments) {
      if (a.deleted || a.kind !== 'scritta' || getPurpose(a) === 'correzione') continue;
      const key = `${a.classId}|${a.scheduledDate}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([k]) => k));
  }, [assessments]);

  const needsCorrection = (a: Assessment) =>
    a.status === 'svolta' &&
    a.kind !== 'orale' &&
    ['ordinaria', 'recupero', 'suppletiva'].includes(getPurpose(a));

  const renderCorrectionState = (a: Assessment) =>
    needsCorrection(a) ? (
      a.correctedAt ? (
        <button
          type="button"
          title="Annulla il segno di correzione"
          onClick={() => onSetCorrected(a.id, false)}
          className="mt-0.5 block text-[11px] font-medium normal-case text-emerald-700 hover:underline"
        >
          Corrette il {formatItalianDate(a.correctedAt)}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onSetCorrected(a.id, true)}
          className="mt-1 inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium normal-case text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
        >
          <Check className="h-3 w-3" />
          Segna corrette
        </button>
      )
    ) : null;

  const renderClashWarning = (a: Assessment) =>
    a.kind === 'scritta' &&
    a.status !== 'svolta' &&
    writtenClashKeys.has(`${a.classId}|${a.scheduledDate}`) ? (
      <div className="mt-0.5 font-medium text-amber-700">
        Un&apos;altra prova scritta della classe è prevista lo stesso giorno
      </div>
    ) : null;

  const openFollowUps = useMemo(
    () =>
      assessments.filter(
        (a) =>
          !a.deleted &&
          !isMainAssessment(a) &&
          a.status !== 'svolta' &&
          (selectedClassFilter === 'ALL' || a.classId === selectedClassFilter),
      ).length,
    [assessments, selectedClassFilter],
  );

  const quotaSummary = useMemo(() => {
    return classes.map((cls) => {
      const clsAsmt = assessments.filter(
        (a) => a.classId === cls.id && !a.deleted && isMainAssessment(a),
      );
      const trimCount = clsAsmt.filter((a) => a.term === 'trimestre').length;
      const pentCount = clsAsmt.filter((a) => a.term === 'pentamestre').length;
      return {
        cls,
        trimCount,
        trimMin: cls.minVerificheTrimestre,
        pentCount,
        pentMin: cls.minVerifichePentamestre,
        missingAny:
          trimCount < cls.minVerificheTrimestre ||
          pentCount < cls.minVerifichePentamestre,
      };
    });
  }, [assessments, classes]);

  const activeAddClass = useMemo(
    () => classes.find((c) => c.id === (newClassId || classes[0]?.id)),
    [classes, newClassId],
  );

  const addClassUnits = useMemo(() => {
    if (!activeAddClass) return [];
    return visibleUnits(units)
      .filter((u) => u.classId === activeAddClass.id && !u.deleted)
      .sort((a, b) => {
        if (a.term === newTerm && b.term !== newTerm) return -1;
        if (b.term === newTerm && a.term !== newTerm) return 1;
        return a.order - b.order;
      });
  }, [activeAddClass, newTerm, units]);

  const addAvailableSlots = useMemo(() => {
    if (!activeAddClass) return [];
    return getAvailableAssessmentDates(activeAddClass, holidays, newTerm);
  }, [activeAddClass, holidays, newTerm]);

  const toggleNewUnit = (unitId: string) => {
    setAddFormError(null);
    setNewUnitIds((prev) => toggleUnitFamily(prev, unitId, units));
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddFormError(null);
    const targetCls = newClassId || classes[0]?.id;
    if (!targetCls) return;
    if (!newTitle.trim()) {
      setAddFormError('Inserisci un titolo per la verifica.');
      return;
    }
    if (!newDate) {
      setAddFormError('Seleziona quando svolgere la verifica.');
      return;
    }
    if (addClassUnits.length > 0 && newUnitIds.length === 0) {
      setAddFormError(
        'Seleziona almeno un argomento (su cosa) su cui verte la verifica.',
      );
      return;
    }

    await onSaveAssessment(targetCls, {
      title: newTitle.trim(),
      term: newTerm,
      kind: newKind,
      scope: newScope,
      scheduledDate: newDate,
      unitIds: newUnitIds,
    });
    setNewTitle('');
    setNewDate('');
    setNewScope('conclusiva');
    setNewUnitIds([]);
    setShowAddForm(false);
  };

  const handleCheckCompatibility = async () => {
    setCheckingCompat(true);
    setCompatFeedback(null);
    try {
      const res = await onRedistributeAssessments(selectedClassFilter);
      setCompatFeedback(
        res.shiftedTotal > 0
          ? `Controllo completato su ${res.classesUpdated} ${res.classesUpdated === 1 ? 'classe' : 'classi'}: ${res.shiftedTotal} ${res.shiftedTotal === 1 ? 'verifica spostata' : 'verifiche spostate'} per evitare festività o rispettare il margine di 21 giorni.`
          : `Controllo completato su ${res.classesUpdated} ${res.classesUpdated === 1 ? 'classe' : 'classi'}: tutte le verifiche rispettano orario, sospensioni e margine dei 21 giorni.`,
      );
    } finally {
      setCheckingCompat(false);
    }
  };

  const handleStartEditAssessment = (asmt: Assessment) => {
    setEditingAssessmentId(asmt.id);
    setEditTitle(asmt.title);
    setEditKind(asmt.kind);
    setEditScope(asmt.scope ?? 'conclusiva');
    setEditTerm(asmt.term);
    setEditDateValue(asmt.scheduledDate);
    setEditUnitIds([...asmt.unitIds]);
    setEditWholeLesson(!asmt.durationMinutes);
    setEditMinutes(asmt.durationMinutes ?? 20);
    setEditNote(asmt.participantsNote ?? '');
  };

  const handleSaveEditedAssessment = async (asmt: Assessment) => {
    if (!editDateValue || !editTitle.trim()) return;
    await onSaveAssessment(asmt.classId, {
      id: asmt.id,
      title: editTitle.trim(),
      term: editTerm,
      kind: editKind,
      scope: editScope,
      scheduledDate: editDateValue,
      status: asmt.status === 'svolta' ? 'svolta' : 'pianificata',
      unitIds: editUnitIds,
      ...(isMainAssessment(asmt)
        ? {}
        : {
            durationMinutes: editWholeLesson ? null : Math.max(5, editMinutes),
            participantsNote: editNote,
          }),
    });
    setEditingAssessmentId(null);
  };

  const handleSubmitFollowUps = async (
    parent: Assessment,
    drafts: FollowUpDraftInput[],
    markDone: boolean,
  ) => {
    await onAddFollowUps(parent.id, drafts, { markParentDone: markDone });
    setFollowUpFor(null);
  };

  const markChildDone = (child: Assessment) =>
    onSaveAssessment(child.classId, {
      id: child.id,
      title: child.title,
      term: child.term,
      kind: child.kind,
      scope: child.scope ?? 'intermedia',
      scheduledDate: child.scheduledDate,
      status: 'svolta',
      unitIds: child.unitIds,
    });

  const renderEditForm = (asmt: Assessment) => {
    const cls = classMap.get(asmt.classId);
    const clsUnitsForEdit = visibleUnits(units)
      .filter((u) => u.classId === asmt.classId && !u.deleted)
      .sort((a, b) => a.order - b.order);
    return (
<tr className="bg-slate-50/90">
                      <td colSpan={6} className="px-4 py-4">
                        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Come (modalità)
                              </label>
                              <select
                                value={editKind}
                                onChange={(e) =>
                                  setEditKind(
                                    e.target.value as AssessmentKind,
                                  )
                                }
                                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              >
                                <option value="scritta">Prova scritta</option>
                                <option value="orale">
                                  Interrogazione orale
                                </option>
                                <option value="pratica">
                                  Prova pratica / lab.
                                </option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Periodo
                              </label>
                              <select
                                value={editTerm}
                                onChange={(e) =>
                                  setEditTerm(e.target.value as TermType)
                                }
                                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              >
                                <option value="trimestre">
                                  {periodLabel(cls, 'trimestre')}
                                </option>
                                <option value="pentamestre">
                                  {periodLabel(cls, 'pentamestre')}
                                </option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Titolo
                              </label>
                              <input
                                type="text"
                                value={editTitle}
                                onChange={(e) => setEditTitle(e.target.value)}
                                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Quando
                              </label>
                              <input
                                type="date"
                                value={editDateValue}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEditDateValue(val);
                                  if (cls && val) {
                                    if (val <= cls.calendar.trimestreEnd) {
                                      setEditTerm('trimestre');
                                    } else if (val >= cls.calendar.pentamestreStart) {
                                      setEditTerm('pentamestre');
                                    }
                                  }
                                }}
                                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs font-mono-tabular"
                              />
                            </div>
                          </div>

                          {isMainAssessment(asmt) ? (
                            <>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">
                              Ruolo verifica (chiusura argomenti)
                            </label>
                            <select
                              value={editScope}
                              onChange={(e) =>
                                setEditScope(e.target.value as AssessmentScope)
                              }
                              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            >
                              <option value="conclusiva">
                                Conclusiva — chiude gli argomenti dopo la verifica
                              </option>
                              <option value="intermedia">
                                Intermedia — gli argomenti proseguono dopo la verifica
                              </option>
                            </select>
                          </div>

                          <div>
                            <div className="text-[11px] font-medium text-slate-600 mb-1.5">
                              Su cosa (argomenti selezionati):
                            </div>
                            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                              {clsUnitsForEdit.map((u) => {
                                const checked = familySelected(editUnitIds, u.id, units);
                                return (
                                  <label
                                    key={u.id}
                                    className={`flex items-start gap-2 rounded border px-2.5 py-1.5 text-xs cursor-pointer ${
                                      checked
                                        ? 'border-blue-600 bg-blue-50/60 text-slate-900'
                                        : 'border-slate-200 bg-white text-slate-700'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setEditUnitIds((prev) => toggleUnitFamily(prev, u.id, units))
                                      }
                                      className="mt-0.5 rounded border-slate-300 text-blue-700"
                                    />
                                    <span className="truncate">
                                      {u.order}. {u.title}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>

                            </>
                          ) : (
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div>
                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                  Durata
                                </label>
                                <div className="flex flex-wrap items-center gap-2">
                                  <select
                                    value={editWholeLesson ? 'whole' : 'part'}
                                    onChange={(e) => setEditWholeLesson(e.target.value === 'whole')}
                                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                  >
                                    <option value="whole">Intera lezione</option>
                                    <option value="part">Parte della lezione</option>
                                  </select>
                                  {!editWholeLesson && (
                                    <span className="inline-flex items-center gap-1">
                                      <input
                                        type="number"
                                        min={5}
                                        step={5}
                                        aria-label="Minuti"
                                        value={editMinutes}
                                        onChange={(e) => setEditMinutes(Number(e.target.value) || 0)}
                                        className="w-16 rounded border border-slate-300 px-2 py-1.5 text-xs font-mono-tabular"
                                      />
                                      <span className="text-[11px] text-slate-500">minuti</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div>
                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                  Nota (senza nomi)
                                </label>
                                <input
                                  type="text"
                                  value={editNote}
                                  placeholder="es. 4 studenti"
                                  onChange={(e) => setEditNote(e.target.value)}
                                  className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                                />
                              </div>
                            </div>
                          )}

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingAssessmentId(null)}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
                            >
                              <X className="w-3.5 h-3.5" />
                              Annulla
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEditedAssessment(asmt)}
                              className="inline-flex items-center gap-1 rounded bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Salva modifiche
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
    );
  };

  const configClass = useMemo(
    () => classes.find((c) => c.id === configClassId) ?? null,
    [classes, configClassId],
  );

  const openConfigForDefaultClass = () => {
    const preferred =
      selectedClassFilter !== 'ALL'
        ? selectedClassFilter
        : quotaSummary.find((q) => q.missingAny)?.cls.id ?? classes[0]?.id;
    if (preferred) setConfigClassId(preferred);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Verifiche e regola delle 3 settimane
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Imposta come, quando e su quali argomenti svolgere ogni verifica,
            rispettando almeno 21 giorni prima della chiusura del periodo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={openConfigForDefaultClass}
            disabled={classes.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <ClipboardList className="w-3.5 h-3.5" />
            Configura verifiche
          </button>

          <button
            type="button"
            onClick={handleCheckCompatibility}
            disabled={checkingCompat || classes.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <CalendarCog className="w-3.5 h-3.5" />
            {checkingCompat ? 'Controllo...' : 'Verifica margine 21 gg'}
          </button>

          <button
            type="button"
            onClick={onRequestPush}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              pushPermission === 'granted'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {pushPermission === 'granted' ? (
              <>
                <BellRing className="w-3.5 h-3.5" />
                Notifiche push attive
              </>
            ) : (
              <>
                <Bell className="w-3.5 h-3.5" />
                Attiva notifiche push
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setAddFormError(null);
              setShowAddForm((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Aggiungi singola
          </button>
        </div>
      </div>

      {/* Interactive Principle Explanation */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600 flex items-start gap-3">
        <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
        <div className="space-y-1 leading-relaxed">
          <div className="font-semibold text-slate-900">
            Pianificazione guidata dal docente (come, quando e su cosa)
          </div>
          <p>
            Il sistema non accorpa automaticamente moduli diversi (es. Algebra e
            Geometria): per ciascuna verifica scegli tu la modalità
            (scritta, orale o pratica), la data tra le lezioni effettive della
            classe e le unità didattiche specifiche incluse nella prova.
          </p>
        </div>
      </div>

      {compatFeedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            <span>{compatFeedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setCompatFeedback(null)}
            className="text-emerald-700 hover:text-emerald-950 p-0.5"
            aria-label="Chiudi avviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Single Add Assessment Form (Come, Quando, Su cosa) */}
      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Pianifica una verifica: come, quando e su cosa
            </h2>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-slate-400 hover:text-slate-700"
              aria-label="Chiudi modulo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {addFormError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{addFormError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Classe
              </label>
              <select
                value={newClassId || classes[0]?.id}
                onChange={(e) => {
                  setNewClassId(e.target.value);
                  setNewUnitIds([]);
                  setNewDate('');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Periodo
              </label>
              <select
                value={newTerm}
                onChange={(e) => {
                  setNewTerm(e.target.value as TermType);
                  setNewDate('');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="trimestre">{periodLabel(activeAddClass, 'trimestre')}</option>
                <option value="pentamestre">{periodLabel(activeAddClass, 'pentamestre')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Come (modalità)
              </label>
              <select
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as AssessmentKind)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="scritta">Prova scritta</option>
                <option value="orale">Interrogazione orale</option>
                <option value="pratica">Prova pratica / lab.</option>
              </select>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Titolo prova
              </label>
              <input
                type="text"
                required
                placeholder="Es. Verifica scritta — Solo Algebra"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Quando (data o giorno in orario della classe)
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="date"
                  required
                  value={newDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewDate(val);
                    if (activeAddClass && val) {
                      if (val <= activeAddClass.calendar.trimestreEnd) {
                        setNewTerm('trimestre');
                      } else if (val >= activeAddClass.calendar.pentamestreStart) {
                        setNewTerm('pentamestre');
                      }
                    }
                  }}
                  className="w-full sm:w-44 rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono-tabular"
                />
                {addAvailableSlots.length > 0 && (
                  <select
                    aria-label="Scegli data disponibile"
                    value={
                      addAvailableSlots.some((s) => s.date === newDate)
                        ? newDate
                        : ''
                    }
                    onChange={(e) => {
                      if (e.target.value) setNewDate(e.target.value);
                    }}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700"
                  >
                    <option value="">Scegli giorno di lezione...</option>
                    {addAvailableSlots.map((slot) => (
                      <option key={slot.date} value={slot.date}>
                        {formatItalianDate(slot.date)} ({slot.hours}h ·{' '}
                        {slot.daysBeforeTermEnd} gg prima)
                        {!slot.respectsLeadBuffer ? ' ⚠ <21 gg' : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {activeAddClass && newDate && (
              <div className="flex items-end pb-1">
                {(() => {
                  const termEnd =
                    newTerm === 'trimestre'
                      ? activeAddClass.calendar.trimestreEnd
                      : activeAddClass.calendar.pentamestreEnd;
                  const daysBefore = diffDays(termEnd, newDate);
                  const lead = activeAddClass.calendar.verificationLeadDays || 21;
                  const warn = newKind === 'scritta' && daysBefore < lead;
                  return warn ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Attenzione: dista {daysBefore} giorni dalla chiusura (sotto
                      la soglia dei {lead} gg).
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      Margine valido: {daysBefore} giorni prima della fine del{' '}
                      {newTerm}.
                    </span>
                  );
                })()}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Ruolo rispetto al programma
            </label>
            <select
              value={newScope}
              onChange={(e) => setNewScope(e.target.value as AssessmentScope)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            >
              <option value="conclusiva">
                Conclusiva — chiude gli argomenti selezionati e poi passa all&apos;unità successiva
              </option>
              <option value="intermedia">
                Intermedia — controllo in itinere (l&apos;argomento continua dopo la prova)
              </option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-slate-700">
                Su cosa (seleziona le unità/argomenti oggetto della verifica)
              </span>
              <span className="text-xs text-slate-500 font-mono-tabular">
                {newUnitIds.length} selezionat
                {newUnitIds.length === 1 ? 'a' : 'e'}
              </span>
            </div>
            {addClassUnits.length === 0 ? (
              <p className="text-xs text-slate-500">
                Nessuna unità didattica trovata per questa classe.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {addClassUnits.map((u) => {
                  const checked = familySelected(newUnitIds, u.id, units);
                  return (
                    <label
                      key={u.id}
                      className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-blue-600 bg-blue-50/70 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleNewUnit(u.id)}
                        className="mt-0.5 rounded border-slate-300 text-blue-700"
                      />
                      <span className="min-w-0 leading-snug">
                        <span className="font-medium block truncate">
                          {u.order}. {u.title}
                        </span>
                        <span className="text-[11px] text-slate-500 capitalize">
                          {u.term} · {u.plannedHours}h
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Annulla
            </button>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
            >
              Salva verifica
            </button>
          </div>
        </form>
      )}

      {/* Minimum Quota Overview with direct "Configura" button */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">
          Copertura quote minime per periodo
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {quotaSummary.map((q) => (
            <div
              key={q.cls.id}
              className={`rounded-xl border bg-white p-4 space-y-3 ${
                q.missingAny ? 'border-amber-300' : 'border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    {q.cls.name}
                  </div>
                  <div className="text-xs text-slate-500">{q.cls.subject}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfigClassId(q.cls.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                    q.missingAny
                      ? 'bg-amber-600 text-white hover:bg-amber-700'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {q.missingAny ? 'Configura prove' : 'Modifica piano prove'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 text-xs">
                <div>
                  <div className="text-slate-500">{periodLabel(q.cls, 'trimestre')}</div>
                  <div
                    className={`mt-0.5 font-mono-tabular font-semibold ${
                      q.trimCount < q.trimMin
                        ? 'text-amber-700'
                        : 'text-slate-900'
                    }`}
                  >
                    {q.trimCount} / {q.trimMin} prove
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{periodLabel(q.cls, 'pentamestre')}</div>
                  <div
                    className={`mt-0.5 font-mono-tabular font-semibold ${
                      q.pentCount < q.pentMin
                        ? 'text-amber-700'
                        : 'text-slate-900'
                    }`}
                  >
                    {q.pentCount} / {q.pentMin} prove
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Assessments Table */}
      <section className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Calendario prove programmate
            </h2>
            <p className="text-xs text-slate-500">
              Sotto ogni verifica trovi correzione, recuperi, interrogazioni compensative
              e prove suppletive collegate.
              {openFollowUps > 0 &&
                ` ${openFollowUps} ${openFollowUps === 1 ? 'prova collegata da svolgere' : 'prove collegate da svolgere'}.`}
            </p>
          </div>
          <select
            aria-label="Filtra verifiche per classe"
            value={selectedClassFilter}
            onChange={(e) => setSelectedClassFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
          >
            <option value="ALL">Tutte le classi</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Data</th>
                <th className="px-4 py-3 font-semibold">Classe</th>
                <th className="px-4 py-3 font-semibold">Prova e argomenti</th>
                <th className="px-4 py-3 font-semibold">
                  Margine fine periodo
                </th>
                <th className="px-4 py-3 font-semibold">Stato</th>
                <th className="px-4 py-3 font-semibold text-right">Azioni</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredAssessments.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-xs text-slate-500"
                  >
                    Nessuna verifica configurata finora. Usa &ldquo;Configura
                    verifiche&rdquo; o &ldquo;Aggiungi singola&rdquo; per
                    decidere come, quando e su cosa svolgerle.
                  </td>
                </tr>
              ) : (
                filteredAssessments.map((asmt) => {
                  const cls = classMap.get(asmt.classId);
                  const leadReq = cls?.calendar.verificationLeadDays ?? 21;
                  const isBufferViolation =
                    asmt.kind === 'scritta' &&
                    asmt.daysBeforeTermEnd < leadReq &&
                    asmt.status !== 'svolta';
                  const daysFromNow = diffDays(asmt.scheduledDate, todayIso);
                  const coveredUnits = [
                    ...new Set(
                      asmt.unitIds
                        .map((uid) => unitMap.get(uid)?.title)
                        .filter((t): t is string => Boolean(t)),
                    ),
                  ];
                  const isEditing = editingAssessmentId === asmt.id;
                  const clsUnitsForEdit = visibleUnits(units)
                    .filter((u) => u.classId === asmt.classId && !u.deleted)
                    .sort((a, b) => a.order - b.order);

                  return (
                    <React.Fragment key={asmt.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono-tabular whitespace-nowrap">
                          <div className="font-semibold text-slate-900">
                            {formatItalianDate(asmt.scheduledDate)}
                          </div>
                          {asmt.status !== 'svolta' && (
                            <div className="text-slate-500">
                              {daysFromNow === 0
                                ? 'Oggi'
                                : daysFromNow > 0
                                  ? `tra ${daysFromNow} gg`
                                  : `${Math.abs(daysFromNow)} gg fa`}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">
                            {cls?.name}
                          </div>
                          <div className="text-slate-500 capitalize">
                            {periodLabel(cls, asmt.term)} · {asmt.kind}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">
                            {asmt.title}
                          </div>
                          <div className="text-[11px] font-medium text-slate-600 mt-0.5">
                            {asmt.scope === 'intermedia'
                              ? 'Verifica intermedia · argomento prosegue dopo la prova'
                              : 'Verifica conclusiva · chiude gli argomenti dopo la prova'}
                          </div>
                          {coveredUnits.length > 0 ? (
                            <div className="text-slate-600 mt-0.5">
                              Argomenti: {coveredUnits.join(' · ')}
                            </div>
                          ) : (
                            <div className="text-amber-700 mt-0.5">
                              Nessun argomento selezionato
                            </div>
                          )}
                          {asmt.rescheduleReason && (
                            <div className="text-amber-700 mt-0.5">
                              {asmt.rescheduleReason}
                            </div>
                          )}
                          {renderClashWarning(asmt)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {isBufferViolation ? (
                            <span className="inline-flex items-center gap-1 font-medium text-red-700">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span className="font-mono-tabular">
                                {asmt.daysBeforeTermEnd} gg
                              </span>{' '}
                              (sotto soglia 21 gg)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span className="font-mono-tabular">
                                {asmt.daysBeforeTermEnd} gg
                              </span>{' '}
                              prima della chiusura
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap capitalize text-slate-700">
                          {asmt.status}
                          {renderCorrectionState(asmt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-col items-stretch gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                isEditing
                                  ? setEditingAssessmentId(null)
                                  : handleStartEditAssessment(asmt)
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Modifica
                            </button>
                            {isMainAssessment(asmt) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setFollowUpFor(
                                    followUpFor?.id === asmt.id
                                      ? null
                                      : { id: asmt.id, markDone: false },
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-800 whitespace-nowrap"
                              >
                                <Link2 className="w-3.5 h-3.5" />
                                Prove collegate
                              </button>
                            )}
                            {asmt.status !== 'svolta' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    isMainAssessment(asmt)
                                      ? setFollowUpFor(
                                          followUpFor?.id === asmt.id
                                            ? null
                                            : { id: asmt.id, markDone: true },
                                        )
                                      : markChildDone(asmt)
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800 whitespace-nowrap"
                                >
                                  <ClipboardCheck className="w-3.5 h-3.5" />
                                  Segna svolta
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteAssessment(asmt.id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-red-50 hover:border-red-300 hover:text-red-700 whitespace-nowrap"
                                  aria-label={`Elimina ${asmt.title}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Elimina
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isEditing && renderEditForm(asmt)}
                      {(childrenByParent.get(asmt.id) ?? []).map((child) => {
                        const purpose = getPurpose(child);
                        const actKind = activityKindForAssessment(child);
                        const childDays = diffDays(child.scheduledDate, todayIso);
                        const beforeParent = child.scheduledDate < asmt.scheduledDate;
                        return (
                          <React.Fragment key={child.id}>
                            <tr className="bg-slate-50/50 hover:bg-slate-50">
                              <td className="py-2.5 pl-8 pr-4 font-mono-tabular whitespace-nowrap">
                                <div className="flex items-center gap-1.5 font-medium text-slate-800">
                                  <CornerDownRight className="h-3.5 w-3.5 text-slate-400" />
                                  {formatItalianDate(child.scheduledDate)}
                                </div>
                                {child.status !== 'svolta' && (
                                  <div className="pl-5 text-slate-500">
                                    {childDays === 0
                                      ? 'Oggi'
                                      : childDays > 0
                                        ? `tra ${childDays} gg`
                                        : `${Math.abs(childDays)} gg fa`}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-slate-500 capitalize">
                                {child.kind}
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${ACTIVITY_META[actKind].chip}`}
                                  >
                                    {PURPOSE_META[purpose].label}
                                  </span>
                                  <span className="font-medium text-slate-900">{child.title}</span>
                                </div>
                                <div className="mt-0.5 text-slate-600">
                                  {child.durationMinutes
                                    ? `${formatMinutes(child.durationMinutes)} dentro la lezione`
                                    : 'Intera lezione'}
                                  {child.participantsNote ? ` · ${child.participantsNote}` : ''}
                                </div>
                                {beforeParent && (
                                  <div className="mt-0.5 font-medium text-amber-700">
                                    Data precedente alla verifica di origine
                                  </div>
                                )}
                                {child.rescheduleReason && (
                                  <div className="mt-0.5 text-amber-700">{child.rescheduleReason}</div>
                                )}
                                {renderClashWarning(child)}
                              </td>
                              <td className="px-4 py-2.5 text-slate-400">—</td>
                              <td className="px-4 py-2.5 whitespace-nowrap capitalize text-slate-700">
                                {child.status}
                                {renderCorrectionState(child)}
                              </td>
                              <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      editingAssessmentId === child.id
                                        ? setEditingAssessmentId(null)
                                        : handleStartEditAssessment(child)
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    Modifica
                                  </button>
                                  {child.status !== 'svolta' && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => markChildDone(child)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800"
                                      >
                                        <ClipboardCheck className="w-3.5 h-3.5" />
                                        Svolta
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onDeleteAssessment(child.id)}
                                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:bg-red-50 hover:border-red-300 hover:text-red-700"
                                        aria-label={`Elimina ${child.title}`}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                            {editingAssessmentId === child.id && renderEditForm(child)}
                          </React.Fragment>
                        );
                      })}

                      {followUpFor?.id === asmt.id && cls && (
                        <tr className="bg-blue-50/40">
                          <td colSpan={6} className="px-4 py-4">
                            <FollowUpPanel
                              parent={asmt}
                              classRoom={cls}
                              holidays={holidays}
                              existingChildren={childrenByParent.get(asmt.id) ?? []}
                              classAssessments={assessments.filter(
                                (a) => a.classId === asmt.classId && !a.deleted,
                              )}
                              markDone={followUpFor.markDone}
                              onCancel={() => setFollowUpFor(null)}
                              onSubmit={(drafts, markDone) =>
                                handleSubmitFollowUps(asmt, drafts, markDone)
                              }
                            />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {configClass && (
        <AssessmentConfigPanel
          classRoom={configClass}
          units={units}
          existingAssessments={assessments}
          holidays={holidays}
          onClose={() => setConfigClassId(null)}
          onSaveBatch={onSaveBatchAssessments}
        />
      )}
    </div>
  );
};
