import React, { useMemo, useState } from 'react';
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  MapPin,
  Pencil,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatItalianDate,
  getTodayIso,
  isDateInHolidays,
} from '../engine/rescheduler';
import {
  ACTIVITY_META,
  getLessonActivities,
  lessonMinutes,
  PURPOSE_META,
  getPurpose,
} from '../engine/activities';
import {
  addDaysIso,
  buildIcsCalendar,
  COMMITMENT_KINDS,
  COMMITMENT_META,
  expandCommitments,
  getCorrectionTasks,
  mondayOf,
  weekDates,
} from '../engine/agenda';
import { ActivityStrip } from './LessonActivities';
import { CAN_DOWNLOAD } from '../config';
import type {
  Assessment,
  ClassRoom,
  Commitment,
  CommitmentKind,
  HolidayExclusion,
  LessonSlot,
} from '../types/domain';

export type CommitmentInput = Omit<Commitment, 'id' | 'updatedAt' | 'version'> & {
  id?: string;
};

interface AgendaViewProps {
  classes: ClassRoom[];
  lessons: LessonSlot[];
  assessments: Assessment[];
  commitments: Commitment[];
  holidays: HolidayExclusion[];
  onSaveCommitment: (input: CommitmentInput) => Promise<void>;
  onDeleteCommitment: (id: string) => Promise<void>;
  onSetCorrected: (assessmentId: string, corrected: boolean) => Promise<void>;
  onOpenClassCalendar: (classId: string) => void;
}

const WEEKDAY_NAMES = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const CLASS_DOTS = ['bg-blue-600', 'bg-emerald-600', 'bg-amber-500', 'bg-fuchsia-600', 'bg-cyan-600', 'bg-rose-600', 'bg-lime-600', 'bg-violet-600'];

function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function emptyForm(date: string): CommitmentInput {
  return {
    title: '',
    kind: 'consiglio_classe',
    date,
    startTime: '15:00',
    endTime: '16:00',
    classId: null,
    location: '',
    notes: '',
    repeatWeeklyUntil: undefined,
  };
}

