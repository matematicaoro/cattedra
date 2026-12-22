import type {
  Assessment,
  ClassRoom,
  Commitment,
  CommitmentKind,
  LessonSlot,
} from '../types/domain';
import {
  ACTIVITY_META,
  formatMinutes,
  getLessonActivities,
  getPurpose,
  PURPOSE_META,
} from './activities';

/* ------------------------------------------------------------------ */
/* Date                                                                */
/* ------------------------------------------------------------------ */

function parseIso(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}
function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}
export function addDaysIso(iso: string, days: number): string {
  const d = parseIso(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return toIso(d);
}
export function diffDaysIso(later: string, earlier: string): number {
  return Math.round((parseIso(later).getTime() - parseIso(earlier).getTime()) / 86_400_000);
}
/** Lunedì della settimana che contiene la data. */
export function mondayOf(iso: string): string {
  const d = parseIso(iso);
  const day = d.getUTCDay(); // 0 = domenica
  const delta = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + delta);
  return toIso(d);
}
/** Date da lunedì a sabato della settimana che inizia in `monday`. */
export function weekDates(monday: string): string[] {
  return Array.from({ length: 6 }, (_, i) => addDaysIso(monday, i));
}

/* ------------------------------------------------------------------ */
/* Impegni                                                             */
/* ------------------------------------------------------------------ */

export const COMMITMENT_META: Record<CommitmentKind, { label: string; chip: string; bar: string }> = {
  consiglio_classe: { label: 'Consiglio di classe', chip: 'bg-indigo-50 text-indigo-800 border-indigo-200', bar: 'bg-indigo-500' },
  collegio: { label: 'Collegio docenti', chip: 'bg-indigo-50 text-indigo-800 border-indigo-200', bar: 'bg-indigo-500' },
  dipartimento: { label: 'Dipartimento', chip: 'bg-indigo-50 text-indigo-800 border-indigo-200', bar: 'bg-indigo-400' },
  ricevimento: { label: 'Ricevimento genitori', chip: 'bg-cyan-50 text-cyan-800 border-cyan-200', bar: 'bg-cyan-500' },
  colloqui: { label: 'Colloqui generali', chip: 'bg-cyan-50 text-cyan-800 border-cyan-200', bar: 'bg-cyan-600' },
  scrutinio: { label: 'Scrutinio', chip: 'bg-red-50 text-red-800 border-red-200', bar: 'bg-red-500' },
  corso: { label: 'Corso / formazione', chip: 'bg-yellow-50 text-yellow-800 border-yellow-200', bar: 'bg-yellow-500' },
  riunione: { label: 'Riunione', chip: 'bg-slate-100 text-slate-700 border-slate-300', bar: 'bg-slate-500' },
  altro: { label: 'Altro impegno', chip: 'bg-slate-50 text-slate-700 border-slate-200', bar: 'bg-slate-400' },
};

export const COMMITMENT_KINDS = Object.keys(COMMITMENT_META) as CommitmentKind[];

export interface CommitmentOccurrence {
  commitment: Commitment;
  date: string;
}

/** Occorrenze degli impegni (anche settimanali ricorrenti) tra `from` e `to` inclusi. */
export function expandCommitments(
  commitments: Commitment[],
  from: string,
  to: string,
): CommitmentOccurrence[] {
  const out: CommitmentOccurrence[] = [];
  for (const c of commitments) {
    if (c.deleted) continue;
    if (!c.repeatWeeklyUntil || c.repeatWeeklyUntil <= c.date) {
      if (c.date >= from && c.date <= to) out.push({ commitment: c, date: c.date });
      continue;
    }
    let d = c.date;
    if (d < from) {
      const weeks = Math.ceil(diffDaysIso(from, d) / 7);
      d = addDaysIso(d, weeks * 7);
    }
    let guard = 0;
    while (d <= to && d <= c.repeatWeeklyUntil && guard < 60) {
      out.push({ commitment: c, date: d });
      d = addDaysIso(d, 7);
      guard++;
    }
  }
  return out.sort((a, b) =>
    a.date === b.date
      ? a.commitment.startTime.localeCompare(b.commitment.startTime)
      : a.date.localeCompare(b.date),
  );
}

