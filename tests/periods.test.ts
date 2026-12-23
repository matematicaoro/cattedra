import { cleanPeriodOverrides, periodOverrideOn, trackModeOn } from '../src/engine/tracks';
import { replanClassSchedule } from '../src/engine/rescheduler';
import { buildInitialSeedWorkspace } from '../src/db/seedData';
import type { ClassRoom, DidacticUnit } from '../src/types/domain';

let fails = 0;
const check = (cond: boolean, msg: string) => { console.log((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) fails++; };

// Regola del giorno
const cfg = {
  dayAssignments: { 1: 'primary', 2: 'primary', 4: 'secondary', 5: 'primary', 6: 'secondary' } as const,
  periodOverrides: [{ from: '2027-01-07', to: '2027-01-30', track: 'primary' as const }],
};
check(trackModeOn(cfg, '2027-01-14') === 'primary', 'giovedì 14/01 nel periodo → 1° filone');
check(trackModeOn(cfg, '2027-02-04') === 'secondary', 'giovedì 04/02 fuori dal periodo → giorno della settimana');
check(trackModeOn(cfg, '2027-01-30') === 'primary', 'ultimo giorno del periodo incluso');
check(!periodOverrideOn(cfg, '2027-01-06'), 'giorno prima del periodo escluso');
check(cleanPeriodOverrides([{ from: '2027-02-10', to: '2027-02-01', track: 'primary' }, { from: '', to: '2027-01-01', track: 'secondary' }]).length === 0, 'periodi senza date o al contrario scartati');

// Motore: a gennaio il giovedì e il sabato vanno al 1° filone
const base = buildInitialSeedWorkspace().classes[0];
const cls: ClassRoom = {
  ...base, id: 'cp', weeklyHours: 5,
  weeklySchedule: [1, 2, 4, 5, 6].map((d) => ({ dayOfWeek: d as 1, hours: 1, startTime: '09:00' })),
  calendar: { ...base.calendar, schoolYearStart: '2027-01-07', pentamestreStart: '2027-01-07', pentamestreEnd: '2027-06-08' },
  parallelTracks: { enabled: true, startDate: '2027-01-07', primaryLabel: 'Algebra', secondaryLabel: 'Geometria', dayAssignments: cfg.dayAssignments, periodOverrides: cfg.periodOverrides },
};
const mk = (id: string, order: number, track: 'primary' | 'secondary', n: number): DidacticUnit => ({
  id, classId: 'cp', order, title: id, term: 'pentamestre', plannedHours: n, completedHours: 0, priority: 'standard',
  prerequisites: [], explanationSummary: '', exercisesSummary: '', status: 'da_iniziare', track,
  subtopics: Array.from({ length: n }, (_, j) => ({ id: `${id}-${j}`, title: `${id} lezione ${j + 1}`, explanation: 'x', exercises: 'y', estimatedHours: 1 })),
  updatedAt: 1, version: 1,
});
const r = replanClassSchedule({
  classRoom: cls, units: [mk('Retta', 1, 'primary', 30), mk('Geometria', 2, 'secondary', 30)],
  existingLessons: [], existingAssessments: [], holidays: [], anchorDate: '2027-01-07',
});
const byDate = new Map(r.lessonsToUpsert.filter((l) => !l.deleted).map((l) => [l.date, l.unitTitle]));
check(byDate.get('2027-01-14') === 'Retta' && byDate.get('2027-01-16') === 'Retta', 'giovedì e sabato di gennaio → Retta');
check(byDate.get('2027-02-04') === 'Geometria' && byDate.get('2027-02-06') === 'Geometria', 'da febbraio giovedì e sabato → Geometria');
check(r.lessonsToUpsert.every((l) => (l.subtopicIds?.length ?? 1) <= 1), 'nessuna lezione con più argomenti');

if (fails) { console.log(`\n${fails} controlli falliti`); process.exit(1); }
console.log('\nTutti i controlli superati');
