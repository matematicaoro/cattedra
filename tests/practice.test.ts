import {
  buildTeachingActivities,
  isPracticeOnlySubtopic,
  withoutExplanation,
} from '../src/engine/activities';
import type { LessonActivity } from '../src/types/domain';

let fails = 0;
const check = (cond: boolean, msg: string) => { console.log((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) fails++; };
const kinds = (a: LessonActivity[]) => a.map((x) => `${x.kind}:${x.minutes}`).join(', ');
const unit = { explanationSummary: 'Riassunto dell\'unità' };

// Riconoscimento delle lezioni di sola esercitazione
check(isPracticeOnlySubtopic({ title: 'Esercizi sui fasci di rette' }, unit), 'titolo "Esercizi…" = esercitazione');
check(isPracticeOnlySubtopic({ title: 'Esercitazione in preparazione alla verifica' }, unit), 'titolo "Esercitazione…" = esercitazione');
check(isPracticeOnlySubtopic({ title: 'Problemi di secondo grado' }, unit), 'titolo "Problemi…" = esercitazione');
check(isPracticeOnlySubtopic({ title: 'Lezione qualsiasi', explanation: 'Riassunto dell\'unità' }, unit), 'spiegazione = riassunto dell\'unità → esercitazione');
check(!isPracticeOnlySubtopic({ title: 'Formula ridotta', explanation: 'Formula ridotta' }, unit), 'lezione nuova "Formula ridotta" mantiene la spiegazione');

// Costruzione delle attività
const practice = buildTeachingActivities({ totalMinutes: 60, explanation: '', exercises: 'Esercizi sui fasci', phase: 'practice' });
check(practice.length === 1 && practice[0].kind === 'esercitazione' && practice[0].minutes === 60, `pratica senza spiegazione → ${kinds(practice)}`);
const intro = buildTeachingActivities({ totalMinutes: 60, explanation: '', exercises: 'Esercizi sui fasci', phase: 'intro' });
check(intro.every((a) => a.kind !== 'spiegazione'), `intro senza spiegazione → ${kinds(intro)}`);
const normal = buildTeachingActivities({ totalMinutes: 60, explanation: 'Formula ridotta', exercises: 'Esercizi', phase: 'intro' });
check(normal.some((a) => a.kind === 'spiegazione'), `lezione nuova → ${kinds(normal)}`);

// Attività salvate: la spiegazione passa all'esercitazione
const saved: LessonActivity[] = [
  { id: 'a', kind: 'spiegazione', minutes: 35, description: 'Riassunto dell\'unità' },
  { id: 'b', kind: 'esercitazione', minutes: 25, description: 'y' },
];
const stripped = withoutExplanation(saved, unit.explanationSummary);
check(stripped.length === 1 && stripped[0].kind === 'esercitazione' && stripped[0].minutes === 60, `spiegazione automatica tolta → ${kinds(stripped)}`);
const mine: LessonActivity[] = [
  { id: 'a', kind: 'spiegazione', minutes: 10, description: 'Richiamo della formula della distanza' },
  { id: 'b', kind: 'esercitazione', minutes: 50, description: 'y' },
];
check(kinds(withoutExplanation(mine, unit.explanationSummary)) === 'spiegazione:10, esercitazione:50', 'spiegazione scritta dal docente resta');
const review: LessonActivity[] = [
  { id: 'a', kind: 'ripasso', minutes: 25, description: 'x' },
  { id: 'b', kind: 'esercitazione', minutes: 35, description: 'y' },
];
check(kinds(withoutExplanation(review)) === 'ripasso:25, esercitazione:35', 'il ripasso prima della verifica resta');

if (fails) { console.log(`\n${fails} controlli falliti`); process.exit(1); }
console.log('\nTutti i controlli superati');
