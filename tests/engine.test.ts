import { buildInitialSeedWorkspace } from '../src/db/seedData';
import { replanClassSchedule, buildTeachingSlots } from '../src/engine/rescheduler';
import { getLessonActivities, totalActivityMinutes, lessonMinutes, isMainAssessment } from '../src/engine/activities';
import type { Assessment, LessonSlot } from '../src/types/domain';

let fails = 0;
const check = (cond: boolean, msg: string) => { console.log((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) fails++; };

const seed = buildInitialSeedWorkspace();
const cls = seed.classes[0];
const anchor = cls.calendar.schoolYearStart;
const run = (assessments: Assessment[], lessons: LessonSlot[] = seed.lessons) =>
  replanClassSchedule({ classRoom: cls, units: seed.units, existingLessons: lessons, existingAssessments: assessments, holidays: seed.holidays, anchorDate: anchor });

const base = run(seed.assessments);
const live = base.lessonsToUpsert.filter(l => l.classId === cls.id && !l.deleted);
check(live.length > 0, `piano base: ${live.length} lezioni per ${cls.name}`);
const bad = live.filter(l => l.status === 'programmata' && totalActivityMinutes(getLessonActivities(l)) !== lessonMinutes(l));
check(bad.length === 0, `ogni lezione ha attività che sommano alla sua durata (difformi: ${bad.length})`);
const kinds = new Set(live.flatMap(l => getLessonActivities(l).map(a => a.kind)));
console.log('     tipi generati:', [...kinds].join(', '));
check(kinds.has('spiegazione') && kinds.has('esercitazione'), 'presenti spiegazione ed esercitazione');

// verifica principale della classe
const main = seed.assessments.filter(a => a.classId === cls.id && !a.deleted)[0];
check(Boolean(main), `verifica principale: ${main?.title} (${main?.scheduledDate})`);
const slots = buildTeachingSlots(cls, seed.holidays, main.scheduledDate, cls.calendar.pentamestreEnd).filter(s => s.date > main.scheduledDate);
const [d1, d2, d3] = [slots[1].date, slots[3].date, slots[5].date];
const mk = (id: string, purpose: Assessment['purpose'], date: string, minutes?: number): Assessment => ({
  ...main, id, purpose, parentAssessmentId: main.id, scheduledDate: date, term: date <= cls.calendar.trimestreEnd ? 'trimestre' : 'pentamestre', durationMinutes: minutes, status: 'pianificata', scope: 'intermedia', version: 1,
});
const followUps = [mk('f-corr', 'correzione', d1, 20), mk('f-comp', 'compensativa', d2, 15), mk('f-rec', 'recupero', d3)];
const mainCount = (as: Assessment[]) => as.filter(a => a.classId === cls.id && isMainAssessment(a)).length;
const res = run([...seed.assessments.map(a => a.id === main.id ? { ...a, status: 'svolta' as const } : a), ...followUps]);
const L = res.lessonsToUpsert.filter(l => l.classId === cls.id && !l.deleted);

const onDate = (d: string) => L.filter(l => l.date === d);
const corrLesson = onDate(d1);
check(corrLesson.length === 1, `correzione: una sola lezione il ${d1} (trovate ${corrLesson.length})`);
const corrActs = getLessonActivities(corrLesson[0]);
check(corrActs[0].kind === 'correzione_consegna' && corrActs[0].minutes === 20, 'correzione 20\' in apertura della lezione');
check(totalActivityMinutes(corrActs) === lessonMinutes(corrLesson[0]), 'il resto della lezione resta di programma: ' + corrActs.map(a => `${a.kind} ${a.minutes}'`).join(' + '));
check(corrActs.filter(a => !a.linkedAssessmentId).every(a => a.kind !== 'altro'), 'il resto della lezione resta un\'attività in agenda (programma o ora libera), non tempo vuoto');

const compActs = getLessonActivities(onDate(d2)[0]);
check(compActs.some(a => a.kind === 'interrogazione_compensativa' && a.minutes === 15), 'interrogazione compensativa 15\' dentro la lezione: ' + compActs.map(a => `${a.kind} ${a.minutes}'`).join(' + '));

const recL = onDate(d3);
check(recL.length === 1 && getLessonActivities(recL[0])[0].kind === 'verifica_recupero', `recupero a lezione intera il ${d3}`);
check(recL[0].lessonType === 'verifica_scritta', 'lessonType legacy coerente (verifica_scritta)');

check(mainCount(res.assessments) === mainCount(seed.assessments), 'le prove collegate non alterano il conteggio delle verifiche del periodo');
const missingAlertsBefore = base.summary.alerts.filter(a => a.title.startsWith('Verifiche da configurare')).length;
const missingAlertsAfter = res.summary.alerts.filter(a => a.title.startsWith('Verifiche da configurare')).length;
check(missingAlertsBefore === missingAlertsAfter, 'avvisi sulle quote minime invariati');

const teachBase = base.lessonsToUpsert.filter(l => l.classId === cls.id && l.lessonType !== 'verifica_scritta').length;
console.log(`     lezioni di programma: prima ${teachBase}, dopo ${L.filter(l => l.lessonType !== 'verifica_scritta').length}`);

// Lezione bloccata (modificata a mano) che ospita una prova breve, poi la prova viene spostata
const lockedTarget = { ...corrLesson[0], manuallyEdited: true, activities: undefined } as LessonSlot;
const lessons2 = [...res.lessonsToUpsert.filter(l => l.id !== lockedTarget.id), lockedTarget];
const res2 = run([...seed.assessments.map(a => a.id === main.id ? { ...a, status: 'svolta' as const } : a), ...followUps], lessons2);
const locked2 = res2.lessonsToUpsert.find(l => l.id === lockedTarget.id)!;
const la = getLessonActivities(locked2);
check(la.some(a => a.linkedAssessmentId === 'f-corr') && totalActivityMinutes(la) === lessonMinutes(locked2), 'prova breve inserita anche in una lezione modificata a mano: ' + la.map(a => `${a.kind} ${a.minutes}'`).join(' + '));
const moved = followUps.map(f => f.id === 'f-corr' ? { ...f, scheduledDate: d2 } : f);
const res3 = run([...seed.assessments.map(a => a.id === main.id ? { ...a, status: 'svolta' as const } : a), ...moved], res2.lessonsToUpsert);
const locked3 = res3.lessonsToUpsert.find(l => l.id === lockedTarget.id)!;
const la3 = getLessonActivities(locked3);
check(!la3.some(a => a.linkedAssessmentId) && totalActivityMinutes(la3) === lessonMinutes(locked3), 'spostata la correzione, la lezione bloccata torna tutta di programma: ' + la3.map(a => `${a.kind} ${a.minutes}'`).join(' + '));
const d2acts = getLessonActivities(res3.lessonsToUpsert.find(l => l.date === d2 && l.classId === cls.id)!);
check(d2acts.filter(a => a.linkedAssessmentId).length === 2 && totalActivityMinutes(d2acts) === 60 * res3.lessonsToUpsert.find(l => l.date === d2 && l.classId === cls.id)!.durationHours, 'nella nuova data convivono correzione e interrogazione: ' + d2acts.map(a => `${a.kind} ${a.minutes}'`).join(' + '));

// Prova breve in un giorno con lezione di programma già prevista
const teachDay = live.find(l => l.status === 'programmata' && l.lessonType === 'standard' && l.date > main.scheduledDate && l.unitId)!;
const hostBefore = getLessonActivities(teachDay);
const res4 = run([...seed.assessments, mk('f-comp2', 'compensativa', teachDay.date, 20)]);
const host4 = res4.lessonsToUpsert.filter(l => l.classId === cls.id && l.date === teachDay.date);
const acts4 = getLessonActivities(host4[0]);
check(host4.length === 1, `giorno con lezione (${teachDay.date}): resta una sola lezione`);
check(acts4.some(a => a.kind === 'interrogazione_compensativa') && acts4.some(a => a.kind === 'spiegazione' || a.kind === 'esercitazione' || a.kind === 'ripasso') && totalActivityMinutes(acts4) === lessonMinutes(host4[0]),
  `programma + interrogazione nella stessa ora: prima ${hostBefore.map(a => `${a.kind} ${a.minutes}'`).join(' + ')} → dopo ${acts4.map(a => `${a.kind} ${a.minutes}'`).join(' + ')}`);

console.log(fails === 0 ? '\nTUTTI I TEST SUPERATI' : `\n${fails} TEST FALLITI`);
process.exit(fails ? 1 : 0);