export const AgendaView: React.FC<AgendaViewProps> = ({
  classes,
  lessons,
  assessments,
  commitments,
  holidays,
  onSaveCommitment,
  onDeleteCommitment,
  onSetCorrected,
  onOpenClassCalendar,
}) => {
  const today = getTodayIso();
  const [weekStart, setWeekStart] = useState(() => mondayOf(today));
  const [form, setForm] = useState<CommitmentInput | null>(null);
  const [repeat, setRepeat] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportOpts, setExportOpts] = useState({
    includeLessons: true,
    includeCommitments: true,
    includeCorrections: true,
    fromDate: today,
  });

  const days = useMemo(() => weekDates(weekStart), [weekStart]);
  const weekEnd = days[days.length - 1];
  const activeClasses = useMemo(() => classes.filter((c) => !c.deleted), [classes]);
  const classById = useMemo(() => new Map(activeClasses.map((c) => [c.id, c])), [activeClasses]);
  const classDot = useMemo(
    () => new Map(activeClasses.map((c, i) => [c.id, CLASS_DOTS[i % CLASS_DOTS.length]])),
    [activeClasses],
  );

  const correctionTasks = useMemo(
    () => getCorrectionTasks(activeClasses, assessments, today),
    [activeClasses, assessments, today],
  );

  const weekLessons = useMemo(() => {
    const map = new Map<string, LessonSlot[]>();
    for (const l of lessons) {
      if (l.deleted || l.date < weekStart || l.date > weekEnd) continue;
      if (!classById.has(l.classId)) continue;
      const list = map.get(l.date) ?? [];
      list.push(l);
      map.set(l.date, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return map;
  }, [lessons, weekStart, weekEnd, classById]);

  const weekCommitments = useMemo(() => {
    const map = new Map<string, Commitment[]>();
    for (const occ of expandCommitments(commitments, weekStart, weekEnd)) {
      const list = map.get(occ.date) ?? [];
      list.push(occ.commitment);
      map.set(occ.date, list);
    }
    return map;
  }, [commitments, weekStart, weekEnd]);

  const dueByDate = useMemo(() => {
    const map = new Map<string, typeof correctionTasks>();
    for (const t of correctionTasks) {
      const list = map.get(t.dueDate) ?? [];
      list.push(t);
      map.set(t.dueDate, list);
    }
    return map;
  }, [correctionTasks]);

  const weekLabel = `${shortDate(weekStart)} – ${shortDate(weekEnd)} ${weekEnd.slice(0, 4)}`;

  const openNewCommitment = (date?: string) => {
    setFormError(null);
    setRepeat(false);
    setForm(emptyForm(date ?? (today >= weekStart && today <= weekEnd ? today : weekStart)));
  };

  const openEditCommitment = (c: Commitment) => {
    setFormError(null);
    setRepeat(Boolean(c.repeatWeeklyUntil));
    setForm({
      id: c.id,
      title: c.title,
      kind: c.kind,
      date: c.date,
      startTime: c.startTime,
      endTime: c.endTime,
      classId: c.classId ?? null,
      location: c.location ?? '',
      notes: c.notes ?? '',
      repeatWeeklyUntil: c.repeatWeeklyUntil,
    });
  };

  const handleSave = async () => {
    if (!form) return;
    setFormError(null);
    const title = form.title.trim() || COMMITMENT_META[form.kind].label;
    if (!form.date) return setFormError('Scegli la data.');
    if (!form.startTime) return setFormError("Indica l'ora di inizio.");
    if (form.endTime && form.endTime <= form.startTime) {
      return setFormError("L'ora di fine deve essere dopo quella di inizio.");
    }
    if (repeat && (!form.repeatWeeklyUntil || form.repeatWeeklyUntil <= form.date)) {
      return setFormError('Indica fino a quando si ripete (dopo la prima data).');
    }
    setSaving(true);
    try {
      await onSaveCommitment({
        ...form,
        title,
        repeatWeeklyUntil: repeat ? form.repeatWeeklyUntil : undefined,
      });
      setForm(null);
      if (form.date < weekStart || form.date > weekEnd) setWeekStart(mondayOf(form.date));
    } finally {
      setSaving(false);
    }
  };

  const [copyMsg, setCopyMsg] = useState<string | null>(null);

  const handleCopyIcs = async () => {
    const ics = buildIcsCalendar(
      { classes: activeClasses, lessons, assessments, commitments },
      exportOpts,
      today,
    );
    try {
      await navigator.clipboard.writeText(ics);
      setCopyMsg(
        'Copiato. Incollalo in un file di testo, salvalo con estensione .ics e importalo nel tuo calendario.',
      );
    } catch {
      setCopyMsg('Il browser non ha permesso di copiare. Usa la versione installata per scaricare il file.');
    }
  };

  const handleExport = () => {
    const ics = buildIcsCalendar(
      { classes: activeClasses, lessons, assessments, commitments },
      exportOpts,
      today,
    );
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cattedra-agenda-${today}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportOpen(false);
  };

  const yearBounds = useMemo(() => {
    const starts = activeClasses.map((c) => c.calendar.schoolYearStart).sort();
    const ends = activeClasses.map((c) => c.calendar.pentamestreEnd).sort();
    return { min: starts[0], max: ends[ends.length - 1] };
  }, [activeClasses]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Agenda</h1>
          <p className="mt-1 text-sm text-slate-600">
            Lezioni di tutte le classi, impegni e scadenze di correzione in un&apos;unica
            settimana.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openNewCommitment()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800"
          >
            <CalendarPlus className="h-4 w-4" />
            Nuovo impegno
          </button>
          <button
            type="button"
            onClick={() => setExportOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            Esporta calendario
          </button>
        </div>
      </div>

      {exportOpen && (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Esporta in Google Calendar, Outlook o iPhone</h2>
              <p className="text-xs text-slate-600">
                Scarica un file .ics e importalo nel tuo calendario. È una copia: se il piano
                cambia, esporta di nuovo.
              </p>
            </div>
            <button type="button" aria-label="Chiudi" onClick={() => setExportOpen(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-4 text-xs">
            {(
              [
                ['includeLessons', 'Lezioni (con le attività)'],
                ['includeCommitments', 'Impegni'],
                ['includeCorrections', 'Scadenze di correzione'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="inline-flex items-center gap-2 text-slate-800">
                <input
                  type="checkbox"
                  checked={exportOpts[key]}
                  onChange={(e) => setExportOpts((o) => ({ ...o, [key]: e.target.checked }))}
                  className="rounded border-slate-300 text-blue-700"
                />
                {label}
              </label>
            ))}
            <label className="block">
              <span className="mb-1 block font-medium text-slate-700">Dal giorno</span>
              <input
                type="date"
                value={exportOpts.fromDate}
                onChange={(e) => setExportOpts((o) => ({ ...o, fromDate: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-tabular"
              />
            </label>
            {!CAN_DOWNLOAD && (
              <button
                type="button"
                onClick={handleCopyIcs}
                disabled={!exportOpts.includeLessons && !exportOpts.includeCommitments && !exportOpts.includeCorrections}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                Copia contenuto .ics
              </button>
            )}
            <button
              type="button"
              hidden={!CAN_DOWNLOAD}
              onClick={handleExport}
              disabled={!exportOpts.includeLessons && !exportOpts.includeCommitments && !exportOpts.includeCorrections}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Scarica .ics
            </button>
          </div>
          {!CAN_DOWNLOAD && (
            <p className="text-[11px] text-slate-500">
              Nella versione di prova online il browser blocca il download diretto: copia il
              contenuto e salvalo come file .ics, oppure usa la versione installata.
            </p>
          )}
          {copyMsg && <p className="text-xs font-medium text-emerald-700">{copyMsg}</p>}
        </section>
      )}

      {form && (
        <section className="space-y-3 rounded-xl border border-blue-200 bg-white p-4">
          <div className="flex items-start justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              {form.id ? 'Modifica impegno' : 'Nuovo impegno'}
            </h2>
            <button type="button" aria-label="Chiudi" onClick={() => setForm(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="mb-1 block font-medium text-slate-700">Tipo</span>
              <select
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value as CommitmentKind })}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                {COMMITMENT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {COMMITMENT_META[k].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block lg:col-span-2">
              <span className="mb-1 block font-medium text-slate-700">Titolo</span>
              <input
                type="text"
                value={form.title}
                placeholder={COMMITMENT_META[form.kind].label}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-medium text-slate-700">Classe (facoltativa)</span>
              <select
                value={form.classId ?? ''}
                onChange={(e) => setForm({ ...form, classId: e.target.value || null })}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="">Nessuna</option>
                {activeClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block font-medium text-slate-700">Data</span>
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-tabular"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block font-medium text-slate-700">Dalle</span>
                <input
                  type="time"
                  value={form.startTime}
                  onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-mono-tabular"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-medium text-slate-700">Alle</span>
                <input
                  type="time"
                  value={form.endTime}
                  onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-mono-tabular"
                />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block font-medium text-slate-700">Luogo</span>
              <input
                type="text"
                value={form.location ?? ''}
                placeholder="es. Aula magna, Meet"
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </label>
            <div className="block">
              <label className="mb-1 inline-flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={repeat}
                  onChange={(e) => setRepeat(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                Ogni settimana fino al
              </label>
              <input
                type="date"
                disabled={!repeat}
                value={form.repeatWeeklyUntil ?? ''}
                min={form.date}
                onChange={(e) => setForm({ ...form, repeatWeeklyUntil: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono-tabular disabled:bg-slate-50 disabled:text-slate-400"
              />
            </div>
            <label className="block sm:col-span-2 lg:col-span-4">
              <span className="mb-1 block font-medium text-slate-700">Note</span>
              <input
                type="text"
                value={form.notes ?? ''}
                placeholder="es. portare il verbale, preparare la relazione di classe"
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
            </label>
          </div>
          {formError && <p className="text-xs font-medium text-red-700">{formError}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {form.id && (
              <button
                type="button"
                onClick={async () => {
                  await onDeleteCommitment(form.id!);
                  setForm(null);
                }}
                className="mr-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Elimina{form.repeatWeeklyUntil ? ' (tutte le ripetizioni)' : ''}
              </button>
            )}
            <button type="button" onClick={() => setForm(null)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50">
              Annulla
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              Salva impegno
            </button>
          </div>
        </section>
      )}

      {correctionTasks.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-900">
            Da correggere ({correctionTasks.length})
          </h2>
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {correctionTasks.map((t) => (
              <div key={t.assessment.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-block h-2 w-2 rounded-full ${classDot.get(t.classRoom.id)}`} aria-hidden="true" />
                    <span className="font-semibold text-slate-900">{t.classRoom.name}</span>
                    <span className="text-slate-700">{t.assessment.title}</span>
                    {getPurpose(t.assessment) !== 'ordinaria' && (
                      <span className="text-slate-500">({PURPOSE_META[getPurpose(t.assessment)].label})</span>
                    )}
                  </div>
                  <div className="mt-0.5 text-slate-500">
                    Svolta il {formatItalianDate(t.assessment.scheduledDate)} · consegna entro{' '}
                    <span className={t.overdue ? 'font-semibold text-red-700' : t.daysLeft <= 3 ? 'font-semibold text-amber-700' : 'text-slate-700'}>
                      {formatItalianDate(t.dueDate)}
                      {t.overdue
                        ? ` (in ritardo di ${-t.daysLeft} gg)`
                        : t.daysLeft === 0
                          ? ' (oggi)'
                          : ` (tra ${t.daysLeft} gg)`}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSetCorrected(t.assessment.id, true)}
                  className="inline-flex shrink-0 items-center gap-1 self-start rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 sm:self-auto"
                >
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  Corrette
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-mono-tabular text-sm font-semibold text-slate-900">{weekLabel}</h2>
          <div className="inline-flex items-center gap-1">
            <button type="button" aria-label="Settimana precedente" onClick={() => setWeekStart(addDaysIso(weekStart, -7))} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setWeekStart(mondayOf(today))} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
              Questa settimana
            </button>
            <button type="button" aria-label="Settimana successiva" onClick={() => setWeekStart(addDaysIso(weekStart, 7))} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50">
              <ChevronRight className="h-4 w-4" />
            </button>
            <input
              type="date"
              aria-label="Vai alla settimana"
              value={weekStart}
              min={yearBounds.min}
              max={yearBounds.max}
              onChange={(e) => e.target.value && setWeekStart(mondayOf(e.target.value))}
              className="ml-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-mono-tabular"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
          {activeClasses.map((c) => (
            <span key={c.id} className="inline-flex items-center gap-1.5">
              <span className={`inline-block h-2 w-2 rounded-full ${classDot.get(c.id)}`} />
              {c.name}
            </span>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          {days.map((date, idx) => {
            const dayLessons = weekLessons.get(date) ?? [];
            const dayCommitments = weekCommitments.get(date) ?? [];
            const dayDue = dueByDate.get(date) ?? [];
            const isToday = date === today;
            const holiday = activeClasses.length > 0 ? isDateInHolidays(date, 'ALL', holidays) : null;
            const lessonHours = dayLessons
              .filter((l) => l.status !== 'da_riprogrammare' && l.status !== 'annullata')
              .reduce((s, l) => s + l.durationHours, 0);
            type Item =
              | { type: 'lesson'; time: string; lesson: LessonSlot }
              | { type: 'commitment'; time: string; commitment: Commitment };
            const items: Item[] = [
              ...dayLessons.map((lesson) => ({ type: 'lesson' as const, time: lesson.startTime, lesson })),
              ...dayCommitments.map((commitment) => ({ type: 'commitment' as const, time: commitment.startTime, commitment })),
            ].sort((a, b) => a.time.localeCompare(b.time));

            return (
              <div
                key={date}
                className={`flex min-h-[10rem] flex-col rounded-xl border bg-white ${isToday ? 'border-blue-400 ring-1 ring-blue-200' : 'border-slate-200'}`}
              >
                <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
                  <div className={`text-xs font-semibold ${isToday ? 'text-blue-800' : 'text-slate-900'}`}>
                    {WEEKDAY_NAMES[idx]} <span className="font-mono-tabular">{shortDate(date)}</span>
                    {isToday && <span className="ml-1.5 font-medium text-blue-700">· oggi</span>}
                  </div>
                  <div className="flex items-center gap-1">
                    {lessonHours > 0 && (
                      <span className="font-mono-tabular text-[11px] text-slate-500">{lessonHours}h</span>
                    )}
                    <button
                      type="button"
                      aria-label={`Nuovo impegno il ${formatItalianDate(date)}`}
                      onClick={() => openNewCommitment(date)}
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-blue-700"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 space-y-2 p-2.5">
                  {holiday && (
                    <div className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-600">
                      Sospensione: {holiday.reason}
                    </div>
                  )}
                  {dayDue.map((t) => (
                    <div key={t.assessment.id} className={`rounded-md border px-2 py-1 text-[11px] ${t.overdue ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
                      <span className="font-semibold">Consegna corrette</span> · {t.classRoom.name} — {t.assessment.title}
                    </div>
                  ))}
                  {items.length === 0 && dayDue.length === 0 && !holiday && (
                    <div className="py-4 text-center text-[11px] text-slate-400">Nessun impegno</div>
                  )}
                  {items.map((item) => {
                    if (item.type === 'lesson') {
                      const l = item.lesson;
                      const cls = classById.get(l.classId);
                      const acts = getLessonActivities(l);
                      const marks = acts.filter((a) => ACTIVITY_META[a.kind].isAssessment || a.kind === 'correzione_consegna');
                      const skipped = l.status === 'da_riprogrammare' || l.status === 'annullata';
                      return (
                        <button
                          type="button"
                          key={l.id}
                          onClick={() => onOpenClassCalendar(l.classId)}
                          className={`block w-full rounded-lg border border-slate-200 p-2 text-left hover:border-blue-300 hover:bg-blue-50/40 ${skipped ? 'opacity-50' : ''}`}
                        >
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                            <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${classDot.get(l.classId)}`} />
                            <span className="font-mono-tabular">{l.startTime}</span>
                            <span>·</span>
                            <span className="truncate font-semibold text-slate-800">{cls?.name}</span>
                            <span className="ml-auto font-mono-tabular">{l.durationHours}h</span>
                          </div>
                          <div className="mt-1 line-clamp-2 text-xs font-medium text-slate-900">{l.lessonTopic}</div>
                          {marks.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {marks.map((a) => (
                                <span key={a.id} className={`rounded border px-1 py-px text-[10px] font-semibold ${ACTIVITY_META[a.kind].chip}`}>
                                  {ACTIVITY_META[a.kind].label}
                                </span>
                              ))}
                            </div>
                          )}
                          <ActivityStrip activities={acts} totalMinutes={lessonMinutes(l)} className="mt-1.5 h-1.5" />
                          {l.status === 'svolta' && <div className="mt-1 text-[10px] font-medium text-emerald-700">Svolta</div>}
                          {skipped && <div className="mt-1 text-[10px] font-medium text-red-700">Non svolta</div>}
                        </button>
                      );
                    }
                    const c = item.commitment;
                    const meta = COMMITMENT_META[c.kind];
                    const cls = c.classId ? classById.get(c.classId) : undefined;
                    return (
                      <div key={`${c.id}-${date}`} className="group rounded-lg border border-slate-200 bg-slate-50/60 p-2">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                          <span className={`inline-block h-2 w-2 shrink-0 rounded-sm ${meta.bar}`} />
                          <span className="font-mono-tabular">
                            {c.startTime}
                            {c.endTime ? `–${c.endTime}` : ''}
                          </span>
                          {c.repeatWeeklyUntil && <Repeat className="h-3 w-3" aria-label="Si ripete ogni settimana" />}
                          <button
                            type="button"
                            aria-label={`Modifica ${c.title}`}
                            onClick={() => openEditCommitment(c)}
                            className="ml-auto rounded p-0.5 text-slate-400 hover:bg-white hover:text-blue-700"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        </div>
                        <div className="mt-1 text-xs font-medium text-slate-900">{c.title}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                          {c.title.trim().toLowerCase() !== meta.label.toLowerCase() && (
                            <span className={`rounded border px-1 py-px text-[10px] font-semibold ${meta.chip}`}>{meta.label}</span>
                          )}
                          {cls && <span className="text-[10px] text-slate-600">{cls.name}</span>}
                        </div>
                        {c.location && (
                          <div className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-500">
                            <MapPin className="h-3 w-3" />
                            {c.location}
                          </div>
                        )}
                        {c.notes && <div className="mt-0.5 text-[10px] text-slate-500">{c.notes}</div>}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
