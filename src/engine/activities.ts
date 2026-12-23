import type {
  ActivityKind,
  Assessment,
  AssessmentKind,
  AssessmentPurpose,
  LessonActivity,
  LessonSlot,
  LessonType,
  TeachingProfile,
} from '../types/domain';

/* ------------------------------------------------------------------ */
/* Metadati di presentazione                                           */
/* ------------------------------------------------------------------ */

export interface ActivityMeta {
  label: string;
  /** Classe Tailwind per il blocco colorato della barra. */
  bar: string;
  /** Classi Tailwind per l'etichetta. */
  chip: string;
  /** L'attività è una prova (verifica, interrogazione...). */
  isAssessment: boolean;
}

export const ACTIVITY_META: Record<ActivityKind, ActivityMeta> = {
  spiegazione: {
    label: 'Spiegazione',
    bar: 'bg-blue-500',
    chip: 'bg-blue-50 text-blue-800 border-blue-200',
    isAssessment: false,
  },
  esercitazione: {
    label: 'Esercitazione',
    bar: 'bg-emerald-500',
    chip: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    isAssessment: false,
  },
  laboratorio: {
    label: 'Laboratorio',
    bar: 'bg-teal-500',
    chip: 'bg-teal-50 text-teal-800 border-teal-200',
    isAssessment: false,
  },
  ripasso: {
    label: 'Ripasso',
    bar: 'bg-sky-400',
    chip: 'bg-sky-50 text-sky-800 border-sky-200',
    isAssessment: false,
  },
  verifica_scritta: {
    label: 'Verifica scritta',
    bar: 'bg-rose-500',
    chip: 'bg-rose-50 text-rose-800 border-rose-200',
    isAssessment: true,
  },
  verifica_orale: {
    label: 'Verifica orale',
    bar: 'bg-fuchsia-500',
    chip: 'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200',
    isAssessment: true,
  },
  verifica_pratica: {
    label: 'Prova pratica',
    bar: 'bg-pink-500',
    chip: 'bg-pink-50 text-pink-800 border-pink-200',
    isAssessment: true,
  },
  verifica_recupero: {
    label: 'Verifica di recupero',
    bar: 'bg-orange-500',
    chip: 'bg-orange-50 text-orange-800 border-orange-200',
    isAssessment: true,
  },
  interrogazione_compensativa: {
    label: 'Interrogazione compensativa',
    bar: 'bg-violet-500',
    chip: 'bg-violet-50 text-violet-800 border-violet-200',
    isAssessment: true,
  },
  verifica_suppletiva: {
    label: 'Prova suppletiva (assenti)',
    bar: 'bg-amber-500',
    chip: 'bg-amber-50 text-amber-800 border-amber-200',
    isAssessment: true,
  },
  correzione_consegna: {
    label: 'Correzione e consegna',
    bar: 'bg-slate-400',
    chip: 'bg-slate-100 text-slate-700 border-slate-300',
    isAssessment: false,
  },
  ora_riserva: {
    label: 'Ora di riserva',
    bar: 'bg-lime-500',
    chip: 'bg-lime-50 text-lime-800 border-lime-200',
    isAssessment: false,
  },
  ora_libera: {
    label: 'Ora libera',
    bar: 'bg-stone-300',
    chip: 'bg-stone-50 text-stone-700 border-stone-200',
    isAssessment: false,
  },
  altro: {
    label: 'Altro',
    bar: 'bg-slate-300',
    chip: 'bg-slate-50 text-slate-700 border-slate-200',
    isAssessment: false,
  },
};

/** Tipi selezionabili a mano nell'editor della lezione (le prove collegate si creano dalle Verifiche). */
export const EDITABLE_ACTIVITY_KINDS: ActivityKind[] = [
  'spiegazione',
  'esercitazione',
  'laboratorio',
  'ripasso',
  'correzione_consegna',
  'ora_riserva',
  'ora_libera',
  'altro',
];

/* ------------------------------------------------------------------ */
/* Profili didattici (sequenze tipo)                                   */
/* ------------------------------------------------------------------ */

