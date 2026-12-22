import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  diffDays,
  formatItalianDate,
  getAvailableAssessmentDates,
  suggestAssessmentDatesForTerm,
} from '../engine/rescheduler';
import { isMainAssessment } from '../engine/activities';
import { periodLabel } from '../engine/periods';
import { familySelected, toggleUnitFamily, visibleUnits } from '../engine/unitFamily';
import type { AssessmentDraftInput } from '../hooks/useTeacherWorkspace';
import type {
  Assessment,
  AssessmentKind,
  AssessmentScope,
  ClassRoom,
  DidacticUnit,
  HolidayExclusion,
  TermType,
} from '../types/domain';

interface ConfigRow {
  localKey: string;
  id?: string;
  term: TermType;
  title: string;
  kind: AssessmentKind;
  scope: AssessmentScope;
  scheduledDate: string;
  unitIds: string[];
  lockedCompleted?: boolean;
}

interface AssessmentConfigPanelProps {
  classRoom: ClassRoom;
  units: DidacticUnit[];
  existingAssessments: Assessment[];
  holidays: HolidayExclusion[];
  onClose: () => void;
  onSaveBatch: (
    classId: string,
    drafts: AssessmentDraftInput[],
    deleteIds?: string[],
  ) => Promise<void>;
}

function buildInitialRows(
  classRoom: ClassRoom,
  existingAssessments: Assessment[],
): ConfigRow[] {
  const active = existingAssessments
    .filter((a) => a.classId === classRoom.id && !a.deleted && isMainAssessment(a))
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));

  const buildForTerm = (term: TermType, minCount: number): ConfigRow[] => {
    const existingForTerm = active.filter((a) => a.term === term);
    const rows: ConfigRow[] = existingForTerm.map((a) => ({
      localKey: a.id,
      id: a.id,
      term,
      title: a.title,
      kind: a.kind,
      scope: a.scope ?? 'conclusiva',
      scheduledDate: a.scheduledDate,
      unitIds: [...a.unitIds],
      lockedCompleted: a.status === 'svolta',
    }));

    const missing = Math.max(0, minCount - rows.length);
    for (let i = 0; i < missing; i++) {
      const num = rows.length + 1;
      rows.push({
        localKey: `draft-${term}-${num}-${Math.random().toString(36).slice(2, 6)}`,
        term,
        title: `Verifica ${num} (${periodLabel(classRoom, term)})`,
        kind: 'scritta',
        scope: 'conclusiva',
        scheduledDate: '',
        unitIds: [],
      });
    }
    return rows;
  };

  return [
    ...buildForTerm('trimestre', classRoom.minVerificheTrimestre),
    ...buildForTerm('pentamestre', classRoom.minVerifichePentamestre),
  ];
}