/* ------------------------------------------------------------------ */
/* Correzioni                                                          */
/* ------------------------------------------------------------------ */

export const DEFAULT_CORRECTION_DAYS = 15;

export interface CorrectionTask {
  assessment: Assessment;
  classRoom: ClassRoom;
  dueDate: string;
  daysLeft: number;
  overdue: boolean;
}

/** Prove scritte o pratiche svolte e non ancora corrette, con la scadenza di consegna. */
export function getCorrectionTasks(
  classes: ClassRoom[],
  assessments: Assessment[],
  today: string,
): CorrectionTask[] {
  const classById = new Map(classes.filter((c) => !c.deleted).map((c) => [c.id, c]));
  const correctionDone = new Set(
    assessments
      .filter(
        (a) =>
          !a.deleted &&
          getPurpose(a) === 'correzione' &&
          a.status === 'svolta' &&
          a.parentAssessmentId,
      )
      .map((a) => a.parentAssessmentId as string),
  );
  const tasks: CorrectionTask[] = [];
  for (const a of assessments) {
    if (a.deleted || a.correctedAt || correctionDone.has(a.id)) continue;
    const purpose = getPurpose(a);
    if (purpose !== 'ordinaria' && purpose !== 'recupero' && purpose !== 'suppletiva') continue;
    if (a.kind === 'orale') continue;
    const held = a.status === 'svolta' || a.scheduledDate < today;
    if (!held) continue;
    const cls = classById.get(a.classId);
    if (!cls) continue;
    const dueDate = addDaysIso(a.scheduledDate, cls.correctionDeadlineDays ?? DEFAULT_CORRECTION_DAYS);
    const daysLeft = diffDaysIso(dueDate, today);
    tasks.push({ assessment: a, classRoom: cls, dueDate, daysLeft, overdue: daysLeft < 0 });
  }
  return tasks.sort((x, y) => x.dueDate.localeCompare(y.dueDate));
}

/* ------------------------------------------------------------------ */
/* Export calendario (.ics)                                            */
/* ------------------------------------------------------------------ */