export const DEFAULT_TEACHING_PROFILE: TeachingProfile = {
  introExplanationPct: 60,
  practiceExplanationPct: 30,
  practiceKind: 'esercitazione',
  reviewBeforeTest: true,
  reviewPct: 40,
};

export const TEACHING_PROFILE_PRESETS: Array<{
  id: string;
  label: string;
  description: string;
  profile: TeachingProfile;
}> = [
  {
    id: 'equilibrato',
    label: 'Equilibrato',
    description: 'Spiegazione all’inizio di ogni argomento, poi soprattutto esercitazione.',
    profile: DEFAULT_TEACHING_PROFILE,
  },
  {
    id: 'teorico',
    label: 'Più teoria',
    description: 'Più tempo alla spiegazione anche nelle lezioni successive.',
    profile: {
      introExplanationPct: 80,
      practiceExplanationPct: 50,
      practiceKind: 'esercitazione',
      reviewBeforeTest: true,
      reviewPct: 50,
    },
  },
  {
    id: 'pratico',
    label: 'Più pratica',
    description: 'Spiegazioni brevi, molto lavoro in classe.',
    profile: {
      introExplanationPct: 40,
      practiceExplanationPct: 15,
      practiceKind: 'esercitazione',
      reviewBeforeTest: true,
      reviewPct: 30,
    },
  },
  {
    id: 'laboratorio',
    label: 'Laboratoriale',
    description: 'La parte pratica è laboratorio (informatica, scienze, tecnologia).',
    profile: {
      introExplanationPct: 40,
      practiceExplanationPct: 20,
      practiceKind: 'laboratorio',
      reviewBeforeTest: true,
      reviewPct: 30,
    },
  },
];

