/**
 * Programmazione salvata su file: unità, lezioni (così come le ha sistemate il docente)
 * e prove, in ordine. Si ricarica in un altro anno: le lezioni vengono rimesse nello stesso
 * ordine sul nuovo calendario, rispettando i giorni di ciascun filone.
 */
import type {
  Assessment,
  AssessmentKind,
  AssessmentPurpose,
  AssessmentScope,
  ClassRoom,
  DidacticUnit,
  HolidayExclusion,
  LessonActivity,
  LessonSlot,
  ParallelTracksConfig,
  TrackPeriodOverride,
  TeachingProfile,
  TermType,
  UnitPriority,
} from '../types/domain';
import { buildTeachingSlots } from './rescheduler';
import { cleanPeriodOverrides, trackModeOn } from './tracks';
import { ACTIVITY_META, getLessonActivities } from './activities';

export const PLAN_TEMPLATE_FORMAT = 'cattedra-programmazione';

type Lane = 'primary' | 'secondary';

export interface PlanTemplateActivity {
  kind: LessonActivity['kind'];
  minutes: number;
  description: string;
}

export interface PlanTemplateLesson {
  /** Argomento come compare in agenda. */
  topic: string;
  explanation: string;
  exercises: string;
  hours: number;
  activities: PlanTemplateActivity[];
}

export interface PlanTemplateUnit {
  key: string;
  title: string;
  term: TermType;
  track?: Lane;
  continuationOf?: string;
  priority: UnitPriority;
  explanationSummary: string;
  exercisesSummary: string;
  lessons: PlanTemplateLesson[];
}

/** Una casella del calendario dell'anno salvato, in ordine. */
export interface PlanTemplateEvent {
  lane: Lane;
  kind: 'lezione' | 'prova' | 'libera';
  /** Unità della lezione (chiave in `units`). */
  unitKey?: string;
  /** Periodo (trimestre/pentamestre) della casella nell'anno salvato. */
  term?: TermType;
  /** Data e ora originali. */
  date: string;
  time?: string;
  hours: number;
}

export interface PlanTemplateAssessment {
  key: string;
  title: string;
  kind: AssessmentKind;
  scope?: AssessmentScope;
  purpose?: AssessmentPurpose;
  parentKey?: string;
  unitKeys: string[];
  durationMinutes?: number;
  participantsNote?: string;
  /** Posizione nella sequenza delle caselle (indice in `events`). */
  eventIndex: number;
  date: string;
}

export interface PlanTemplate {
  format: typeof PLAN_TEMPLATE_FORMAT;
  version: 1;
  exportedAt: string;
  className: string;
  subject: string;
  schoolYearStart: string;
  settings: {
    teachingProfile?: TeachingProfile;
    reserveEveryNWeeks?: number;
    correctionDeadlineDays?: number;
    minVerificheTrimestre: number;
    minVerifichePentamestre: number;
    tracks?: {
      primaryLabel: string;
      secondaryLabel: string;
      dayAssignments: ParallelTracksConfig['dayAssignments'];
      /** Periodi in cui tutte le ore vanno a un filone. */
      periodOverrides?: TrackPeriodOverride[];
      /** Caselle occupate prima che i due filoni partano in parallelo. */
      eventsBeforeSplit: number;
    };
  };
  units: PlanTemplateUnit[];
  events: PlanTemplateEvent[];
  assessments: PlanTemplateAssessment[];
}

const byDateTime = (a: LessonSlot, b: LessonSlot) =>
  a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date);

const isAssessmentOnly = (l: LessonSlot) => {
  const acts = getLessonActivities(l);
  return acts.length > 0 && acts.every((a) => a.linkedAssessmentId || ACTIVITY_META[a.kind].isAssessment);
};

