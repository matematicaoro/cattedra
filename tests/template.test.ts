import { readFileSync, existsSync } from 'fs';
import { parseSyllabusText } from '../src/engine/pdfParser';
import { placePlannedAssessments } from '../src/engine/importPlan';
import { replanClassSchedule } from '../src/engine/rescheduler';
import { buildPlanTemplate, parsePlanTemplate, applyPlanTemplate } from '../src/engine/planTemplate';
import { getLessonActivities } from '../src/engine/activities';
import { buildInitialSeedWorkspace } from '../src/db/seedData';
import type { LessonSlot } from '../src/types/domain';

let fails = 0;
const check = (cond: boolean, msg: string) => { console.log((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) fails++; };

// Piano di prova con due filoni (inventato), oppure il file indicato in PLAN
const demo = `Algebra
A1 – Numeri (6 lezioni)
N. Data Lezione
1 lun 14/9 Numeri naturali
2 mer 16/9 Operazioni
3 ven 18/9 Potenze
4 lun 21/9 Esercitazione
5 mer 23/9 Verifica
6 ven 25/9 Correzione della verifica; numeri interi
A2 – Frazioni (8 lezioni)
N. Data Lezione
7 lun 28/9 Frazioni
8 mer 30/9 Confronto
9 ven 2/10 Somma
10 lun 5/10 Prodotto
11 mer 7/10 Espressioni
12 ven 9/10 Esercitazione
13 lun 12/10 Problemi
14 mer 14/10 Verifica
Geometria
G1 – Enti geometrici (5 lezioni)
N. Data Lezione
1 mer 30/9 Punti e rette
2 mer 7/10 Segmenti
3 mer 14/10 Angoli
4 mer 21/10 Esercizi
5 mer 28/10 Verifica
G2 – Triangoli (3 lezioni)
N. Data Lezione
6 mer 4/11 Triangoli
7 mer 11/11 Criteri
8 mer 18/11 Esercizi sui criteri`;
const text = process.env.PLAN && existsSync(process.env.PLAN) ? readFileSync(process.env.PLAN, 'utf8') : demo;

const seed = buildInitialSeedWorkspace();
const mkClass = (id: string, shiftYears = 0, ptStart = process.env.PLAN ? '2026-11-05' : '2026-09-30'): any => {
  const base = seed.classes[0];
  const sh = (d: string) => `${Number(d.slice(0, 4)) + shiftYears}${d.slice(4)}`;
  return { ...base, id, name: '1ª', weeklyHours: 3,
    weeklySchedule: (process.env.PLAN ? [1, 2, 3, 4, 5] : [1, 3, 5]).map(d => ({ dayOfWeek: d, hours: 1, startTime: '09:00' })),
    calendar: { ...base.calendar, schoolYearStart: sh(base.calendar.schoolYearStart), trimestreEnd: sh(base.calendar.trimestreEnd), pentamestreStart: sh(base.calendar.pentamestreStart), pentamestreEnd: sh(base.calendar.pentamestreEnd) },
    reserveEveryNWeeks: 0,
    parallelTracks: { enabled: true, startDate: ptStart, primaryLabel: 'Algebra', secondaryLabel: 'Geometria', dayAssignments: process.env.PLAN ? { 1: 'primary', 2: 'secondary', 3: 'primary', 4: 'secondary', 5: 'primary' } : { 1: 'primary', 3: 'secondary', 5: 'primary' } } };
};
const cls = mkClass('c1');
const ex = parseSyllabusText(text, 'Matematica', 3, { schoolYearStart: cls.calendar.schoolYearStart });
const units: any[] = ex.map((u, i) => ({ id: 'u' + i, classId: 'c1', order: i + 1, title: u.title, term: u.term, plannedHours: u.plannedHours, completedHours: 0, priority: 'standard' as const, prerequisites: [], explanationSummary: u.explanationSummary, exercisesSummary: u.exercisesSummary, subtopics: u.subtopics.map((s, j) => ({ id: `s${i}-${j}`, ...s })), status: 'da_iniziare' as const, track: u.track, updatedAt: 0, version: 1 }));
{ let shown = 0; units.forEach((u: any, i) => { const d = ex[i] as any; if (d.continuesPrevious) { const pi = ex.findIndex((x: any, j) => j < i && x.code === d.code && !x.continuesPrevious); u.continuationOf = units[pi].id; u.order = shown + 0.5; } else { shown++; u.order = shown; } }); }
units.forEach((u: any, i) => { if (ex[i].startDate) u.term = ex[i].startDate! >= cls.calendar.pentamestreStart ? 'pentamestre' : 'trimestre'; });
const asmts = placePlannedAssessments({ classRoom: cls, holidays: [], drafts: ex, units, now: 1 });
const r0 = replanClassSchedule({ classRoom: cls, units, existingLessons: [], existingAssessments: asmts, holidays: [], anchorDate: cls.calendar.schoolYearStart });
let L = r0.lessonsToUpsert.filter(l => !l.deleted).sort((a, b) => a.date.localeCompare(b.date));

// Il docente sistema alcune lezioni a mano
const editable = L.filter(l => l.unitId && l.lessonType === 'standard').slice(2, 5);
const edited = new Set(editable.map(l => l.id));
const mine = [
  { id: 'x1', kind: 'ripasso' as const, minutes: 15, description: 'Ripasso iniziale' },
  { id: 'x2', kind: 'spiegazione' as const, minutes: 20, description: 'Spiegazione' },
  { id: 'x3', kind: 'esercitazione' as const, minutes: 25, description: 'Esercizi a coppie' }];
L = L.map(l => {
  if (!edited.has(l.id)) return l;
  const linked = getLessonActivities(l).filter(a => a.linkedAssessmentId);
  const free = 60 - linked.reduce((t, a) => t + a.minutes, 0);
  const acts = free === 60 ? mine : [{ ...mine[0], minutes: 10 }, { ...mine[1], minutes: free - 10 - Math.floor((free - 10) / 2) }, { ...mine[2], minutes: Math.floor((free - 10) / 2) }];
  return { ...l, manuallyEdited: true, lessonTopic: `${l.lessonTopic} (rivista)`, activities: [...linked, ...acts] };
});

const sig = (ls: LessonSlot[]) => ls.filter(l => !l.deleted).sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
  .map(l => `${l.date} ${l.lessonTopic} | ${getLessonActivities(l).map(a => `${a.kind}${a.minutes}`).join('+')}`);

const tpl = parsePlanTemplate(JSON.stringify(buildPlanTemplate(cls, r0.units, L, r0.assessments)));
check(tpl.units.length === units.length && tpl.events.length === L.length, `file: ${tpl.units.length} unità, ${tpl.events.length} caselle, ${tpl.assessments.length} prove`);

// Ricarico nella stessa classe (stesso anno), con la data dei filoni ancora quella predefinita
const run = (c: any) => {
  const ap = applyPlanTemplate({ template: tpl, classRoom: c, holidays: [], now: 2 });
  const c2 = { ...c, ...ap.settings, parallelTracks: ap.parallelTracks };
  const r = replanClassSchedule({ classRoom: c2, units: ap.units, existingLessons: [], existingAssessments: ap.assessments, holidays: [], anchorDate: c2.calendar.schoolYearStart });
  return { ap, c2, lessons: r.lessonsToUpsert.filter(l => !l.deleted) };
};
const same = run(mkClass('c2', 0, mkClass('x').calendar.pentamestreStart));
const a = sig(L), b = sig(same.lessons);
const diff = a.map((x, i) => x === b[i] ? null : `${x}  ≠  ${b[i]}`).filter(Boolean);
check(same.c2.parallelTracks.startDate === cls.parallelTracks.startDate, `filoni dal ${same.c2.parallelTracks.startDate} (come nell'anno salvato)`);
check(diff.length === 0 && a.length === b.length, `stesso anno: lezioni identiche (${a.length} vs ${b.length}, differenze ${diff.length})`);
diff.slice(0, 5).forEach(d => console.log('     ', d));
check(same.lessons.filter(l => l.lessonTopic.endsWith('(rivista)')).length === 3 && same.lessons.filter(l => l.lessonTopic.endsWith('(rivista)')).every(l => getLessonActivities(l).filter(x => !x.linkedAssessmentId).map(x => x.kind).join() === 'ripasso,spiegazione,esercitazione'), 'le lezioni sistemate a mano tornano con le loro attività');

// Anno successivo: stesse lezioni nello stesso ordine per ciascun filone
const next = run(mkClass('c3', 1));
const order = (ls: LessonSlot[], lab: string) => ls.filter(l => l.trackLabel === lab && l.lessonType === 'standard').sort((x, y) => x.date.localeCompare(y.date)).map(l => l.lessonTopic);
for (const lab of ['Algebra', 'Geometria']) {
  check(JSON.stringify(order(L, lab)) === JSON.stringify(order(next.lessons, lab)), `anno successivo, ${lab}: stesso ordine (${order(next.lessons, lab).length} lezioni)`);
}
check(next.ap.assessments.length === r0.assessments.length && next.ap.unplaced === 0, `anno successivo: ${next.ap.assessments.length} prove, caselle senza posto ${next.ap.unplaced}`);
const wd = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
const algEnd = (ls: LessonSlot[]) => ls.filter(l => l.trackLabel === 'Algebra').map(l => l.date).sort().pop()!; const tA2 = (ls: any[]) => ls.find((a: any) => a.title.startsWith('Verifica A2')).scheduledDate;
if (!process.env.PLAN) check(next.lessons.filter(l => l.trackLabel === 'Geometria' && l.date < algEnd(next.lessons)).every(l => wd(l.date) === 3), 'finché c\'è algebra, geometria solo il mercoledì');
if (!process.env.PLAN) check(next.ap.assessments.length > 0 && tA2(next.ap.assessments) > algEnd(next.lessons.filter(l => l.date < tA2(next.ap.assessments))), 'la verifica A2 viene subito dopo le sue lezioni');

if (process.env.DBG) { for (const l of L.filter(l => l.date >= '2026-09-28' && l.date <= '2026-10-16').sort((a,b)=>a.date.localeCompare(b.date))) console.log('  orig', l.date, l.trackLabel, l.lessonTopic); console.log(tpl.units[1].lessons.map(x => x.topic)); for (const l of same.lessons.filter(l => l.date >= '2026-09-28' && l.date <= '2026-10-16').sort((a,b)=>a.date.localeCompare(b.date))) console.log('  new ', l.date, l.trackLabel, l.lessonTopic); }
if (process.env.DBG2) { console.log('split', next.c2.parallelTracks.startDate); for (const l of next.lessons.filter(l => l.trackLabel === 'Geometria' && wd(l.date) !== 3)) console.log('  ', l.date, wd(l.date), l.lessonTopic); }
if (process.env.DBG3) { const p = (ls: LessonSlot[]) => ls.filter(l => !l.deleted).sort((a,b)=>a.date.localeCompare(b.date)).slice(0, 26).forEach(l => console.log('   ', l.date, wd(l.date), (l.trackLabel ?? '-').padEnd(9), l.lessonTopic.slice(0, 50))); p(L); console.log('---'); p(next.lessons); console.log(next.ap.assessments.map(a => a.scheduledDate + ' ' + a.title)); }
if (process.env.DBG4) { const a = order(L, 'Geometria'), b = order(next.lessons, 'Geometria'); const i = a.findIndex((x, k) => x !== b[k]); console.log('prima differenza', i, a.slice(i - 1, i + 3), b.slice(i - 1, i + 3), a.length, b.length); }
if (process.env.DBG5) { for (const l of next.lessons.filter(l => l.date >= '2027-12-10' && l.date <= '2028-01-20').sort((a,b)=>a.date.localeCompare(b.date))) console.log('  ', l.date, l.term, (l.trackLabel??'-').padEnd(9), l.lessonTopic.slice(0,60)); console.log(next.c2.calendar); }
console.log(fails === 0 ? '\nTUTTI I TEST SUPERATI' : `\n${fails} TEST FALLITI`);
process.exit(fails ? 1 : 0);