function icsEscape(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Spezza le righe a 75 ottetti come richiesto da RFC 5545. */
function foldLine(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;
  for (const ch of line) {
    const chBytes = new TextEncoder().encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (currentBytes + chBytes > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
    }
    current += ch;
    currentBytes += chBytes;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

function icsDateTime(date: string, time: string): string {
  const [h = '08', m = '00'] = time.split(':');
  return `${date.replace(/-/g, '')}T${h.padStart(2, '0')}${m.padStart(2, '0')}00`;
}

function addMinutesToTime(time: string, minutes: number): { time: string; dayOffset: number } {
  const [h, m] = time.split(':').map((x) => Number(x) || 0);
  const total = h * 60 + m + Math.round(minutes);
  const dayOffset = Math.floor(total / 1440);
  const rem = ((total % 1440) + 1440) % 1440;
  return {
    time: `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`,
    dayOffset,
  };
}

const TZID = 'Europe/Rome';
const VTIMEZONE_ROME = [
  'BEGIN:VTIMEZONE',
  `TZID:${TZID}`,
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0200',
  'TZNAME:CEST',
  'DTSTART:19700329T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'TZNAME:CET',
  'DTSTART:19701025T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

export interface IcsOptions {
  includeLessons: boolean;
  includeCommitments: boolean;
  includeCorrections: boolean;
  /** Solo eventi da questa data in poi. */
  fromDate?: string;
}

export function buildIcsCalendar(
  data: {
    classes: ClassRoom[];
    lessons: LessonSlot[];
    assessments: Assessment[];
    commitments: Commitment[];
  },
  options: IcsOptions,
  today: string,
): string {
  const stamp = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
  const classById = new Map(data.classes.map((c) => [c.id, c]));
  const from = options.fromDate ?? '0000-01-01';
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cattedra//Agenda docente//IT',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Cattedra',
    `X-WR-TIMEZONE:${TZID}`,
    ...VTIMEZONE_ROME,
  ];
  const pushEvent = (e: {
    uid: string;
    start: string;
    end: string;
    summary: string;
    description?: string;
    location?: string;
    allDay?: boolean;
    rrule?: string;
  }) => {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${e.uid}@cattedra`);
    lines.push(`DTSTAMP:${stamp}`);
    if (e.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${e.start}`);
      lines.push(`DTEND;VALUE=DATE:${e.end}`);
    } else {
      lines.push(`DTSTART;TZID=${TZID}:${e.start}`);
      lines.push(`DTEND;TZID=${TZID}:${e.end}`);
    }
    if (e.rrule) lines.push(`RRULE:${e.rrule}`);
    lines.push(`SUMMARY:${icsEscape(e.summary)}`);
    if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
    if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
    lines.push('END:VEVENT');
  };

  if (options.includeLessons) {
    for (const l of data.lessons) {
      if (l.deleted || l.date < from) continue;
      if (l.status === 'annullata' || l.status === 'da_riprogrammare') continue;
      const cls = classById.get(l.classId);
      if (!cls || cls.deleted) continue;
      const acts = getLessonActivities(l);
      const end = addMinutesToTime(l.startTime, l.durationHours * 60);
      const highlights = acts
        .filter((a) => ACTIVITY_META[a.kind].isAssessment || a.kind === 'correzione_consegna')
        .map((a) => ACTIVITY_META[a.kind].label);
      pushEvent({
        uid: `lesson-${l.id}`,
        start: icsDateTime(l.date, l.startTime),
        end: icsDateTime(addDaysIso(l.date, end.dayOffset), end.time),
        summary: `${cls.name} · ${highlights.length > 0 ? `${highlights.join(' + ')} · ` : ''}${l.lessonTopic}`,
        description: [
          `${cls.subject} — ${l.unitTitle}`,
          '',
          ...acts.map(
            (a) =>
              `• ${ACTIVITY_META[a.kind].label} (${formatMinutes(a.minutes)})${a.description ? `: ${a.description}` : ''}`,
          ),
        ].join('\n'),
      });
    }
  }

  if (options.includeCommitments) {
    for (const c of data.commitments) {
      if (c.deleted) continue;
      const lastDate = c.repeatWeeklyUntil && c.repeatWeeklyUntil > c.date ? c.repeatWeeklyUntil : c.date;
      if (lastDate < from) continue;
      const cls = c.classId ? classById.get(c.classId) : undefined;
      const endTime = c.endTime && c.endTime > c.startTime ? c.endTime : addMinutesToTime(c.startTime, 60).time;
      pushEvent({
        uid: `commitment-${c.id}`,
        start: icsDateTime(c.date, c.startTime),
        end: icsDateTime(c.date, endTime),
        summary: `${c.title}${cls ? ` — ${cls.name}` : ''}`,
        description: [COMMITMENT_META[c.kind].label, c.notes].filter(Boolean).join('\n'),
        location: c.location,
        rrule:
          c.repeatWeeklyUntil && c.repeatWeeklyUntil > c.date
            ? `FREQ=WEEKLY;UNTIL=${c.repeatWeeklyUntil.replace(/-/g, '')}T215959Z`
            : undefined,
      });
    }
  }

  if (options.includeCorrections) {
    for (const t of getCorrectionTasks(data.classes, data.assessments, today)) {
      if (t.dueDate < from) continue;
      pushEvent({
        uid: `correction-${t.assessment.id}`,
        start: t.dueDate.replace(/-/g, ''),
        end: addDaysIso(t.dueDate, 1).replace(/-/g, ''),
        allDay: true,
        summary: `Consegna corrette: ${t.classRoom.name} — ${t.assessment.title}`,
        description: `${PURPOSE_META[getPurpose(t.assessment)].label} del ${t.assessment.scheduledDate}`,
      });
    }
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