export function resolveTeachingProfile(p?: Partial<TeachingProfile> | null): TeachingProfile {
  const clampPct = (v: unknown, d: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : d;
  return {
    introExplanationPct: clampPct(p?.introExplanationPct, DEFAULT_TEACHING_PROFILE.introExplanationPct),
    practiceExplanationPct: clampPct(
      p?.practiceExplanationPct,
      DEFAULT_TEACHING_PROFILE.practiceExplanationPct,
    ),
    practiceKind: p?.practiceKind === 'laboratorio' ? 'laboratorio' : 'esercitazione',
    reviewBeforeTest: p?.reviewBeforeTest ?? DEFAULT_TEACHING_PROFILE.reviewBeforeTest,
    reviewPct: clampPct(p?.reviewPct, DEFAULT_TEACHING_PROFILE.reviewPct),
  };
}

export interface PurposeMeta {
  label: string;
  /** Etichetta breve per la catena di prove. */
  short: string;
  description: string;
  /** Durata predefinita in minuti; null = intera lezione. */
  defaultMinutes: number | null;
  /** Giorni dopo la prova di origine per la data proposta. */
  defaultOffsetDays: number;
  /** Modalità predefinita (null = come la prova di origine). */
  defaultKind: AssessmentKind | null;
}

export const PURPOSE_META: Record<AssessmentPurpose, PurposeMeta> = {
  ordinaria: {
    label: 'Verifica',
    short: 'Verifica',
    description: 'Prova principale del periodo.',
    defaultMinutes: null,
    defaultOffsetDays: 0,
    defaultKind: null,
  },
  correzione: {
    label: 'Correzione e consegna',
    short: 'Correzione',
    description: 'Restituzione delle prove corrette e correzione in classe.',
    defaultMinutes: 20,
    defaultOffsetDays: 10,
    defaultKind: null,
  },
  recupero: {
    label: 'Verifica di recupero',
    short: 'Recupero',
    description: 'Prova di recupero per chi non ha raggiunto la sufficienza.',
    defaultMinutes: null,
    defaultOffsetDays: 21,
    defaultKind: null,
  },
  compensativa: {
    label: 'Interrogazione compensativa',
    short: 'Compensativa',
    description:
      'Interrogazione programmata a compensazione dello scritto (es. misure previste dal PDP).',
    defaultMinutes: 20,
    defaultOffsetDays: 14,
    defaultKind: 'orale',
  },
  suppletiva: {
    label: 'Prova suppletiva',
    short: 'Suppletiva',
    description: 'Prova per chi era assente il giorno della verifica.',
    defaultMinutes: null,
    defaultOffsetDays: 7,
    defaultKind: null,
  },
};

/** Ordine in cui proporre e mostrare le prove collegate. */
export const FOLLOW_UP_PURPOSES: AssessmentPurpose[] = [
  'correzione',
  'suppletiva',
  'compensativa',
  'recupero',
];

/* ------------------------------------------------------------------ */
/* Helper sulle prove                                                  */
/* ------------------------------------------------------------------ */

export function getPurpose(a: Assessment): AssessmentPurpose {
  return a.purpose ?? 'ordinaria';
}

/** Prova principale: conta per le quote minime e chiude gli argomenti. */
export function isMainAssessment(a: Assessment): boolean {
  return getPurpose(a) === 'ordinaria';
}

/** La prova occupa solo una parte della lezione (viene inserita come attività). */
export function isEmbeddedAssessment(a: Assessment, lessonMinutes: number): boolean {
  return (
    typeof a.durationMinutes === 'number' &&
    a.durationMinutes > 0 &&
    a.durationMinutes < lessonMinutes
  );
}

export function activityKindForAssessment(a: Assessment): ActivityKind {
  switch (getPurpose(a)) {
    case 'recupero':
      return 'verifica_recupero';
    case 'compensativa':
      return 'interrogazione_compensativa';
    case 'suppletiva':
      return 'verifica_suppletiva';
    case 'correzione':
      return 'correzione_consegna';
    default:
      return a.kind === 'orale'
        ? 'verifica_orale'
        : a.kind === 'pratica'
          ? 'verifica_pratica'
          : 'verifica_scritta';
  }
}

export function lessonTypeForAssessment(a: Assessment): LessonType {
  if (getPurpose(a) === 'correzione') return 'standard';
  return a.kind === 'orale'
    ? 'verifica_orale'
    : a.kind === 'pratica'
      ? 'verifica_pratica'
      : 'verifica_scritta';
}

export function assessmentActivityDescription(
  a: Assessment,
  unitTitles: string[],
  parent?: Assessment,
): string {
  const topics = unitTitles.length > 0 ? unitTitles.join(', ') : '';
  const note = a.participantsNote?.trim() ? ` (${a.participantsNote.trim()})` : '';
  switch (getPurpose(a)) {
    case 'correzione':
      return `Consegna e correzione di "${parent?.title ?? a.title}"${note}.`;
    case 'recupero':
      return `Recupero di "${parent?.title ?? a.title}"${topics ? ` su ${topics}` : ''}${note}.`;
    case 'compensativa':
      return `Interrogazione compensativa di "${parent?.title ?? a.title}"${topics ? ` su ${topics}` : ''}${note}.`;
    case 'suppletiva':
      return `Prova suppletiva di "${parent?.title ?? a.title}"${note}.`;
    default:
      return topics
        ? `${a.title}: prova ${a.kind} su ${topics}${note}.`
        : `${a.title}: prova ${a.kind}${note}.`;
  }
}

/* ------------------------------------------------------------------ */
/* Helper sulle attività della lezione                                 */
/* ------------------------------------------------------------------ */

let idCounter = 0;
export function newActivityId(): string {
  idCounter = (idCounter + 1) % 1_000_000;
  return `act-${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function roundMinutes(m: number): number {
  return Math.max(0, Math.round(m / 5) * 5);
}

export function lessonMinutes(lesson: Pick<LessonSlot, 'durationHours'>): number {
  return Math.round(lesson.durationHours * 60);
}

export type TeachingPhase = 'intro' | 'practice' | 'review' | 'recovery';

/**
 * Suddivisione predefinita di una lezione "normale" in base alla fase dell'argomento.
 * - intro: prima lezione di un sotto-argomento → più spiegazione
 * - practice: lezioni successive → più esercitazione
 * - review: ultima lezione prima della verifica → ripasso + esercitazione
 * - recovery: prima lezione di recupero ore → ripasso + spiegazione
 */
/* ------------------------------------------------------------------ */
/* Lezioni di sola esercitazione                                       */
/* ------------------------------------------------------------------ */

/** Titoli che indicano una lezione dedicata alla parte pratica. */
const PRACTICE_ONLY_TITLE =
  /^(esercizi|esercitazion|problemi|lavoro di gruppo|laboratorio|simulazione|attivit[aà] pratic)/i;

/**
 * Vero se l'argomento è una lezione dedicata all'esercitazione, che non ha
 * bisogno di una parte teorica: lo dice il titolo ("Esercizi…", "Esercitazione…",
 * "Problemi…", ...) oppure la spiegazione è solo il riassunto dell'unità
 * (succede con le lezioni di esercizi importate o esportate).
 */
export function isPracticeOnlySubtopic(
  sub: { title?: string; explanation?: string } | null | undefined,
  unit?: { explanationSummary?: string } | null,
): boolean {
  const title = (sub?.title ?? '').trim();
  if (PRACTICE_ONLY_TITLE.test(title)) return true;
  const explanation = (sub?.explanation ?? '').trim();
  const summary = (unit?.explanationSummary ?? '').trim();
  return explanation !== '' && summary !== '' && explanation === summary;
}

/**
 * Toglie le spiegazioni messe in automatico (testo vuoto o uguale al riassunto
 * dell'unità) e passa i loro minuti all'esercitazione (o al laboratorio).
 * Una spiegazione scritta dal docente resta; ripasso, verifiche e correzioni restano.
 */
export function withoutExplanation<T extends { kind: ActivityKind; minutes: number; description?: string }>(
  activities: T[],
  unitSummary?: string,
): T[] {
  const summary = (unitSummary ?? '').trim();
  const isAuto = (a: T) => {
    if (a.kind !== 'spiegazione') return false;
    const d = (a.description ?? '').trim();
    return d === '' || (summary !== '' && d === summary);
  };
  const auto = activities.filter(isAuto);
  if (auto.length === 0) return activities;
  const kept = activities.filter((a) => !isAuto(a));
  if (kept.length === 0) {
    return activities.map((a) => ({ ...a, kind: 'esercitazione' as ActivityKind }));
  }
  const freed = auto.reduce((t, a) => t + a.minutes, 0);
  let target = kept.findIndex((a) => a.kind === 'esercitazione' || a.kind === 'laboratorio');
  if (target < 0) target = kept.length - 1;
  return kept.map((a, i) => (i === target ? { ...a, minutes: a.minutes + freed } : a));
}

export function buildTeachingActivities(input: {
  totalMinutes: number;
  explanation: string;
  exercises: string;
  phase: TeachingPhase;
  profile?: TeachingProfile;
}): LessonActivity[] {
  const total = Math.max(0, Math.round(input.totalMinutes));
  if (total <= 0) return [];
  const profile = resolveTeachingProfile(input.profile);
  const practice: ActivityKind = profile.practiceKind;
  const explanation = input.explanation?.trim() ?? '';
  const exercises = input.exercises?.trim() ?? '';

  const one = (kind: ActivityKind, text: string): LessonActivity[] => [
    { id: newActivityId(), kind, minutes: total, description: text },
  ];
  const split = (
    firstKind: ActivityKind,
    firstPct: number,
    firstText: string,
    secondKind: ActivityKind,
    secondText: string,
  ): LessonActivity[] => {
    if (firstPct >= 100) return one(firstKind, firstText);
    if (firstPct <= 0) return one(secondKind, secondText);
    if (total < 20) {
      return firstPct >= 50 ? one(firstKind, firstText) : one(secondKind, secondText);
    }
    const first = Math.min(total - 5, Math.max(5, roundMinutes((total * firstPct) / 100)));
    return [
      { id: newActivityId(), kind: firstKind, minutes: first, description: firstText },
      { id: newActivityId(), kind: secondKind, minutes: total - first, description: secondText },
    ];
  };

  const phase =
    input.phase === 'review' && !profile.reviewBeforeTest ? 'practice' : input.phase;

  switch (phase) {
    case 'intro':
      // Senza spiegazione (lezione di sola esercitazione): tutta l'ora alla parte pratica
      if (!explanation && exercises) return one(practice, exercises);
      if (!exercises) return one('spiegazione', explanation);
      return split('spiegazione', profile.introExplanationPct, explanation, practice, exercises);
    case 'review':
      return split(
        'ripasso',
        profile.reviewPct,
        explanation ? `Ripasso in vista della verifica: ${explanation}` : 'Ripasso in vista della verifica.',
        practice,
        exercises || 'Esercizi di preparazione alla verifica.',
      );
    case 'recovery':
      return split(
        'ripasso',
        35,
        'Ripresa dei contenuti della lezione saltata.',
        'spiegazione',
        explanation,
      );
    case 'practice':
    default:
      if (!explanation) return one(practice, exercises);
      return split(
        'spiegazione',
        profile.practiceExplanationPct,
        explanation,
        practice,
        exercises || (practice === 'laboratorio' ? 'Attività di laboratorio.' : 'Esercitazione guidata.'),
      );
  }
}

/**
 * Attività di una lezione. Per le lezioni salvate prima di questa versione
 * le ricava dai campi legacy (lessonType, explanationPlan, exercisesPlan).
 */
export function getLessonActivities(lesson: LessonSlot): LessonActivity[] {
  if (lesson.activities && lesson.activities.length > 0) return lesson.activities;
  const total = lessonMinutes(lesson);
  if (
    lesson.lessonType === 'verifica_scritta' ||
    lesson.lessonType === 'verifica_orale' ||
    lesson.lessonType === 'verifica_pratica'
  ) {
    return [
      {
        id: `${lesson.id}-legacy-1`,
        kind: lesson.lessonType,
        minutes: total,
        description: lesson.explanationPlan || lesson.lessonTopic,
      },
    ];
  }
  const acts: LessonActivity[] = [];
  const hasExpl = Boolean(lesson.explanationPlan?.trim());
  const hasEx = Boolean(lesson.exercisesPlan?.trim());
  if (hasExpl && hasEx) {
    const half = roundMinutes(total / 2);
    acts.push(
      { id: `${lesson.id}-legacy-1`, kind: 'spiegazione', minutes: half, description: lesson.explanationPlan },
      { id: `${lesson.id}-legacy-2`, kind: 'esercitazione', minutes: total - half, description: lesson.exercisesPlan },
    );
  } else if (hasEx) {
    acts.push({ id: `${lesson.id}-legacy-1`, kind: 'esercitazione', minutes: total, description: lesson.exercisesPlan });
  } else {
    acts.push({
      id: `${lesson.id}-legacy-1`,
      kind: 'spiegazione',
      minutes: total,
      description: lesson.explanationPlan || lesson.lessonTopic,
    });
  }
  return acts;
}

export function totalActivityMinutes(acts: LessonActivity[]): number {
  return acts.reduce((s, a) => s + Math.max(0, a.minutes || 0), 0);
}

/** Minuti della lezione dedicati a prove/correzioni collegate (non contano come ore di programma). */
export function linkedMinutes(lesson: LessonSlot): number {
  return (lesson.activities ?? [])
    .filter((a) => a.linkedAssessmentId)
    .reduce((s, a) => s + a.minutes, 0);
}

/** Ore di programma effettive di una lezione (esclude le prove collegate inserite al suo interno). */
export function teachingHoursOf(lesson: LessonSlot): number {
  return Math.max(0, lesson.durationHours - linkedMinutes(lesson) / 60);
}

/**
 * Riduce le attività non collegate in modo che, sommate a quelle collegate,
 * rientrino nella durata della lezione. Toglie minuti partendo dall'attività più lunga.
 */
export function fitActivitiesToDuration(
  acts: LessonActivity[],
  totalMinutes: number,
): LessonActivity[] {
  const result = acts.map((a) => ({ ...a }));
  let excess = totalActivityMinutes(result) - totalMinutes;
  while (excess > 0) {
    const candidates = result.filter((a) => !a.linkedAssessmentId && a.minutes > 0);
    if (candidates.length === 0) break;
    const longest = candidates.reduce((best, a) => (a.minutes > best.minutes ? a : best));
    const cut = Math.min(longest.minutes, excess);
    longest.minutes -= cut;
    excess -= cut;
  }
  return result.filter((a) => a.minutes > 0 || a.linkedAssessmentId);
}

/**
 * Sostituisce le attività collegate a prove con quelle indicate, adattando le altre
 * alla durata della lezione. Le correzioni vanno in testa, le prove in coda.
 */
export function applyLinkedActivities(
  lesson: LessonSlot,
  linked: LessonActivity[],
): LessonActivity[] {
  const current = getLessonActivities(lesson);
  const base = current.filter((a) => !a.linkedAssessmentId).map((a) => ({ ...a }));
  const head = linked.filter((a) => a.kind === 'correzione_consegna');
  const tail = linked.filter((a) => a.kind !== 'correzione_consegna');

  // Minuti liberati da prove rimosse o spostate: tornano all'attività di programma più lunga
  const freed =
    totalActivityMinutes(current.filter((a) => a.linkedAssessmentId)) -
    totalActivityMinutes(linked);
  if (freed > 0 && base.length > 0) {
    const longest = base.reduce((best, a) => (a.minutes > best.minutes ? a : best));
    longest.minutes += freed;
  } else if (freed > 0 && base.length === 0) {
    base.push({
      id: newActivityId(),
      kind: 'spiegazione',
      minutes: freed,
      description: lesson.lessonTopic,
    });
  }
  return fitActivitiesToDuration([...head, ...base, ...tail], lessonMinutes(lesson));
}

/** Confronta due liste di attività ignorando gli id. */
export function sameActivities(a: LessonActivity[], b: LessonActivity[]): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (x, i) =>
      x.kind === b[i].kind &&
      x.minutes === b[i].minutes &&
      x.description === b[i].description &&
      (x.linkedAssessmentId ?? '') === (b[i].linkedAssessmentId ?? ''),
  );
}

/**
 * Campi legacy coerenti con le attività (per ricerca, consigli AI e compatibilità
 * con dispositivi non ancora aggiornati).
 */
export function deriveLegacyFields(
  acts: LessonActivity[],
  fallbackType: LessonType = 'standard',
): Pick<LessonSlot, 'explanationPlan' | 'exercisesPlan' | 'lessonType'> {
  const explanationKinds: ActivityKind[] = ['spiegazione', 'ripasso', 'laboratorio'];
  const explanationPlan = acts
    .filter((a) => explanationKinds.includes(a.kind) && a.description.trim())
    .map((a) => a.description.trim())
    .join(' ');
  const exercisesPlan = acts
    .filter((a) => !explanationKinds.includes(a.kind) && a.description.trim())
    .map((a) => a.description.trim())
    .join(' ');

  const total = totalActivityMinutes(acts) || 1;
  const assessmentMinutes = new Map<LessonType, number>();
  for (const a of acts) {
    const lt: LessonType | null =
      a.kind === 'verifica_orale' || a.kind === 'interrogazione_compensativa'
        ? 'verifica_orale'
        : a.kind === 'verifica_pratica'
          ? 'verifica_pratica'
          : a.kind === 'verifica_scritta' ||
              a.kind === 'verifica_recupero' ||
              a.kind === 'verifica_suppletiva'
            ? 'verifica_scritta'
            : null;
    if (lt) assessmentMinutes.set(lt, (assessmentMinutes.get(lt) ?? 0) + a.minutes);
  }
  let lessonType: LessonType =
    fallbackType === 'recupero' ? 'recupero' : 'standard';
  for (const [lt, mins] of assessmentMinutes) {
    if (mins / total >= 0.5) lessonType = lt;
  }
  return { explanationPlan, exercisesPlan, lessonType };
}

export function formatMinutes(m: number): string {
  if (m < 60) return `${m}'`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r === 0 ? `${h}h` : `${h}h ${r}'`;
}