export const AssessmentConfigPanel: React.FC<AssessmentConfigPanelProps> = ({
  classRoom,
  units,
  existingAssessments,
  holidays,
  onClose,
  onSaveBatch,
}) => {
  const classUnits = useMemo(
    () =>
      units
        .filter((u) => u.classId === classRoom.id && !u.deleted)
        .sort((a, b) => a.order - b.order),
    [classRoom.id, units],
  );

  const [rows, setRows] = useState<ConfigRow[]>(() =>
    buildInitialRows(classRoom, existingAssessments),
  );
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const availableTrimSlots = useMemo(
    () => getAvailableAssessmentDates(classRoom, holidays, 'trimestre'),
    [classRoom, holidays],
  );
  const availablePentSlots = useMemo(
    () => getAvailableAssessmentDates(classRoom, holidays, 'pentamestre'),
    [classRoom, holidays],
  );

  const unitMap = useMemo(
    () => new Map(classUnits.map((u) => [u.id, u])),
    [classUnits],
  );

  const leadDays = classRoom.calendar.verificationLeadDays || 21;

  const updateRow = (localKey: string, patch: Partial<ConfigRow>) => {
    setErrorMsg(null);
    setRows((prev) =>
      prev.map((r) => (r.localKey === localKey ? { ...r, ...patch } : r)),
    );
  };

  const toggleUnitInRow = (localKey: string, unitId: string) => {
    setErrorMsg(null);
    setRows((prev) =>
      prev.map((r) => {
        if (r.localKey !== localKey) return r;
        const nextUnitIds = toggleUnitFamily(r.unitIds, unitId, units);

        // If title is still the generic placeholder, enrich it subtly with selected unit titles
        const isGeneric = /^Verifica \d+ \((Trimestre|Pentamestre|[12]° quadrimestre)\)$/.test(
          r.title.trim(),
        );
        let nextTitle = r.title;
        if (isGeneric && nextUnitIds.length > 0) {
          const names = [
            ...new Set(
              nextUnitIds
                .map((id) => unitMap.get(id)?.title)
                .filter((t): t is string => Boolean(t)),
            ),
          ];
          if (names.length > 0) {
            const kindLabel =
              r.kind === 'orale'
                ? 'Orale'
                : r.kind === 'pratica'
                  ? 'Pratica'
                  : 'Scritta';
            nextTitle = `${kindLabel}: ${names.join(' + ')}`.slice(0, 72);
          }
        }
        return { ...r, unitIds: nextUnitIds, title: nextTitle };
      }),
    );
  };

  const handleAddRow = (term: TermType) => {
    setErrorMsg(null);
    const termCount = rows.filter((r) => r.term === term).length + 1;
    setRows((prev) => [
      ...prev,
      {
        localKey: `draft-${term}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        term,
        title: `Verifica ${termCount} (${periodLabel(classRoom, term)})`,
        kind: 'scritta',
        scope: 'conclusiva',
        scheduledDate: '',
        unitIds: [],
      },
    ]);
  };

  const handleRemoveRow = (row: ConfigRow) => {
    setErrorMsg(null);
    if (row.id) {
      setDeletedIds((prev) => [...prev, row.id!]);
    }
    setRows((prev) => prev.filter((r) => r.localKey !== row.localKey));
  };

  const handleSuggestDates = (term: TermType) => {
    setErrorMsg(null);
    const termRows = rows.filter((r) => r.term === term && !r.lockedCompleted);
    const missingRows = termRows.filter((r) => !r.scheduledDate);
    if (missingRows.length === 0) return;

    const alreadyUsed = rows
      .filter((r) => r.term === term && r.scheduledDate)
      .map((r) => r.scheduledDate);
    const suggested = suggestAssessmentDatesForTerm(
      classRoom,
      holidays,
      term,
      missingRows.length,
      alreadyUsed,
    );

    const dateByKey = new Map<string, string>();
    missingRows.forEach((r, idx) => {
      if (suggested[idx]) {
        dateByKey.set(r.localKey, suggested[idx]);
      }
    });

    setRows((prev) =>
      prev.map((r) =>
        dateByKey.has(r.localKey)
          ? { ...r, scheduledDate: dateByKey.get(r.localKey)! }
          : r,
      ),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const editableRows = rows.filter((r) => !r.lockedCompleted);
    for (const r of editableRows) {
      if (!r.title.trim()) {
        setErrorMsg('Inserisci un titolo per ogni verifica configurata.');
        return;
      }
      if (!r.scheduledDate) {
        setErrorMsg(
          `Scegli quando svolgere "${r.title}" (seleziona una data oppure rimuovi la riga se non vuoi pianificarla ora).`,
        );
        return;
      }
      if (classUnits.length > 0 && r.unitIds.length === 0) {
        setErrorMsg(
          `Seleziona su cosa verte "${r.title}" (almeno un argomento o unità didattica).`,
        );
        return;
      }
    }

    setSaving(true);
    try {
      const drafts: AssessmentDraftInput[] = editableRows.map((r) => ({
        id: r.id,
        title: r.title.trim(),
        term: r.term,
        kind: r.kind,
        scope: r.scope,
        scheduledDate: r.scheduledDate,
        unitIds: r.unitIds,
      }));
      await onSaveBatch(classRoom.id, drafts, deletedIds);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossibile salvare la configurazione delle verifiche.',
      );
    } finally {
      setSaving(false);
    }
  };

  const renderTermSection = (term: TermType, label: string, minCount: number) => {
    const termRows = rows.filter((r) => r.term === term);
    const availableSlots =
      term === 'trimestre' ? availableTrimSlots : availablePentSlots;
    const termEnd =
      term === 'trimestre'
        ? classRoom.calendar.trimestreEnd
        : classRoom.calendar.pentamestreEnd;
    const hasEmptyDates = termRows.some(
      (r) => !r.lockedCompleted && !r.scheduledDate,
    );

    // Put this term's units first, then any other units of the class
    const shownUnits = visibleUnits(classUnits);
    const orderedUnits = [
      ...shownUnits.filter((u) => u.term === term || classUnits.some((c) => c.continuationOf === u.id && c.term === term)),
      ...shownUnits.filter((u) => u.term !== term && !classUnits.some((c) => c.continuationOf === u.id && c.term === term)),
    ];

    return (
      <section className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {label} ·{' '}
              <span className="font-mono-tabular text-slate-600">
                {termRows.length} / {minCount} minime previste
              </span>
            </h3>
            <p className="text-xs text-slate-500">
              Chiusura periodo: {formatItalianDate(termEnd)} (prove scritte
              consigliate almeno {leadDays} giorni prima)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasEmptyDates && availableSlots.length > 0 && (
              <button
                type="button"
                onClick={() => handleSuggestDates(term)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Proponi date valide
              </button>
            )}
            <button
              type="button"
              onClick={() => handleAddRow(term)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Aggiungi verifica
            </button>
          </div>
        </div>

        {termRows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500">
            Nessuna verifica in elenco per il {label}. Premi &ldquo;Aggiungi
            verifica&rdquo; per impostarne una.
          </div>
        ) : (
          <div className="space-y-3">
            {termRows.map((row, idx) => {
              const daysLeft = row.scheduledDate
                ? diffDays(termEnd, row.scheduledDate)
                : null;
              const isWrittenUnderLead =
                row.kind === 'scritta' &&
                daysLeft !== null &&
                daysLeft < leadDays;

              return (
                <div
                  key={row.localKey}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      Verifica #{idx + 1} · {label}
                    </span>
                    {row.lockedCompleted ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Già svolta
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(row)}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-500 hover:bg-red-50 hover:text-red-700 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Rimuovi
                      </button>
                    )}
                  </div>

                  {/* Step 1 & 2: COME & QUANDO */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        1. Come (modalità)
                      </label>
                      <select
                        disabled={row.lockedCompleted}
                        value={row.kind}
                        onChange={(e) =>
                          updateRow(row.localKey, {
                            kind: e.target.value as AssessmentKind,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 disabled:opacity-60"
                      >
                        <option value="scritta">Prova scritta</option>
                        <option value="orale">Interrogazione orale</option>
                        <option value="pratica">Prova pratica / lab.</option>
                      </select>
                    </div>

                    <div className="sm:col-span-4">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Titolo della verifica
                      </label>
                      <input
                        type="text"
                        disabled={row.lockedCompleted}
                        value={row.title}
                        onChange={(e) =>
                          updateRow(row.localKey, { title: e.target.value })
                        }
                        placeholder="Es. Verifica scritta su Algebra"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 disabled:opacity-60"
                      />
                    </div>

                    <div className="sm:col-span-5">
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        2. Quando (data della lezione)
                      </label>
                      <div className="flex flex-col gap-1.5 sm:flex-row">
                        <input
                          type="date"
                          disabled={row.lockedCompleted}
                          value={row.scheduledDate}
                          onChange={(e) =>
                            updateRow(row.localKey, {
                              scheduledDate: e.target.value,
                            })
                          }
                          className="w-full sm:w-40 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-tabular text-slate-900 disabled:opacity-60"
                        />
                        {!row.lockedCompleted && availableSlots.length > 0 && (
                          <select
                            aria-label={`Scegli giorno di lezione per ${row.title}`}
                            value={
                              availableSlots.some(
                                (s) => s.date === row.scheduledDate,
                              )
                                ? row.scheduledDate
                                : ''
                            }
                            onChange={(e) => {
                              if (e.target.value) {
                                updateRow(row.localKey, {
                                  scheduledDate: e.target.value,
                                });
                              }
                            }}
                            className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700"
                          >
                            <option value="">Scegli giorno in orario...</option>
                            {availableSlots.map((slot) => (
                              <option key={slot.date} value={slot.date}>
                                {formatItalianDate(slot.date)} ({slot.hours}h ·{' '}
                                {slot.daysBeforeTermEnd} gg dalla fine)
                                {!slot.respectsLeadBuffer ? ' ⚠ <21 gg' : ''}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      {daysLeft !== null && (
                        <div
                          className={`mt-1 text-[11px] flex items-center gap-1 ${
                            (term === 'trimestre' &&
                              row.scheduledDate >
                                classRoom.calendar.trimestreEnd) ||
                            (term === 'pentamestre' &&
                              row.scheduledDate <
                                classRoom.calendar.pentamestreStart) ||
                            isWrittenUnderLead
                              ? 'text-amber-700 font-medium'
                              : 'text-emerald-700'
                          }`}
                        >
                          {term === 'trimestre' &&
                          row.scheduledDate > classRoom.calendar.trimestreEnd ? (
                            <>
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>
                                Data successiva al periodo: verrà associata a
                                &ldquo;{periodLabel(classRoom, 'pentamestre')}&rdquo; al salvataggio.
                              </span>
                            </>
                          ) : term === 'pentamestre' &&
                            row.scheduledDate <
                              classRoom.calendar.pentamestreStart ? (
                            <>
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>
                                Data nel primo periodo: verrà associata a
                                &ldquo;{periodLabel(classRoom, 'trimestre')}&rdquo; al salvataggio.
                              </span>
                            </>
                          ) : isWrittenUnderLead ? (
                            <>
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>
                                Margine di {daysLeft} gg dalla chiusura del{' '}
                                {label} (sotto i {leadDays} gg consigliati)
                              </span>
                            </>
                          ) : (
                            <>
                              <Calendar className="w-3 h-3 shrink-0" />
                              <span>
                                {daysLeft} gg prima della fine del {label}
                              </span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Step 2b: CONCLUSIVA vs INTERMEDIA */}
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Ruolo della verifica nel programma
                    </label>
                    <select
                      disabled={row.lockedCompleted}
                      value={row.scope}
                      onChange={(e) =>
                        updateRow(row.localKey, {
                          scope: e.target.value as AssessmentScope,
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 disabled:opacity-60"
                    >
                      <option value="conclusiva">
                        Conclusiva — chiude gli argomenti selezionati (le lezioni successive passano al modulo nuovo)
                      </option>
                      <option value="intermedia">
                        Intermedia — prova di controllo in itinere (l&apos;argomento prosegue anche dopo)
                      </option>
                    </select>
                  </div>

                  {/* Step 3: SU COSA */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-semibold text-slate-700">
                        3. Su cosa (seleziona le unità/argomenti inclusi)
                      </span>
                      <span className="text-[11px] text-slate-500 font-mono-tabular">
                        {row.unitIds.length} selezionat
                        {row.unitIds.length === 1 ? 'a' : 'e'}
                      </span>
                    </div>

                    {orderedUnits.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Nessuna unità didattica caricata per questa classe. Puoi
                        comunque salvare la verifica e associare gli argomenti in
                        seguito.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {orderedUnits.map((u) => {
                          const checked = familySelected(row.unitIds, u.id, units);
                          return (
                            <label
                              key={u.id}
                              className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                                checked
                                  ? 'border-blue-600 bg-blue-50/70 text-slate-900'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              } ${row.lockedCompleted ? 'opacity-70 cursor-default' : ''}`}
                            >
                              <input
                                type="checkbox"
                                disabled={row.lockedCompleted}
                                checked={checked}
                                onChange={() => toggleUnitInRow(row.localKey, u.id)}
                                className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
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
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="assessment-config-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="flex items-start gap-3">
            <ClipboardList className="w-5 h-5 text-blue-700 mt-0.5 shrink-0" />
            <div>
              <h2
                id="assessment-config-title"
                className="text-base font-semibold text-slate-900"
              >
                Configura verifiche — {classRoom.name} ({classRoom.subject})
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Decidi per ciascuna prova <strong>come</strong> svolgerla
                (scritta, orale, pratica), <strong>quando</strong> fissarla e{' '}
                <strong>su cosa</strong> verte, senza accorpamenti automatici.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Chiudi configurazione verifiche"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col min-h-0">
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
            {errorMsg && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-red-700" />
                <span>{errorMsg}</span>
              </div>
            )}

            {renderTermSection(
              'trimestre',
              periodLabel(classRoom, 'trimestre'),
              classRoom.minVerificheTrimestre,
            )}
            {renderTermSection(
              'pentamestre',
              periodLabel(classRoom, 'pentamestre'),
              classRoom.minVerifichePentamestre,
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4 rounded-b-2xl">
            <span className="text-xs text-slate-500">
              Puoi modificare o aggiungere altre verifiche in qualsiasi momento
              dalla scheda Verifiche.
            </span>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                Rimanda
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
              >
                {saving
                  ? 'Salvataggio calendario...'
                  : 'Conferma e aggiorna calendario'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