/** Salva la programmazione della classe così come appare ora in agenda. */
export function buildPlanTemplate(
  classRoom: ClassRoom,
  allUnits: DidacticUnit[],
  allLessons: LessonSlot[],
  allAssessments: Assessment[],
): PlanTemplate {
  const units = allUnits
    .filter((u) => u.classId === classRoom.id && !u.deleted)
    .sort((a, b) => a.order - b.order);
  const unitById = new Map(units.map((u) => [u.id, u]));
  const keyOf = new Map(units.map((u, i) => [u.id, `u${i + 1}`]));
  const assessments = allAssessments.filter((a) => a.classId === classRoom.id && !a.deleted);
  const asmtById = new Map(assessments.map((a) => [a.id, a]));

  const lessons = allLessons
    .filter(
      (l) =>
        l.classId === classRoom.id &&
        !l.deleted &&
        l.status !== 'da_riprogrammare' &&
        l.status !== 'annullata',
    )
    .sort(byDateTime);

  const laneOfUnit = (unitId?: string | null): Lane =>
    unitId && unitById.get(unitId)?.track === 'secondary' ? 'secondary' : 'primary';
  // Filone a cui apparteneva la casella: per i giorni fissi lo decide il giorno della settimana
  // (anche se quel giorno c'era una verifica dell'altro filone), altrimenti la lezione stessa.
  const ptCfg = classRoom.parallelTracks;
  const laneOfSlot = (l: LessonSlot, fallback: Lane): Lane => {
    if (!ptCfg?.enabled || l.date < ptCfg.startDate) return fallback;
    const mode = trackModeOn(ptCfg, l.date);
    if (mode === 'primary' || mode === 'secondary') return mode;
    if (l.trackLabel) return l.trackLabel === ptCfg.secondaryLabel ? 'secondary' : 'primary';
    return fallback;
  };

  const events: PlanTemplateEvent[] = [];
  const lessonsByUnit = new Map<string, PlanTemplateLesson[]>();
  const eventOfAssessment = new Map<string, number>();

  for (const l of lessons) {
    const acts = getLessonActivities(l);
    const linked = acts.filter((a) => a.linkedAssessmentId);
    const onlyAssessment = isAssessmentOnly(l);
    const firstLinked = linked[0]?.linkedAssessmentId
      ? asmtById.get(linked[0].linkedAssessmentId)
      : undefined;
    // filone del contenuto (una verifica di algebra resta di algebra anche se cade di mercoledì)
    const lane = l.unitId
      ? laneOfUnit(l.unitId)
      : firstLinked
        ? laneOfUnit(firstLinked.unitIds[0])
        : laneOfSlot(l, 'primary');
    // un'ora libera che ospita una prova breve (es. la correzione) conta come casella di prova
    const kind: PlanTemplateEvent['kind'] =
      onlyAssessment || (!l.unitId && linked.length > 0) ? 'prova' : l.unitId ? 'lezione' : 'libera';
    const idx =
      events.push({
        lane,
        kind,
        unitKey: l.unitId ? keyOf.get(l.unitId) : undefined,
        term: l.term,
        date: l.date,
        time: l.startTime,
        hours: l.durationHours,
      }) - 1;
    for (const a of linked) {
      if (a.linkedAssessmentId && !eventOfAssessment.has(a.linkedAssessmentId)) {
        eventOfAssessment.set(a.linkedAssessmentId, idx);
      }
    }
    if (kind === 'lezione' && l.unitId && unitById.has(l.unitId)) {
      const list = lessonsByUnit.get(l.unitId) ?? [];
      list.push({
        topic: l.lessonTopic,
        explanation: l.explanationPlan,
        exercises: l.exercisesPlan,
        hours: l.durationHours,
        activities: acts
          .filter((a) => !a.linkedAssessmentId)
          .map((a) => ({ kind: a.kind, minutes: a.minutes, description: a.description })),
      });
      lessonsByUnit.set(l.unitId, list);
    }
  }

  const tUnits: PlanTemplateUnit[] = units.map((u) => {
    const fromLessons = lessonsByUnit.get(u.id) ?? [];
    // Unità senza lezioni in calendario (es. non entrate nell'anno): si tengono i suoi argomenti
    const fallback: PlanTemplateLesson[] = u.subtopics
      .filter((s) => !s.dropped)
      .map((s) => ({
        topic: s.title,
        explanation: s.explanation,
        exercises: s.exercises,
        hours: Math.max(1, s.estimatedHours || 1),
        activities: [],
      }));
    return {
      key: keyOf.get(u.id)!,
      title: u.title,
      term: u.term,
      track: u.track === 'secondary' ? 'secondary' : u.track === 'primary' ? 'primary' : undefined,
      continuationOf: u.continuationOf ? keyOf.get(u.continuationOf) : undefined,
      priority: u.priority,
      explanationSummary: u.explanationSummary,
      exercisesSummary: u.exercisesSummary,
      lessons: fromLessons.length > 0 ? fromLessons : fallback,
    };
  });

  const asmtKey = new Map(assessments.map((a, i) => [a.id, `a${i + 1}`]));
  const tAssessments: PlanTemplateAssessment[] = assessments
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
    .map((a) => {
      let eventIndex = eventOfAssessment.get(a.id);
      if (eventIndex === undefined) {
        // prova non collegata a una lezione: la prima casella dal suo giorno in poi
        const i = events.findIndex((e) => e.date >= a.scheduledDate);
        eventIndex = i >= 0 ? i : Math.max(0, events.length - 1);
      }
      return {
        key: asmtKey.get(a.id)!,
        title: a.title,
        kind: a.kind,
        scope: a.scope,
        purpose: a.purpose,
        parentKey: a.parentAssessmentId ? asmtKey.get(a.parentAssessmentId) : undefined,
        unitKeys: a.unitIds.map((id) => keyOf.get(id)).filter((k): k is string => Boolean(k)),
        durationMinutes: a.durationMinutes,
        participantsNote: a.participantsNote,
        eventIndex,
        date: a.scheduledDate,
      };
    });

  const pt = classRoom.parallelTracks;
  const tracks =
    pt?.enabled && units.some((u) => u.track === 'secondary')
      ? {
          primaryLabel: pt.primaryLabel,
          secondaryLabel: pt.secondaryLabel,
          dayAssignments: pt.dayAssignments,
          periodOverrides: pt.periodOverrides?.length ? pt.periodOverrides : undefined,
          // i filoni partono davvero con la prima lezione del 2° filone (non prima)
          eventsBeforeSplit: Math.max(
            events.filter((e) => e.date < pt.startDate).length,
            Math.max(0, events.findIndex((e) => e.lane === 'secondary' && e.kind !== 'libera')),
          ),
        }
      : undefined;

  return {
    format: PLAN_TEMPLATE_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    className: classRoom.name,
    subject: classRoom.subject,
    schoolYearStart: classRoom.calendar.schoolYearStart,
    settings: {
      teachingProfile: classRoom.teachingProfile,
      reserveEveryNWeeks: classRoom.reserveEveryNWeeks,
      correctionDeadlineDays: classRoom.correctionDeadlineDays,
      minVerificheTrimestre: classRoom.minVerificheTrimestre,
      minVerifichePentamestre: classRoom.minVerifichePentamestre,
      tracks,
    },
    units: tUnits,
    events,
    assessments: tAssessments,
  };
}

