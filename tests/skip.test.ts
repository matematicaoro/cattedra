import { buildInitialSeedWorkspace } from '../src/db/seedData';
import { replanClassSchedule, buildTeachingSlots } from '../src/engine/rescheduler';
import type { Assessment, DidacticUnit, LessonSlot } from '../src/types/domain';

let fails = 0;
const check = (cond: boolean, msg: string) => { console.log((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) fails++; };

// Classe semplice: lun/mer/ven un'ora, un'unità di 10 argomenti con verifica finale
const seed = buildInitialSeedWorkspace();
const cls: any = { ...seed.classes[0], id: 'c9', weeklyHours: 3, parallelTracks: undefined, reserveEveryNWeeks: undefined,
  weeklySchedule: [1, 3, 5].map(d => ({ dayOfWeek: d, hours: 1, startTime: '09:00' })) };
const slots = buildTeachingSlots(cls, [], cls.calendar.schoolYearStart, cls.calendar.trimestreEnd);
const mkUnit = (id: string, order: number, n: number): DidacticUnit => ({
  id, classId: 'c9', order, title: `${id.toUpperCase()} — Unità`, term: 'trimestre', plannedHours: n, completedHours: 0, priority: 'standard',
  prerequisites: [], explanationSummary: '', exercisesSummary: '', status: 'da_iniziare', updatedAt: 0, version: 1,
  subtopics: Array.from({ length: n }, (_, i) => ({ id: `${id}-t${i + 1}`, title: `${id.toUpperCase()} argomento ${i + 1}`, explanation: '', exercises: '', estimatedHours: 1 })),
});
const units = [mkUnit('u1', 1, 10), mkUnit('u2', 2, 60)];
const testDate = slots[11].date; // 11 lezioni prima della verifica: una di margine
const test: Assessment = { id: 'a1', classId: 'c9', term: 'trimestre', title: 'Verifica U1', kind: 'scritta', scope: 'conclusiva', unitIds: ['u1'],
  scheduledDate: testDate, status: 'pianificata', durationMinutes: 60, updatedAt: 0, version: 1 } as any;

const plan = (lessons: LessonSlot[], us: DidacticUnit[], anchor: string) => {
  const r = replanClassSchedule({ classRoom: cls, units: us, existingLessons: lessons, existingAssessments: [test], holidays: [], anchorDate: anchor });
  const del = new Set(r.lessonsToDeleteIds);
  const out = [...lessons.filter(l => !del.has(l.id) && !r.lessonsToUpsert.some(x => x.id === l.id)), ...r.lessonsToUpsert.filter(l => !l.deleted)];
  return { lessons: out.sort((a, b) => a.date.localeCompare(b.date)), r };
};
const topicOn = (L: LessonSlot[], i: number) => L.find(l => l.date === slots[i].date)?.lessonTopic ?? '-';
const dayAfter = (d: string) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };

const p0 = plan([], units, cls.calendar.schoolYearStart).lessons;
check([0, 3, 9].every(i => topicOn(p0, i) === `U1 argomento ${i + 1}`), `piano base: un argomento per lezione (${topicOn(p0, 0)}, ${topicOn(p0, 3)}, ${topicOn(p0, 9)})`);
check(topicOn(p0, 11).startsWith('Verifica U1'), `verifica al suo posto: ${topicOn(p0, 11)}`);

// Salta la 4ª lezione: tutto slitta di una lezione, la verifica resta
const skip = (L: LessonSlot[], i: number) => L.map(l => l.status !== 'programmata' ? l : l.date < slots[i].date ? { ...l, status: 'svolta' as const, completionRatio: 1 } : l.date === slots[i].date ? { ...l, status: 'da_riprogrammare' as const, completionRatio: 0 } : l);
const L1 = skip(p0, 3);
const { lessons: p1, r: r1 } = plan(L1, units, dayAfter(slots[3].date));
check(topicOn(p1, 4) === 'U1 argomento 4' && topicOn(p1, 5) === 'U1 argomento 5' && topicOn(p1, 10) === 'U1 argomento 10', `dopo il salto: 4→${topicOn(p1, 4)}, 5→${topicOn(p1, 5)}, 10→${topicOn(p1, 10)}`);
check(topicOn(p1, 11).startsWith('Verifica U1'), 'la verifica non si sposta');
check(!p1.some(l => /Recupero prioritario/.test(l.lessonTopic)), 'nessuna "sessione di recupero prioritario"');
check(topicOn(p1, 12) === 'U2 argomento 1', `dopo la verifica riparte U2 dal primo argomento: ${topicOn(p1, 12)}`);
check(!p1.some((l, k) => l.status === 'programmata' && l.lessonTopic.includes(' · ')), 'nessuna lezione con due argomenti');
check(r1.summary.alerts.every(a => !/Poche lezioni/.test(a.title)), 'nessun avviso: c\'era un\'ora di margine');

// Salta anche la lezione successiva: prima della verifica manca un'ora → due argomenti insieme e avviso
const L2 = skip(p1, 4);
const { lessons: p2, r: r2 } = plan(L2, units, dayAfter(slots[4].date));
check(topicOn(p2, 10).includes(' · '), `ultima lezione prima della verifica con due argomenti: ${topicOn(p2, 10)}`);
check(r2.summary.alerts.some(a => /Poche lezioni prima della verifica/.test(a.title)), 'avviso per le lezioni che mancano prima della verifica');

// Il docente elimina l'argomento saltato: le lezioni successive restano dove erano
const dropped = units.map(u => u.id === 'u1' ? { ...u, subtopics: u.subtopics.map(s => s.id === 'u1-t4' ? { ...s, dropped: true } : s) } : u);
const L3 = L1.map(l => l.date === slots[3].date ? { ...l, topicsDropped: true } : l);
const { lessons: p3 } = plan(L3, dropped, dayAfter(slots[3].date));
check(topicOn(p3, 4) === 'U1 argomento 5' && topicOn(p3, 9) === 'U1 argomento 10', `argomento eliminato: 5→${topicOn(p3, 4)}, 10→${topicOn(p3, 9)}`);
check(!p3.some(l => l.date > slots[3].date && l.lessonTopic === 'U1 argomento 4'), 'l\'argomento eliminato non ricompare');

// Argomenti già svolti non si ripetono dopo un ricalcolo a metà unità
check(!p1.some(l => l.date > slots[3].date && /U1 argomento [123]$/.test(l.lessonTopic)), 'gli argomenti svolti non si ripetono');

if (process.env.DBG) for (const [n, P] of [["p0", p0], ["p1", p1], ["p2", p2]] as const) console.log(n, Array.from({ length: 15 }, (_, i) => `${i}:${topicOn(P as any, i).replace(/U(\d) argomento /g, "$1.")}`).join(" | "));
console.log(fails === 0 ? '\nTUTTI I TEST SUPERATI' : `\n${fails} TEST FALLITI`);
process.exit(fails ? 1 : 0);
