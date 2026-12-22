import { buildInitialSeedWorkspace } from '../src/db/seedData';
import { replanClassSchedule } from '../src/engine/rescheduler';
import { getLessonActivities, totalActivityMinutes, lessonMinutes } from '../src/engine/activities';
import { buildIcsCalendar, expandCommitments, getCorrectionTasks, mondayOf } from '../src/engine/agenda';
import { periodLabel } from '../src/engine/periods';
import type { Assessment, ClassRoom, Commitment } from '../src/types/domain';

let fails = 0;
const check = (cond: boolean, msg: string) => { console.log((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) fails++; };
const seed = buildInitialSeedWorkspace();
const base = seed.classes[0];
const run = (cls: ClassRoom, assessments: Assessment[] = seed.assessments) =>
  replanClassSchedule({ classRoom: cls, units: seed.units, existingLessons: seed.lessons, existingAssessments: assessments, holidays: seed.holidays, anchorDate: cls.calendar.schoolYearStart });
const share = (cls: ClassRoom, kind: string) => {
  const L = run(cls).lessonsToUpsert.filter(l => l.classId === cls.id && l.status === 'programmata' && l.unitId);
  let k = 0, t = 0;
  for (const l of L) for (const a of getLessonActivities(l)) { t += a.minutes; if (a.kind === kind) k += a.minutes; }
  return t ? k / t : 0;
};

// Profilo didattico
const sTheory = share({ ...base, teachingProfile: { introExplanationPct: 80, practiceExplanationPct: 50, practiceKind: 'esercitazione', reviewBeforeTest: true, reviewPct: 50 } }, 'spiegazione');
const sPractice = share({ ...base, teachingProfile: { introExplanationPct: 40, practiceExplanationPct: 15, practiceKind: 'esercitazione', reviewBeforeTest: true, reviewPct: 30 } }, 'spiegazione');
check(sTheory > sPractice + 0.15, `profilo "più teoria" ${Math.round(sTheory*100)}% di spiegazione contro ${Math.round(sPractice*100)}% di "più pratica"`);
const lab = share({ ...base, teachingProfile: { introExplanationPct: 40, practiceExplanationPct: 20, practiceKind: 'laboratorio', reviewBeforeTest: false, reviewPct: 30 } }, 'laboratorio');
void share({ ...base, teachingProfile: { introExplanationPct: 40, practiceExplanationPct: 20, practiceKind: 'laboratorio', reviewBeforeTest: false, reviewPct: 30 } }, 'ripasso');
check(lab > 0.3, `profilo laboratoriale: ${Math.round(lab*100)}% laboratorio`);
// Ore di riserva
const withReserve = run({ ...base, reserveEveryNWeeks: 3 }).lessonsToUpsert.filter(l => l.classId === base.id);
const reserves = withReserve.filter(l => getLessonActivities(l).some(a => a.kind === 'ora_riserva'));
const weeks = new Set(reserves.map(l => mondayOf(l.date)));
check(reserves.length >= 5 && weeks.size === reserves.length, `ore di riserva ogni 3 settimane: ${reserves.length}, una per settimana (${reserves.slice(0,4).map(l=>l.date).join(', ')}...)`);
check(reserves.every(l => !l.unitId && totalActivityMinutes(getLessonActivities(l)) === lessonMinutes(l)), 'le ore di riserva non consumano programma e coprono tutta la lezione');
const gaps = [...weeks].sort().map((w, i, arr) => i ? (Date.parse(w) - Date.parse(arr[i-1])) / 86400000 / 7 : 3).filter(g => g < 3);
check(gaps.length === 0, 'distanza tra ore di riserva sempre di almeno 3 settimane');

// Verifica futura creata apposta: ripasso prima e avviso per due scritte lo stesso giorno
{
  const pentUnit = seed.units.filter(u => u.classId === base.id && u.term === 'pentamestre' && !u.deleted).sort((a,b)=>a.order-b.order)[0];
  const testDate = '2027-02-18'; // giovedì
  const future: Assessment = {
    ...seed.assessments.find(a => a.classId === base.id)!,
    id: 'future-main', title: 'Verifica futura', term: 'pentamestre', kind: 'scritta', scope: 'conclusiva',
    scheduledDate: testDate, unitIds: [pentUnit.id], status: 'pianificata', purpose: undefined, parentAssessmentId: undefined, version: 1,
  };
  const rr = replanClassSchedule({ classRoom: base, units: seed.units, existingLessons: seed.lessons, existingAssessments: [...seed.assessments, future], holidays: seed.holidays, anchorDate: '2027-01-07' });
  const before = rr.lessonsToUpsert.filter(l => l.classId === base.id && l.unitId === pentUnit.id && l.date < testDate && l.status === 'programmata').sort((a,b)=>a.date.localeCompare(b.date));
  const last = before[before.length - 1];
  const lastActs = last ? getLessonActivities(last) : [];
  check(Boolean(last) && lastActs[0]?.kind === 'ripasso', `ultima lezione dell'unità prima della verifica (${last?.date}) inizia con ripasso: ${lastActs.map(a => `${a.kind} ${a.minutes}'`).join(' + ')}`);
  const rrNoReview = replanClassSchedule({ classRoom: { ...base, teachingProfile: { introExplanationPct: 60, practiceExplanationPct: 30, practiceKind: 'esercitazione', reviewBeforeTest: false, reviewPct: 40 } }, units: seed.units, existingLessons: seed.lessons, existingAssessments: [...seed.assessments, future], holidays: seed.holidays, anchorDate: '2027-01-07' });
  const lastNo = rrNoReview.lessonsToUpsert.find(l => l.id !== last?.id && l.classId === base.id && l.date === last?.date);
  check(Boolean(lastNo) && !getLessonActivities(lastNo!).some(a => a.kind === 'ripasso'), 'senza "ripasso prima della verifica" quella lezione non ha ripasso');
  const dup: Assessment = { ...future, id: 'dup', title: 'Recupero altra verifica', purpose: 'recupero', parentAssessmentId: seed.assessments[0].id };
  const al = replanClassSchedule({ classRoom: base, units: seed.units, existingLessons: seed.lessons, existingAssessments: [...seed.assessments, future, dup], holidays: seed.holidays, anchorDate: '2027-01-07' }).summary.alerts.filter(a => a.title.startsWith('Due prove scritte'));
  check(al.length === 1, `avviso "due prove scritte lo stesso giorno" per il ${testDate}: ${al[0]?.message ?? 'nessuno'}`);
  const alOral = replanClassSchedule({ classRoom: base, units: seed.units, existingLessons: seed.lessons, existingAssessments: [...seed.assessments, future, { ...dup, kind: 'orale', purpose: 'compensativa', durationMinutes: 20 }], holidays: seed.holidays, anchorDate: '2027-01-07' }).summary.alerts.filter(a => a.title.startsWith('Due prove scritte'));
  check(alOral.length === 0, 'una scritta + un\'interrogazione lo stesso giorno: nessun avviso');
}

// Correzioni
const svolta = { ...seed.assessments.find(a => a.classId === base.id)!, status: 'svolta' as const, scheduledDate: '2026-12-01', correctedAt: undefined };
const tasks = getCorrectionTasks([base], [svolta], '2026-12-21');
check(tasks.length === 1 && tasks[0].dueDate === '2026-12-16' && tasks[0].overdue, `scadenza correzione a 15 gg: ${tasks[0]?.dueDate}, in ritardo: ${tasks[0]?.overdue}`);
check(getCorrectionTasks([{ ...base, correctionDeadlineDays: 30 }], [svolta], '2026-12-21')[0].daysLeft === 10, 'scadenza configurabile (30 gg → mancano 10 giorni)');
check(getCorrectionTasks([base], [{ ...svolta, correctedAt: '2026-12-10' }], '2026-12-21').length === 0, 'segnata come corretta: sparisce dalle correzioni');
check(getCorrectionTasks([base], [{ ...svolta, kind: 'orale' }], '2026-12-21').length === 0, 'le prove orali non vanno corrette');
check(getCorrectionTasks([base], [svolta, { ...svolta, id: 'c', purpose: 'correzione', parentAssessmentId: svolta.id, status: 'svolta' }], '2026-12-21').length === 0, 'consegna in classe svolta: correzione chiusa');

// Impegni ricorrenti
const ric: Commitment = { id: 'r', title: 'Ricevimento', kind: 'ricevimento', date: '2026-10-05', startTime: '11:00', endTime: '12:00', repeatWeeklyUntil: '2026-11-02', updatedAt: 0, version: 1 };
const occ = expandCommitments([ric], '2026-10-01', '2026-12-31');
check(occ.length === 5 && occ[4].date === '2026-11-02', `ricevimento settimanale: ${occ.length} occorrenze fino al ${occ[occ.length-1]?.date}`);
check(expandCommitments([ric], '2026-10-20', '2026-10-27').map(o => o.date).join() === '2026-10-26', 'occorrenze filtrate sulla settimana');

// ICS
const res = run(base);
const ics = buildIcsCalendar({ classes: [base], lessons: res.lessonsToUpsert, assessments: [svolta], commitments: [ric] }, { includeLessons: true, includeCommitments: true, includeCorrections: true }, '2026-12-21');
const events = (ics.match(/BEGIN:VEVENT/g) ?? []).length;
const lines = ics.split('\r\n');
check(ics.startsWith('BEGIN:VCALENDAR') && ics.trimEnd().endsWith('END:VCALENDAR'), `file .ics valido con ${events} eventi`);
check(lines.every(l => new TextEncoder().encode(l).length <= 75), 'righe del file entro 75 byte (standard)');
check(/RRULE:FREQ=WEEKLY;UNTIL=20261102T215959Z/.test(ics), 'ricevimento esportato come evento ricorrente');
check(/DTSTART;VALUE=DATE:20261216/.test(ics), 'scadenza correzione esportata come evento di un giorno');
check(/DTSTART;TZID=Europe\/Rome:\d{8}T\d{6}/.test(ics), 'orari con fuso Europe/Rome');

// Periodi
check(periodLabel({ calendar: { ...base.calendar, periodScheme: 'quadrimestri' } }, 'pentamestre') === '2° quadrimestre', 'etichette quadrimestri');
check(periodLabel(base, 'trimestre') === 'Trimestre', 'etichette predefinite invariate');

console.log(fails === 0 ? '\nTUTTI I TEST SUPERATI' : `\n${fails} TEST FALLITI`);
process.exit(fails ? 1 : 0);