export function parsePlanTemplate(text: string): PlanTemplate {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Il file non è una programmazione salvata da Cattedra.');
  }
  const t = data as PlanTemplate;
  if (!t || t.format !== PLAN_TEMPLATE_FORMAT || !Array.isArray(t.units) || !Array.isArray(t.events)) {
    throw new Error('Il file non è una programmazione salvata da Cattedra.');
  }
  return t;
}

export interface AppliedPlanTemplate {
  parallelTracks?: ParallelTracksConfig;
  settings: Pick<
    ClassRoom,
    'teachingProfile' | 'reserveEveryNWeeks' | 'correctionDeadlineDays' | 'minVerificheTrimestre' | 'minVerifichePentamestre'
  >;
  units: DidacticUnit[];
  assessments: Assessment[];
  /** Caselle che non trovano posto nel nuovo calendario (meno giorni di scuola). */
  unplaced: number;
}

/**
 * Rimette la programmazione salvata sul calendario della classe (anche di un altro anno):
 * stesse lezioni nello stesso ordine, ciascun filone nei suoi giorni, prove nelle stesse
 * posizioni della sequenza.
 */
export function applyPlanTemplate(input: {
  template: PlanTemplate;
  classRoom: ClassRoom;
  holidays: HolidayExclusion[];
  now: number;
}): AppliedPlanTemplate {
  const { template, classRoom, holidays, now } = input;
  const cal = classRoom.calendar;

  // 1. Filoni: giorni del docente (se già impostati) o quelli salvati
  const savedTracks = template.settings.tracks;
  const current = classRoom.parallelTracks;
  const trackCfg = savedTracks
    ? {
        primaryLabel: savedTracks.primaryLabel,
        secondaryLabel: savedTracks.secondaryLabel,
        dayAssignments:
          current?.enabled && Object.keys(current.dayAssignments ?? {}).length > 0
            ? current.dayAssignments
            : savedTracks.dayAssignments,
        periodOverrides: cleanPeriodOverrides(
          current?.enabled && current.periodOverrides?.length
            ? current.periodOverrides
            : savedTracks.periodOverrides,
        ),
      }
    : undefined;

  // 2. Ripercorre le caselle salvate sul nuovo calendario
  const slots = buildTeachingSlots(classRoom, holidays, cal.schoolYearStart, cal.pentamestreEnd).sort(
    (a, b) => (a.date === b.date ? a.startTime.localeCompare(b.startTime) : a.date.localeCompare(b.date)),
  );
  const events = template.events;
  const newDate: (string | undefined)[] = new Array(events.length).fill(undefined);
  let splitDate: string | undefined;
  // le ore libere le rigenera il calendario: non occupano caselle
  const isContent = (i: number) => events[i].kind !== 'libera';

  // Più prove nella stessa casella dell'anno salvato restano insieme
  const twinsOf = (i: number) =>
    events
      .map((e, j) => j)
      .filter(
        (j) =>
          j !== i &&
          events[j].kind !== 'libera' &&
          events[j].date === events[i].date &&
          (events[j].time ?? '') === (events[i].time ?? ''),
      );
  const assign = (i: number, date: string) => {
    newDate[i] = date;
    for (const j of twinsOf(i)) newDate[j] = date;
  };
  // una lezione del pentamestre non va prima dell'inizio del pentamestre (e viceversa)
  const fits = (i: number, si: number) => !events[i].term || events[i].term === slots[si].term;
  const placeSequential = (from: number, to: number, startSlot: number) => {
    let si = startSlot;
    for (let i = from; i < to; i++) {
      if (!isContent(i) || newDate[i]) continue;
      while (si < slots.length && !fits(i, si)) si++;
      if (si >= slots.length) break;
      assign(i, slots[si++].date);
    }
    return si;
  };
  if (!trackCfg) {
    placeSequential(0, events.length, 0);
  } else {
    // Prima della prima lezione del 2° filone tutto procede in ordine (anche per file salvati
    // con una data di partenza dei filoni anticipata)
    const firstSecondary = events.findIndex((e) => e.lane === 'secondary' && e.kind !== 'libera');
    const before = Math.min(
      Math.max(savedTracks!.eventsBeforeSplit, firstSecondary >= 0 ? firstSecondary : 0),
      events.length,
    );
    let si = placeSequential(0, before, 0);
    // Dopo la partenza dei filoni: ogni filone nei suoi giorni; una prova cade a tante caselle
    // dalla lezione precedente quante ne aveva nell'anno salvato.
    const queues: Record<Lane, number[]> = { primary: [], secondary: [] };
    const prevOf = new Map<number, { pred: number; gap: number }>();
    let lastContent = -1;
    for (let i = 0; i < before; i++) if (isContent(i)) lastContent = i;
    for (let i = before; i < events.length; i++) {
      if (!isContent(i)) continue;
      const e = events[i];
      if (e.kind === 'prova') {
        let pred = -1;
        for (let j = i - 1; j >= 0; j--) {
          if (isContent(j) && (events[j].lane === e.lane || j <= lastContent)) {
            pred = j;
            break;
          }
        }
        prevOf.set(i, { pred, gap: pred >= 0 ? Math.max(1, i - pred) : 1 });
      }
      queues[e.lane].push(i);
    }
    const slotOfEvent = new Map<number, number>();
    for (let i = 0; i < before; i++) {
      if (newDate[i]) slotOfEvent.set(i, slots.findIndex((x) => x.date === newDate[i]));
    }
    let turn: Lane = 'primary';
    const testDue = (idx: number, at: number) => {
      const info = prevOf.get(idx);
      if (!info || info.pred < 0) return true;
      const ps = slotOfEvent.get(info.pred);
      return ps !== undefined && at >= ps + info.gap;
    };
    for (; si < slots.length; si++) {
      for (const l of ['primary', 'secondary'] as Lane[]) queues[l] = queues[l].filter((x) => !newDate[x]);
      if (queues.primary.length === 0 && queues.secondary.length === 0) break;
      const slot = slots[si];
      if (!splitDate) splitDate = slot.date;
      // una prova arrivata al suo turno ha la precedenza, in qualunque giorno
      const dueLane = (['primary', 'secondary'] as Lane[]).find(
        (l) =>
          queues[l].length > 0 &&
          events[queues[l][0]].kind === 'prova' &&
          fits(queues[l][0], si) &&
          testDue(queues[l][0], si),
      );
      let lane: Lane | undefined = dueLane;
      if (!lane) {
        const mode = trackModeOn(trackCfg, slot.date);
        let want: Lane;
        if (mode === 'alternato') {
          want = turn;
          turn = turn === 'primary' ? 'secondary' : 'primary';
        } else {
          want = mode;
        }
        const other: Lane = want === 'primary' ? 'secondary' : 'primary';
        const usable = (l: Lane) =>
          queues[l].length > 0 && events[queues[l][0]].kind !== 'prova' && fits(queues[l][0], si);
        // un filone che ha finito le lezioni del periodo lascia i suoi giorni all'altro
        const doneForTerm = (l: Lane) => queues[l].length === 0 || !fits(queues[l][0], si);
        // …e così anche quando le sue lezioni sono finite e aspetta solo la verifica
        const waitingTest = (l: Lane) => queues[l].length > 0 && events[queues[l][0]].kind === 'prova';
        lane = usable(want)
          ? want
          : (doneForTerm(want) || waitingTest(want)) && usable(other)
            ? other
            : undefined;
      }
      if (!lane) continue;
      const idx = queues[lane].shift()!;
      assign(idx, slot.date);
      slotOfEvent.set(idx, si);
      for (const j of twinsOf(idx)) {
        slotOfEvent.set(j, si);
        for (const l of ['primary', 'secondary'] as Lane[]) queues[l] = queues[l].filter((x) => x !== j);
      }
    }
    if (!splitDate) splitDate = slots[Math.min(si, slots.length - 1)]?.date ?? cal.schoolYearStart;
  }
  const unplaced = newDate.filter((d, i) => !d && isContent(i)).length;

  // 3. Unità: ogni lezione salvata diventa un argomento, con le sue attività
  const idOf = new Map<string, string>();
  template.units.forEach((u, i) => idOf.set(u.key, `u-${classRoom.id}-${now}-${i}`));
  const firstEventDateOfUnit = new Map<string, string>();
  const termOf = (date: string | undefined, fallback: TermType): TermType =>
    date ? (date >= cal.pentamestreStart ? 'pentamestre' : 'trimestre') : fallback;

  const units: DidacticUnit[] = template.units.map((u, i) => {
    const unitId = idOf.get(u.key)!;
    return {
      id: unitId,
      classId: classRoom.id,
      order: u.continuationOf ? i + 0.5 : i + 1,
      title: u.title,
      term: u.term,
      plannedHours: Math.max(1, Math.round(u.lessons.reduce((t, l) => t + l.hours, 0))),
      completedHours: 0,
      priority: u.priority,
      prerequisites: [],
      explanationSummary: u.explanationSummary,
      exercisesSummary: u.exercisesSummary,
      subtopics: u.lessons.map((l, j) => ({
        id: `sub-${now}-${i}-${j}`,
        title: l.topic,
        explanation: l.explanation,
        exercises: l.exercises,
        estimatedHours: Math.max(1, l.hours),
        activities: l.activities.length > 0 ? l.activities : undefined,
      })),
      continuationOf: u.continuationOf ? idOf.get(u.continuationOf) : undefined,
      status: 'da_iniziare',
      track: u.track,
      updatedAt: now,
      version: 1,
    };
  });
  // numerazione continua (le parti di proseguimento non contano)
  let shown = 0;
  for (const u of units) {
    if (u.continuationOf) {
      u.order = shown + 0.5;
    } else {
      shown += 1;
      u.order = shown;
    }
  }

  // periodo dell'unità secondo il nuovo calendario (data della sua prima lezione)
  template.events.forEach((e, i) => {
    if (e.kind === 'lezione' && e.unitKey && newDate[i] && !firstEventDateOfUnit.has(e.unitKey)) {
      firstEventDateOfUnit.set(e.unitKey, newDate[i]!);
    }
  });
  units.forEach((u, i) => {
    const key = template.units[i].key;
    u.term = termOf(firstEventDateOfUnit.get(key), template.units[i].term);
  });

  // 4. Prove nelle stesse posizioni della sequenza
  const aIdOf = new Map<string, string>();
  template.assessments.forEach((a, i) => aIdOf.set(a.key, `asmt-${classRoom.id}-${now}-${i}`));
  const termEndOf = (term: TermType) => (term === 'trimestre' ? cal.trimestreEnd : cal.pentamestreEnd);
  // Nello stesso anno scolastico le prove restano nei giorni in cui erano (se sono giorni di
  // lezione): le lezioni si dispongono intorno. In un altro anno seguono la sequenza.
  const sameYear = template.schoolYearStart === cal.schoolYearStart;
  const slotDates = new Set(slots.map((x) => x.date));
  const assessments: Assessment[] = template.assessments.flatMap((a) => {
    const date = sameYear && slotDates.has(a.date) ? a.date : newDate[a.eventIndex];
    if (!date) return [];
    const term = termOf(date, 'trimestre');
    const termEndDate = termEndOf(term);
    return [
      {
        id: aIdOf.get(a.key)!,
        classId: classRoom.id,
        term,
        title: a.title,
        kind: a.kind,
        scope: a.scope,
        scheduledDate: date,
        termEndDate,
        daysBeforeTermEnd: Math.round(
          (new Date(`${termEndDate}T00:00:00Z`).getTime() - new Date(`${date}T00:00:00Z`).getTime()) /
            86_400_000,
        ),
        unitIds: a.unitKeys.map((k) => idOf.get(k)).filter((x): x is string => Boolean(x)),
        status: 'pianificata',
        purpose: a.purpose,
        parentAssessmentId: a.parentKey ? aIdOf.get(a.parentKey) : undefined,
        durationMinutes: a.durationMinutes,
        participantsNote: a.participantsNote,
        updatedAt: now,
        version: 1,
      } as Assessment,
    ];
  });

  return {
    parallelTracks:
      trackCfg && splitDate
        ? { enabled: true, startDate: splitDate, ...trackCfg }
        : classRoom.parallelTracks,
    settings: {
      teachingProfile: template.settings.teachingProfile ?? classRoom.teachingProfile,
      reserveEveryNWeeks: template.settings.reserveEveryNWeeks ?? classRoom.reserveEveryNWeeks,
      correctionDeadlineDays: template.settings.correctionDeadlineDays ?? classRoom.correctionDeadlineDays,
      minVerificheTrimestre: template.settings.minVerificheTrimestre ?? classRoom.minVerificheTrimestre,
      minVerifichePentamestre: template.settings.minVerifichePentamestre ?? classRoom.minVerifichePentamestre,
    },
    units,
    assessments,
    unplaced,
  };
}
