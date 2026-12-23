import type {
  Assessment,
  ClassRoom,
  DidacticUnit,
  HolidayExclusion,
  LessonSlot,
  RecoveryPriorityItem,
  RescheduleSummary,
  TermType,
} from '../types/domain';
import {
  activityKindForAssessment,
  applyLinkedActivities,
  assessmentActivityDescription,
  buildTeachingActivities,
  deriveLegacyFields,
  fitActivitiesToDuration,
  getLessonActivities,
  getPurpose,
  isEmbeddedAssessment,
  isMainAssessment,
  isPracticeOnlySubtopic,
  lessonMinutes,
  lessonTypeForAssessment,
  newActivityId,
  PURPOSE_META,
  sameActivities,
  teachingHoursOf,
  type TeachingPhase,
  withoutExplanation,
} from './activities';
import type { LessonActivity } from '../types/domain';
import { getCorrectionTasks, mondayOf } from './agenda';
import { periodLabel } from './periods';

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(iso: string, days: number): string {
  const dt = parseIsoDate(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatIsoDate(dt);
}

export function diffDays(laterIso: string, earlierIso: string): number {
  const a = parseIsoDate(laterIso).getTime();
  const b = parseIsoDate(earlierIso).getTime();
  return Math.round((a - b) / (1000 * 60 * 60 * 24));
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatItalianDate(iso: string): string {
  if (!iso) return '';
  const dt = parseIsoDate(iso);
  return dt.toLocaleDateString('it-IT', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  });
}

interface RawTeachingSlot {
  date: string;
  startTime: string;
  hours: number;
  term: TermType;
}

export interface AvailableAssessmentSlot {
  date: string;
  startTime: string;
  hours: number;
  term: TermType;
  daysBeforeTermEnd: number;
  respectsLeadBuffer: boolean;
}

export function isDateInHolidays(
  iso: string,
  classId: string,
  holidays: HolidayExclusion[],
): HolidayExclusion | null {
  for (const h of holidays) {
    if (h.deleted) continue;
    if (h.classId !== 'ALL' && h.classId !== classId) continue;
    if (iso >= h.startDate && iso <= h.endDate) {
      return h;
    }
  }
  return null;
}

export function buildTeachingSlots(
  classRoom: ClassRoom,
  holidays: HolidayExclusion[],
  fromDate: string,
  toDate: string,
): RawTeachingSlot[] {
  const slots: RawTeachingSlot[] = [];
  const start = fromDate > classRoom.calendar.schoolYearStart
    ? fromDate
    : classRoom.calendar.schoolYearStart;
  const end = toDate < classRoom.calendar.pentamestreEnd
    ? toDate
    : classRoom.calendar.pentamestreEnd;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    return slots;
  }
  if (start > end) return slots;

  const scheduleByDay = new Map(
    classRoom.weeklySchedule.map((w) => [w.dayOfWeek, w]),
  );

  let cursor = parseIsoDate(start);
  const endDt = parseIsoDate(end);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(endDt.getTime())) {
    return slots;
  }

  let guardDays = 0;
  while (cursor.getTime() <= endDt.getTime() && guardDays < 450) {
    guardDays++;
    const iso = formatIsoDate(cursor);
    const jsDay = cursor.getUTCDay(); // 0=Sun, 1=Mon..6=Sat

    if (jsDay >= 1 && jsDay <= 6) {
      const slotCfg = scheduleByDay.get(jsDay as 1 | 2 | 3 | 4 | 5 | 6);
      if (slotCfg && slotCfg.hours > 0) {
        let term: TermType | null = null;
        if (iso <= classRoom.calendar.trimestreEnd) {
          term = 'trimestre';
        } else if (
          iso >= classRoom.calendar.pentamestreStart &&
          iso <= classRoom.calendar.pentamestreEnd
        ) {
          term = 'pentamestre';
        }

        if (term && !isDateInHolidays(iso, classRoom.id, holidays)) {
          slots.push({
            date: iso,
            startTime: slotCfg.startTime || '08:00',
            hours: slotCfg.hours,
            term,
          });
        }
      }
    }

    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return slots;
}

/**
 * Prima data di lezione della classe a partire da `fromDate` (inclusa).
 * Se non ce ne sono, restituisce `fromDate`.
 */
export function firstTeachingDateOnOrAfter(
  classRoom: ClassRoom,
  holidays: HolidayExclusion[],
  fromDate: string,
): string {
  const slots = buildTeachingSlots(
    classRoom,
    holidays,
    fromDate,
    classRoom.calendar.pentamestreEnd,
  );
  return slots[0]?.date ?? fromDate;
}

export function computeUnitPriorityScore(
  unit: DidacticUnit,
  allUnits: DidacticUnit[],
  assessments: Assessment[],
  referenceDate: string,
): number {
  let score = 0;

  // 1. Curricular tier weight
  if (unit.priority === 'essenziale') score += 45;
  else if (unit.priority === 'standard') score += 25;
  else score += 10;

  // 2. Prerequisite fan-out (how many subsequent units depend on this one)
  const dependents = allUnits.filter(
    (other) =>
      other.id !== unit.id &&
      !other.deleted &&
      other.prerequisites.some(
        (p) =>
          p.toLowerCase().includes(unit.title.toLowerCase()) ||
          p === unit.id,
      ),
  ).length;
  score += Math.min(24, dependents * 8);

  // 3. Upcoming assessment proximity
  const linkedTests = assessments.filter(
    (a) =>
      !a.deleted &&
      isMainAssessment(a) &&
      a.status !== 'svolta' &&
      (a.unitIds.includes(unit.id) || a.term === unit.term),
  );
  let nearestDays = 999;
  for (const t of linkedTests) {
    const d = diffDays(t.scheduledDate, referenceDate);
    if (d >= 0 && d < nearestDays) nearestDays = d;
  }
  if (nearestDays <= 21) score += 20;
  else if (nearestDays <= 35) score += 12;
  else score += 4;

  // 4. Accumulated delay urgency
  if (unit.status === 'in_ritardo') score += 11;

  return Math.min(100, score);
}

export interface ReplanInput {
  classRoom: ClassRoom;
  units: DidacticUnit[];
  existingLessons: LessonSlot[];
  existingAssessments: Assessment[];
  holidays: HolidayExclusion[];
  anchorDate: string;
  triggerReason?: string;
  forceRedistributeAssessments?: boolean;
  skipDelayShift?: boolean;
}

export interface ReplanOutput {
  units: DidacticUnit[];
  lessonsToUpsert: LessonSlot[];
  lessonsToDeleteIds: string[];
  assessments: Assessment[];
  summary: RescheduleSummary;
}

export function getAvailableAssessmentDates(
  classRoom: ClassRoom,
  holidays: HolidayExclusion[],
  term: TermType,
): AvailableAssessmentSlot[] {
  const leadDays = classRoom.calendar.verificationLeadDays || 21;
  const termEnd =
    term === 'trimestre'
      ? classRoom.calendar.trimestreEnd
      : classRoom.calendar.pentamestreEnd;
  const allSlots = buildTeachingSlots(
    classRoom,
    holidays,
    classRoom.calendar.schoolYearStart,
    classRoom.calendar.pentamestreEnd,
  ).filter((s) => s.term === term);

  return allSlots.map((s) => {
    const daysBeforeTermEnd = diffDays(termEnd, s.date);
    return {
      ...s,
      daysBeforeTermEnd,
      respectsLeadBuffer: daysBeforeTermEnd >= leadDays,
    };
  });
}

export function suggestAssessmentDatesForTerm(
  classRoom: ClassRoom,
  holidays: HolidayExclusion[],
  term: TermType,
  count: number,
  excludeDates: string[] = [],
): string[] {
  if (count <= 0) return [];
  const slots = getAvailableAssessmentDates(classRoom, holidays, term);
  const safeSlots = slots.filter((s) => s.respectsLeadBuffer);
  const pool = safeSlots.length >= count ? safeSlots : slots;
  if (pool.length === 0) return [];

  // Skip initial warm-up ~22% of lessons when enough slots exist
  const warmupOffset =
    pool.length > Math.max(3, count + 2)
      ? Math.min(Math.max(2, Math.floor(pool.length * 0.22)), pool.length - count)
      : pool.length > 2
        ? 1
        : 0;
  const eligible = pool.slice(warmupOffset);
  const used = new Set(excludeDates);
  const picked: string[] = [];

  for (let i = 0; i < count; i++) {
    const ratio =
      count === 1 ? 0.65 : 0.2 + (i / Math.max(1, count - 1)) * 0.72;
    const avail = eligible.filter((s) => !used.has(s.date));
    const fallback = pool.filter((s) => !used.has(s.date));
    const source = avail.length > 0 ? avail : fallback;
    if (source.length === 0) break;
    const idx = Math.min(
      source.length - 1,
      Math.max(0, Math.round((source.length - 1) * ratio)),
    );
    const chosen = source[idx];
    picked.push(chosen.date);
    used.add(chosen.date);
  }
  return picked.sort();
}

export function replanClassSchedule(input: ReplanInput): ReplanOutput {
  const now = Date.now();
  const {
    classRoom,
    units,
    existingLessons,
    existingAssessments,
    holidays,
    anchorDate,
    triggerReason,
    forceRedistributeAssessments,
    skipDelayShift,
  } = input;

  const activeUnits = units
    .filter((u) => u.classId === classRoom.id && !u.deleted)
    .sort((a, b) => a.order - b.order);

  const manuallyCompletedUnitIds = new Set(
    activeUnits.filter((u) => u.manuallyCompleted).map((u) => u.id),
  );

  // 1. Preserve historical/past lessons, logged lessons, future skips, AND teacher-customized future lessons
  const lockedLessons: LessonSlot[] = [];
  const disposableLessonIds: string[] = [];

  for (const lesson of existingLessons) {
    if (lesson.classId !== classRoom.id || lesson.deleted) continue;
    const isPastLesson = lesson.date < anchorDate;
    const isLoggedCompletedOrPartial =
      lesson.status === 'svolta' || lesson.status === 'parziale';
    const isSkippedLesson = lesson.status === 'da_riprogrammare';
    const isManuallyEditedFuture =
      Boolean(lesson.manuallyEdited) &&
      lesson.status === 'programmata' &&
      lesson.date >= anchorDate &&
      (!lesson.unitId || !manuallyCompletedUnitIds.has(lesson.unitId));

    if (
      isPastLesson ||
      isLoggedCompletedOrPartial ||
      isSkippedLesson ||
      isManuallyEditedFuture
    ) {
      lockedLessons.push(lesson);
    } else {
      disposableLessonIds.push(lesson.id);
    }
  }

  // Count completed hours, recent skipped hours, and manually reserved future hours per unit
  const completedHoursByUnit = new Map<string, number>();
  const manualPlannedHoursByUnit = new Map<string, number>();
  const latestManualDateByUnit = new Map<string, string>();
  const skippedUnitIds = new Set<string>();
  const recentSkipCutoff = addDays(anchorDate, -21);
  let missedHoursCount = 0;
  // Argomenti già trattati (o fissati in lezioni modificate a mano): non si ripropongono
  const doneSubtopicIds = new Set<string>();
  const unitsWithTrackedTopics = new Set<string>();
  for (const lesson of lockedLessons) {
    if (!lesson.unitId || !lesson.subtopicIds?.length) continue;
    unitsWithTrackedTopics.add(lesson.unitId);
    const counts =
      lesson.status === 'svolta' ||
      (lesson.status === 'programmata' &&
        (lesson.date < anchorDate || Boolean(lesson.manuallyEdited)));
    if (counts) lesson.subtopicIds.forEach((id) => doneSubtopicIds.add(id));
    if (lesson.status === 'parziale') {
      // lezione svolta in parte: l'ultimo argomento prosegue nella lezione successiva
      lesson.subtopicIds.slice(0, -1).forEach((id) => doneSubtopicIds.add(id));
    }
  }

  for (const lesson of lockedLessons) {
    if (lesson.status === 'da_riprogrammare') {
      if (lesson.date >= recentSkipCutoff) {
        missedHoursCount += lesson.durationHours;
        if (lesson.unitId) skippedUnitIds.add(lesson.unitId);
      }
      continue;
    }
    if (lesson.status === 'annullata') {
      continue;
    }
    if (
      lesson.manuallyEdited &&
      lesson.status === 'programmata' &&
      lesson.date >= anchorDate
    ) {
      if (lesson.unitId) {
        manualPlannedHoursByUnit.set(
          lesson.unitId,
          (manualPlannedHoursByUnit.get(lesson.unitId) ?? 0) +
            lesson.durationHours,
        );
        const prevDate = latestManualDateByUnit.get(lesson.unitId);
        if (!prevDate || lesson.date > prevDate) {
          latestManualDateByUnit.set(lesson.unitId, lesson.date);
        }
      }
      continue;
    }
    if (lesson.unitId) {
      if (lesson.status === 'svolta' || lesson.status === 'parziale') {
        const ratio = lesson.status === 'svolta' ? 1 : (lesson.completionRatio ?? 0.5);
        const earned = teachingHoursOf(lesson) * ratio;
        completedHoursByUnit.set(
          lesson.unitId,
          (completedHoursByUnit.get(lesson.unitId) ?? 0) + earned,
        );
        if (lesson.status === 'parziale' && lesson.date >= recentSkipCutoff) {
          missedHoursCount += lesson.durationHours * (1 - ratio);
          skippedUnitIds.add(lesson.unitId);
        }
      } else if (
        lesson.status === 'programmata' &&
        lesson.date < anchorDate &&
        (lesson.lessonType === 'standard' || lesson.lessonType === 'recupero')
      ) {
        // Past unlogged scheduled teaching lessons before anchorDate count as taught unless explicitly marked skipped
        completedHoursByUnit.set(
          lesson.unitId,
          (completedHoursByUnit.get(lesson.unitId) ?? 0) + teachingHoursOf(lesson),
        );
      }
    }
  }

  // Full-year slots let us determine warm-up windows accurately regardless of anchorDate
  const allYearSlots = buildTeachingSlots(
    classRoom,
    holidays,
    classRoom.calendar.schoolYearStart,
    classRoom.calendar.pentamestreEnd,
  );

  // Future slots from anchorDate (excluding dates already logged)
  const lockedDates = new Set(lockedLessons.map((l) => l.date));
  const futureSlotsAll = buildTeachingSlots(
    classRoom,
    holidays,
    anchorDate,
    classRoom.calendar.pentamestreEnd,
  ).filter((s) => !lockedDates.has(s.date));

  // 2. Ensure minimum assessments per period & enforce 3-week (21 days) buffer before period end
  const leadDays = classRoom.calendar.verificationLeadDays || 21;
  const activeAssessments = existingAssessments
    .filter((a) => a.classId === classRoom.id && !a.deleted)
    .map((a) => ({ ...a }));

  const shiftedAssessments: RescheduleSummary['shiftedAssessments'] = [];
  const alerts: RescheduleSummary['alerts'] = [];

  const ensureTermAssessments = (term: TermType, minCount: number, termEnd: string) => {
    const termSlots = futureSlotsAll.filter((s) => s.term === term);
    const cutoffDate = addDays(termEnd, -leadDays);
    const validPreDeadlineSlots = termSlots.filter((s) => s.date <= cutoffDate);

    const termAssessments = activeAssessments
      .filter((a) => a.term === term)
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));

    const mainTermCount = termAssessments.filter(isMainAssessment).length;
    if (mainTermCount < minCount && activeUnits.length > 0) {
      const missing = minCount - mainTermCount;
      const termLabel = periodLabel(classRoom, term);
      alerts.push({
        type: 'test_deadline',
        title: `Verifiche da configurare (${termLabel}) — ${classRoom.name}`,
        message: `Mancano ${missing} ${missing === 1 ? 'verifica' : 'verifiche'} su ${minCount} previste per il ${termLabel}. Scegli come, quando e su quali argomenti svolgerle.`,
      });
    }

    // Preserve teacher-configured assessment dates strictly.
    // Only shift an assessment automatically if:
    //  1) a holiday/closure overlaps its date, OR
    //  2) missed hours triggered delay adjustment (!skipDelayShift && missedHoursCount > 0).
    // Never move a teacher's date for 21-day buffer warnings or custom weekdays.
    const usedAssessmentDates = new Set<string>();
    for (let idx = 0; idx < termAssessments.length; idx++) {
      const asmt = termAssessments[idx];
      if (asmt.status === 'svolta') {
        usedAssessmentDates.add(asmt.scheduledDate);
        continue;
      }

      const oldDate = asmt.scheduledDate;
      let targetDate = asmt.scheduledDate;
      const isHolidayCollision = Boolean(
        isDateInHolidays(targetDate, classRoom.id, holidays),
      );

      // Never overwrite a teacher-configured assessment date on routine skips; only auto-relocate on holiday collision or explicit redistribution.
      const shouldRedistribute =
        isMainAssessment(asmt) &&
        Boolean(forceRedistributeAssessments) &&
        !skipDelayShift &&
        missedHoursCount > 0 &&
        asmt.kind === 'scritta' &&
        targetDate >= anchorDate &&
        targetDate < cutoffDate;

      const needsRelocation =
        isHolidayCollision || shouldRedistribute;

      if (needsRelocation && termSlots.length > 0) {
        const candidatePool =
          asmt.kind === 'scritta' && validPreDeadlineSlots.length > 0
            ? validPreDeadlineSlots
            : termSlots;
        const eligiblePool = candidatePool.filter(
          (s) => !usedAssessmentDates.has(s.date),
        );

        let chosen: RawTeachingSlot | undefined;
        if (eligiblePool.length > 0) {
          if (shouldRedistribute) {
            chosen = eligiblePool.find((s) => s.date > oldDate);
          } else if (isHolidayCollision) {
            chosen = eligiblePool.reduce((best, slot) => {
              const bestDist = Math.abs(diffDays(best.date, oldDate));
              const currDist = Math.abs(diffDays(slot.date, oldDate));
              if (currDist !== bestDist) return currDist < bestDist ? slot : best;
              return slot.date > best.date ? slot : best;
            }, eligiblePool[0]);
          }
        }

        if (chosen) {
          targetDate = chosen.date;
        }
      }

      const daysLeftBeforeEnd = diffDays(termEnd, targetDate);
      const withinThreeWeeksWarning =
        isMainAssessment(asmt) &&
        asmt.kind === 'scritta' &&
        daysLeftBeforeEnd < leadDays;

      if (targetDate !== oldDate) {
        asmt.scheduledDate = targetDate;
        asmt.status = 'riprogrammata';
        asmt.rescheduleReason =
          triggerReason ||
          (isHolidayCollision
            ? 'Spostata per evitare una sospensione/vacanza in calendario'
            : 'Riprogrammata automaticamente per recupero ore perse');
        asmt.updatedAt = now;
        asmt.version += 1;

        shiftedAssessments.push({
          title: asmt.title,
          oldDate,
          newDate: targetDate,
          withinThreeWeeksWarning,
        });
      }

      asmt.termEndDate = termEnd;
      asmt.daysBeforeTermEnd = daysLeftBeforeEnd;
      usedAssessmentDates.add(asmt.scheduledDate);

      const realToday = getTodayIso();
      if (withinThreeWeeksWarning && asmt.scheduledDate >= realToday) {
        alerts.push({
          type: 'test_deadline',
          title: `Margine < 3 settimane: ${asmt.title}`,
          message: `La prova scritta del ${formatItalianDate(asmt.scheduledDate)} dista solo ${daysLeftBeforeEnd} giorni dal termine del ${periodLabel(classRoom, term).toLowerCase()}.`,
          actionDate: asmt.scheduledDate,
        });
      } else {
        const daysToTest = diffDays(asmt.scheduledDate, realToday);
        if (daysToTest >= 0 && daysToTest <= 10) {
          alerts.push({
            type: 'test_deadline',
            title: `Verifica in arrivo: ${asmt.title}`,
            message: `Programmata per ${formatItalianDate(asmt.scheduledDate)} (tra ${daysToTest} giorni).`,
            actionDate: asmt.scheduledDate,
          });
        }
      }
    }
  };

  ensureTermAssessments(
    'trimestre',
    classRoom.minVerificheTrimestre,
    classRoom.calendar.trimestreEnd,
  );
  ensureTermAssessments(
    'pentamestre',
    classRoom.minVerifichePentamestre,
    classRoom.calendar.pentamestreEnd,
  );

  // Più prove scritte nello stesso giorno per la stessa classe
  {
    const realToday = getTodayIso();
    const writtenByDate = new Map<string, Assessment[]>();
    for (const a of activeAssessments) {
      if (a.status === 'svolta' || a.scheduledDate < realToday) continue;
      if (a.kind !== 'scritta' || getPurpose(a) === 'correzione') continue;
      const list = writtenByDate.get(a.scheduledDate) ?? [];
      list.push(a);
      writtenByDate.set(a.scheduledDate, list);
    }
    for (const [date, list] of writtenByDate) {
      if (list.length < 2) continue;
      alerts.push({
        type: 'test_deadline',
        title: `Due prove scritte lo stesso giorno — ${classRoom.name}`,
        message: `Il ${formatItalianDate(date)} sono previste ${list.length} prove scritte: ${list.map((a) => a.title).join(', ')}. Valuta di spostarne una.`,
        actionDate: date,
      });
    }

    // Verifiche da correggere in scadenza o in ritardo
    for (const t of getCorrectionTasks([classRoom], activeAssessments, realToday)) {
      if (t.daysLeft > 3) continue;
      alerts.push({
        type: 'test_deadline',
        title: t.overdue
          ? `Correzione in ritardo: ${t.assessment.title}`
          : `Consegna corrette entro ${formatItalianDate(t.dueDate)}`,
        message: t.overdue
          ? `${classRoom.name}: la consegna delle prove corrette era prevista per il ${formatItalianDate(t.dueDate)}.`
          : `${classRoom.name}: ${t.assessment.title} (svolta il ${formatItalianDate(t.assessment.scheduledDate)}).`,
        actionDate: t.dueDate,
      });
    }
  }

  // Identify units closed by teacher or by conclusive assessments
  const closedByConclusiveTestUnitIds = new Set<string>();
  const conclusiveDeadlineByUnit = new Map<string, string>();
  for (const a of activeAssessments) {
    if (!isMainAssessment(a)) continue;
    const isConclusive = a.scope !== 'intermedia';
    if (!isConclusive) continue;
    if (a.status === 'svolta') {
      for (const uid of a.unitIds) closedByConclusiveTestUnitIds.add(uid);
    } else {
      for (const uid of a.unitIds) {
        const prev = conclusiveDeadlineByUnit.get(uid);
        if (!prev || a.scheduledDate < prev) {
          conclusiveDeadlineByUnit.set(uid, a.scheduledDate);
        }
      }
    }
  }

  /**
   * Argomenti dell'unità ancora da fare, nell'ordine del piano: quelli eliminati dal docente
   * e quelli già trattati non si ripropongono. Se le lezioni non registrano gli argomenti
   * (dati di versioni precedenti), si contano le ore svolte dall'inizio dell'unità.
   */
  const remainingSubtopicsOf = (u: DidacticUnit): DidacticUnit['subtopics'] | null => {
    if (u.subtopics.length === 0) return null;
    const subs = u.subtopics.filter((x) => !x.dropped);
    if (unitsWithTrackedTopics.has(u.id)) return subs.filter((x) => !doneSubtopicIds.has(x.id));
    let doneHours = completedHoursByUnit.get(u.id) ?? 0;
    const out: DidacticUnit['subtopics'] = [];
    for (const x of subs) {
      const est = Math.max(1, x.estimatedHours || 1);
      if (out.length === 0 && doneHours >= est - 0.05) {
        doneHours -= est;
        continue;
      }
      out.push(x);
    }
    return out;
  };
  const subHours = (subs: DidacticUnit['subtopics']) =>
    subs.reduce((t, x) => t + Math.max(1, x.estimatedHours || 1), 0);

  // 3. Score units & allocate future lessons per term
  const updatedUnits: DidacticUnit[] = activeUnits.map((u) => {
    const earned = completedHoursByUnit.get(u.id) ?? 0;
    const isClosedByTeacherOrTest =
      Boolean(u.manuallyCompleted) || closedByConclusiveTestUnitIds.has(u.id);
    const done = Number(
      (isClosedByTeacherOrTest && u.completedHours > earned
        ? u.completedHours
        : earned
      ).toFixed(1),
    );
    const remSubs = remainingSubtopicsOf(u);
    const remaining = isClosedByTeacherOrTest
      ? 0
      : remSubs
        ? subHours(remSubs)
        : Math.max(0, u.plannedHours - done);
    const baseStatus =
      isClosedByTeacherOrTest || remaining <= 0
        ? 'completata'
        : skippedUnitIds.has(u.id)
          ? 'in_ritardo'
          : done > 0
            ? 'in_corso'
            : 'da_iniziare';
    const score = computeUnitPriorityScore(
      { ...u, completedHours: done, status: baseStatus },
      activeUnits,
      activeAssessments,
      anchorDate,
    );
    return {
      ...u,
      completedHours: done,
      status: baseStatus,
      priorityScore: score,
      updatedAt: now,
      version: u.version + 1,
    };
  });

  const assessmentsByDate = new Map<string, Assessment[]>();
  for (const a of activeAssessments) {
    if (a.status !== 'svolta' && a.scheduledDate >= anchorDate) {
      const list = assessmentsByDate.get(a.scheduledDate) ?? [];
      list.push(a);
      assessmentsByDate.set(a.scheduledDate, list);
    }
  }

  const generatedFutureLessons: LessonSlot[] = [];
  const priorityQueue: RecoveryPriorityItem[] = [];
  const condensedUnits: string[] = [];
  const unplacedTopics: string[] = [];
  const squeezedBeforeTest: { unit: string; date: string; missing: number }[] = [];
  let totalAvailableFutureHours = 0;
  let totalRequiredUnitHours = 0;
  let recoveryLessonsCreated = 0;

  const unitTitleById = new Map(updatedUnits.map((u) => [u.id, u.title]));
  const assessmentById = new Map(activeAssessments.map((a) => [a.id, a]));

  const titlesForAssessment = (asmt: Assessment): string[] => [
    ...new Set(
      asmt.unitIds
        .map((uid) => unitTitleById.get(uid))
        .filter((t): t is string => Boolean(t)),
    ),
  ];

  const buildLinkedActivity = (asmt: Assessment, minutes: number): LessonActivity => ({
    id: newActivityId(),
    kind: activityKindForAssessment(asmt),
    minutes,
    description: assessmentActivityDescription(
      asmt,
      titlesForAssessment(asmt),
      asmt.parentAssessmentId ? assessmentById.get(asmt.parentAssessmentId) : undefined,
    ),
    linkedAssessmentId: asmt.id,
  });

  const planTermLessons = (term: TermType) => {
    const termSlots = futureSlotsAll.filter((s) => s.term === term);
    const termUnits = updatedUnits.filter((u) => u.term === term);


    const buildAssessmentLesson = (
      asmt: Assessment,
      date: string,
      startTime: string,
      durationHours: number,
    ): LessonSlot => {
      const coveredUnitTitles = titlesForAssessment(asmt);
      const unitLabel =
        coveredUnitTitles.length > 0
          ? coveredUnitTitles.join(' · ')
          : asmt.title;
      const purpose = getPurpose(asmt);
      const activities = [
        buildLinkedActivity(asmt, Math.round(durationHours * 60)),
      ];
      const legacy = deriveLegacyFields(activities);
      return {
        id: `les-${classRoom.id}-${date}-${asmt.id.slice(-4)}-${Math.random().toString(36).slice(2, 5)}`,
        classId: classRoom.id,
        date,
        startTime,
        durationHours,
        term,
        unitId: asmt.unitIds[0] ?? null,
        unitTitle: unitLabel,
        lessonTopic:
          purpose === 'ordinaria'
            ? `${asmt.title} (${asmt.kind})`
            : `${PURPOSE_META[purpose].label}: ${asmt.title}`,
        explanationPlan: legacy.explanationPlan,
        exercisesPlan: legacy.exercisesPlan,
        lessonType: lessonTypeForAssessment(asmt),
        activities,
        status: 'programmata',
        completionRatio: 0,
        updatedAt: now,
        version: 1,
      };
    };

    // Reserve assessment slots first (matching regular slots OR custom dates outside weeklySchedule)
    const teachingSlots: RawTeachingSlot[] = [];
    const placedAssessmentIds = new Set<string>();

    // Minuti di prove "brevi" (inserite dentro la lezione) per ciascuna data
    const embeddedMinutesByDate = new Map<string, number>();

    for (const slot of termSlots) {
      const slotMinutes = Math.round(slot.hours * 60);
      const dayAssessments = (assessmentsByDate.get(slot.date) ?? []).filter(
        (a) => a.term === term && !placedAssessmentIds.has(a.id),
      );
      const fullLesson = dayAssessments.filter(
        (a) => !isEmbeddedAssessment(a, slotMinutes),
      );
      const embedded = dayAssessments.filter((a) =>
        isEmbeddedAssessment(a, slotMinutes),
      );
      for (const asmt of embedded) placedAssessmentIds.add(asmt.id);

      if (fullLesson.length > 0) {
        for (const asmt of fullLesson) {
          generatedFutureLessons.push(
            buildAssessmentLesson(asmt, slot.date, slot.startTime, slot.hours),
          );
          placedAssessmentIds.add(asmt.id);
        }
      } else {
        const mins = embedded.reduce((s, a) => s + (a.durationMinutes ?? 0), 0);
        if (mins > 0) embeddedMinutesByDate.set(slot.date, mins);
        teachingSlots.push(slot);
      }
    }

    // Minuti di programma rimasti nella lezione dopo le prove brevi inserite
    const teachingHoursInSlot = (slot: RawTeachingSlot): number =>
      Math.max(0, slot.hours - (embeddedMinutesByDate.get(slot.date) ?? 0) / 60);
    // Per l'avanzamento nel programma una lezione con una prova breve conta comunque come
    // lezione intera: l'argomento previsto si fa lo stesso (es. "correzione (mezz'ora); …").
    const effectiveSlotHours = (slot: RawTeachingSlot): number =>
      teachingHoursInSlot(slot) <= 0.05 ? 0 : slot.hours;

    // Date già occupate da lezioni bloccate ancora da svolgere: le prove brevi vi verranno inserite
    const lockedPlannedDates = new Set(
      lockedLessons
        .filter((l) => l.status === 'programmata' && l.date >= anchorDate)
        .map((l) => l.date),
    );

    // Also include any teacher-configured assessment for this term whose date isn't in termSlots
    for (const asmt of activeAssessments) {
      if (
        asmt.term === term &&
        asmt.status !== 'svolta' &&
        asmt.scheduledDate >= anchorDate &&
        !placedAssessmentIds.has(asmt.id)
      ) {
        const shortMinutes = asmt.durationMinutes ?? 0;
        if (shortMinutes > 0 && lockedPlannedDates.has(asmt.scheduledDate)) {
          // Verrà inserita come attività nella lezione già programmata di quel giorno
          placedAssessmentIds.add(asmt.id);
          continue;
        }
        generatedFutureLessons.push(
          buildAssessmentLesson(
            asmt,
            asmt.scheduledDate,
            '09:00',
            shortMinutes > 0 ? Math.min(1, shortMinutes / 60) : 1,
          ),
        );
        placedAssessmentIds.add(asmt.id);
      }
    }

    // Ore di riserva: ogni N settimane l'ultima lezione della settimana resta libera
    const reserveEvery = Math.max(0, Math.floor(classRoom.reserveEveryNWeeks ?? 0));
    if (reserveEvery > 0 && teachingSlots.length > 0) {
      const yearMonday = mondayOf(classRoom.calendar.schoolYearStart);
      const lastIdxByWeek = new Map<number, number>();
      teachingSlots.forEach((s, i) => {
        const week = Math.floor(diffDays(s.date, yearMonday) / 7);
        lastIdxByWeek.set(week, i);
      });
      const reserveIdx = [...lastIdxByWeek.entries()]
        .filter(([week]) => (week + 1) % reserveEvery === 0)
        .map(([, i]) => i)
        .sort((a, b) => b - a);
      for (const i of reserveIdx) {
        const [slot] = teachingSlots.splice(i, 1);
        const minutes = Math.round(teachingHoursInSlot(slot) * 60);
        generatedFutureLessons.push({
          id: `les-${classRoom.id}-${slot.date}-r${Math.random().toString(36).slice(2, 6)}`,
          classId: classRoom.id,
          date: slot.date,
          startTime: slot.startTime,
          durationHours: slot.hours,
          term,
          unitId: null,
          unitTitle: 'Ora di riserva',
          lessonTopic: 'Ora di riserva',
          explanationPlan: '',
          exercisesPlan: 'Recupero, consolidamento o imprevisti.',
          lessonType: 'standard',
          status: 'programmata',
          completionRatio: 0,
          activities:
            minutes > 0
              ? [
                  {
                    id: newActivityId(),
                    kind: 'ora_riserva',
                    minutes,
                    description: 'Recupero, consolidamento o imprevisti.',
                  },
                ]
              : [],
          updatedAt: now,
          version: 1,
        });
      }
    }

    const availableHours = teachingSlots.reduce(
      (sum, s) => sum + effectiveSlotHours(s),
      0,
    );
    totalAvailableFutureHours += availableHours;

    const unitNeeds = termUnits
      .map((u) => {
        if (u.status === 'completata' || u.manuallyCompleted) {
          return { unit: u, remaining: 0 };
        }
        const manualHours = manualPlannedHoursByUnit.get(u.id) ?? 0;
        const remSubs = remainingSubtopicsOf(u);
        let remaining = remSubs
          ? subHours(remSubs)
          : Math.max(0, u.plannedHours - u.completedHours - manualHours);

        // If teacher manually assigned a future lesson to this unit (e.g. extending it because behind),
        // don't let earlier unedited slots jump ahead to a later unit before that manually edited date.
        const latestManualDate = latestManualDateByUnit.get(u.id);
        const deadline = conclusiveDeadlineByUnit.get(u.id);
        if (latestManualDate && !closedByConclusiveTestUnitIds.has(u.id)) {
          const bridgeHours = teachingSlots
            .filter((s) => {
              if (s.date >= latestManualDate) return false;
              if (deadline && s.date > deadline) return false;
              if (!classRoom.parallelTracks?.enabled) return true;
              const ptCfg = classRoom.parallelTracks;
              if (s.date < ptCfg.startDate) return (u.track ?? 'primary') !== 'secondary';
              const jsDay = parseIsoDate(s.date).getUTCDay() as 1 | 2 | 3 | 4 | 5 | 6;
              const mode = ptCfg.dayAssignments[jsDay] ?? 'alternato';
              if (mode === 'alternato') return true;
              return mode === (u.track ?? 'primary');
            })
            .reduce((sum, s) => sum + effectiveSlotHours(s), 0);
          const hasEarlierActiveUnit = termUnits.some(
            (prev) =>
              prev.order < u.order &&
              !prev.manuallyCompleted &&
              prev.status !== 'completata' &&
              !closedByConclusiveTestUnitIds.has(prev.id) &&
              (!classRoom.parallelTracks?.enabled ||
                (prev.track ?? 'primary') === (u.track ?? 'primary')),
          );
          if (bridgeHours > remaining && remaining > 0) {
            remaining = bridgeHours;
          } else if (
            bridgeHours > 0 &&
            manualHours > 0 &&
            u.completedHours + manualHours >= u.plannedHours &&
            !hasEarlierActiveUnit
          ) {
            remaining = Math.max(remaining, bridgeHours);
          }
        }

        if (deadline) {
          if (deadline <= anchorDate) {
            remaining = 0;
          } else {
            const maxHoursBeforeDeadline = teachingSlots
              .filter((s) => s.date <= deadline)
              .reduce((sum, s) => sum + effectiveSlotHours(s), 0);
            if (remaining > maxHoursBeforeDeadline + 0.05 && maxHoursBeforeDeadline > 0) {
              squeezedBeforeTest.push({ unit: u.title, date: deadline, missing: remaining - maxHoursBeforeDeadline });
            }
            remaining = Math.min(remaining, maxHoursBeforeDeadline);
          }
        }
        return { unit: u, remaining };
      })
      .filter((x) => x.remaining > 0)
      .sort((a, b) => a.unit.order - b.unit.order);

    const requiredHours = unitNeeds.reduce((sum, x) => sum + x.remaining, 0);
    totalRequiredUnitHours += requiredHours;

    const deficit = Math.max(0, requiredHours - availableHours);

    // Ore assegnate a ciascuna unità (poi limitate dalla capacità del periodo)
    const effectiveHoursByUnit = new Map<string, number>();
    for (const item of unitNeeds) {
      effectiveHoursByUnit.set(item.unit.id, item.remaining);
    }

    // Nessun taglio automatico: se le ore non bastano, gli argomenti in coda restano fuori
    // e il docente decide cosa eliminare (vedi avviso nel riepilogo).
    const pt = classRoom.parallelTracks;
    const parallelEnabled = Boolean(pt?.enabled);

    // Nessun ridimensionamento: le unità prendono le lezioni in ordine; se il periodo non basta,
    // gli ultimi argomenti restano fuori e il docente riceve un avviso (vedi fine periodo).
    const trimmedUnitIds = new Set<string>();

    // Ordine del piano, sempre: una lezione saltata non fa passare avanti nessuna unità.
    const orderedUnits = unitNeeds;

    for (const item of orderedUnits) {
      const score = item.unit.priorityScore ?? 50;
      const isCondensed = item.unit.status === 'condensata';
      const needsImmediateRecovery =
        skippedUnitIds.has(item.unit.id) ||
        (deficit > 0 && item.unit.priority === 'essenziale') ||
        item.unit.status === 'in_ritardo';

      priorityQueue.push({
        unitId: item.unit.id,
        unitTitle: item.unit.title,
        priority: item.unit.priority,
        priorityScore: score,
        remainingHours: effectiveHoursByUnit.get(item.unit.id) ?? item.remaining,
        recommendedAction: isCondensed
          ? 'condensare'
          : needsImmediateRecovery
            ? 'recupero_immediato'
            : 'mantenere',
        reason: isCondensed
          ? 'Argomento di approfondimento condensato per recuperare ore sulle unità essenziali.'
          : needsImmediateRecovery
            ? 'Priorità alta: recupero ore saltate o verifica imminente.'
            : 'Avanzamento regolare compatibile con il calendario residuo.',
      });
    }

    // Build cursor states for each unit (supporting sequential mode OR parallel primary/secondary tracks)
    interface UnitCursorState {
      item: (typeof orderedUnits)[number];
      allocatedHours: number;
      hoursToAssign: number;
      hoursUsedInUnit: number;
      subtopics: DidacticUnit['subtopics'];
      totalSubEst: number;
      conclusiveDate?: string;
      isRecoveryUnit: boolean;
      track: 'primary' | 'secondary';
      lastSubIdx: number;
    }

    const toCursorState = (
      item: (typeof orderedUnits)[number],
    ): UnitCursorState | null => {
      const allocatedHours = effectiveHoursByUnit.get(item.unit.id) ?? 0;
      if (allocatedHours <= 0) return null;
      let remaining = remainingSubtopicsOf(item.unit);
      if (remaining && remaining.length === 0) return null;
      if (remaining && trimmedUnitIds.has(item.unit.id)) {
        // solo gli argomenti che entrano nel periodo, uno per lezione
        const fit: typeof remaining = [];
        let acc = 0;
        for (const x of remaining) {
          acc += Math.max(1, x.estimatedHours || 1);
          if (acc > allocatedHours + 0.05) break;
          fit.push(x);
        }
        remaining = fit.length > 0 ? fit : remaining.slice(0, 1);
      }
      const subtopics =
        remaining && remaining.length > 0
          ? remaining
          : [
              {
                id: `${item.unit.id}-sub-1`,
                title: item.unit.title,
                explanation: item.unit.explanationSummary,
                exercises: item.unit.exercisesSummary,
                estimatedHours: Math.max(1, allocatedHours),
              },
            ];
      const totalSubEst = subtopics.reduce(
        (sum, s) => sum + Math.max(1, s.estimatedHours || 1),
        0,
      );
      return {
        item,
        allocatedHours,
        hoursToAssign: allocatedHours,
        hoursUsedInUnit: 0,
        subtopics,
        totalSubEst,
        conclusiveDate: conclusiveDeadlineByUnit.get(item.unit.id),
        isRecoveryUnit:
          skippedUnitIds.has(item.unit.id) || item.unit.status === 'in_ritardo',
        track: item.unit.track === 'secondary' ? 'secondary' : 'primary',
        lastSubIdx: -1,
      };
    };

    const allCursors = orderedUnits
      .map(toCursorState)
      .filter((c): c is UnitCursorState => c !== null);

    const pickActiveCursor = (
      queue: UnitCursorState[],
      slotDate: string,
    ): UnitCursorState | null => {
      for (const st of queue) {
        if (st.hoursToAssign <= 0) continue;
        if (st.conclusiveDate && slotDate > st.conclusiveDate) {
          st.hoursToAssign = 0;
          continue;
        }
        return st;
      }
      return null;
    };

    const primaryQueue = parallelEnabled
      ? allCursors.filter((c) => c.track === 'primary')
      : allCursors;
    const secondaryQueue = parallelEnabled
      ? allCursors.filter((c) => c.track === 'secondary')
      : [];
    let alternatoTurn: 'primary' | 'secondary' = 'primary';

    /** Prossima lezione utile per lo stesso filone (con i filoni paralleli) o la prossima in assoluto. */
    const nextSlotForTrack = (
      fromIdx: number,
      track: 'primary' | 'secondary',
    ): RawTeachingSlot | undefined => {
      if (!(parallelEnabled && pt)) return teachingSlots[fromIdx + 1];
      for (let j = fromIdx + 1; j < teachingSlots.length; j++) {
        const sl = teachingSlots[j];
        if (sl.date < pt.startDate) return sl;
        const wd = parseIsoDate(sl.date).getUTCDay() as 1 | 2 | 3 | 4 | 5 | 6;
        const mode = pt.dayAssignments[wd] ?? 'alternato';
        if (mode === track || mode === 'alternato') return sl;
      }
      return undefined;
    };

    for (let slotIdx = 0; slotIdx < teachingSlots.length; slotIdx++) {
      const slot = teachingSlots[slotIdx];
      const slotTeachingHours = effectiveSlotHours(slot);
      const slotTeachingMinutes = Math.round(teachingHoursInSlot(slot) * 60);
      if (slotTeachingHours <= 0.05) {
        // Lezione interamente occupata da prove brevi: nessun contenuto di programma
        generatedFutureLessons.push({
          id: `les-${classRoom.id}-${slot.date}-${Math.random().toString(36).slice(2, 6)}`,
          classId: classRoom.id,
          date: slot.date,
          startTime: slot.startTime,
          durationHours: slot.hours,
          term,
          unitId: null,
          unitTitle: 'Prove programmate',
          lessonTopic: 'Prove programmate',
          explanationPlan: '',
          exercisesPlan: '',
          lessonType: 'standard',
          status: 'programmata',
          completionRatio: 0,
          activities: [],
          updatedAt: now,
          version: 1,
        });
        continue;
      }
      let chosen: UnitCursorState | null = null;
      if (!parallelEnabled || !pt) {
        chosen = pickActiveCursor(primaryQueue, slot.date);
      } else if (slot.date < pt.startDate) {
        chosen =
          pickActiveCursor(primaryQueue, slot.date) ??
          pickActiveCursor(secondaryQueue, slot.date);
      } else {
        const jsDay = parseIsoDate(slot.date).getUTCDay() as
          | 1
          | 2
          | 3
          | 4
          | 5
          | 6;
        const mode = pt.dayAssignments[jsDay] ?? 'alternato';
        if (mode === 'primary') {
          chosen =
            pickActiveCursor(primaryQueue, slot.date) ??
            pickActiveCursor(secondaryQueue, slot.date);
        } else if (mode === 'secondary') {
          chosen =
            pickActiveCursor(secondaryQueue, slot.date) ??
            pickActiveCursor(primaryQueue, slot.date);
        } else {
          if (alternatoTurn === 'primary') {
            chosen =
              pickActiveCursor(primaryQueue, slot.date) ??
              pickActiveCursor(secondaryQueue, slot.date);
            alternatoTurn = 'secondary';
          } else {
            chosen =
              pickActiveCursor(secondaryQueue, slot.date) ??
              pickActiveCursor(primaryQueue, slot.date);
            alternatoTurn = 'primary';
          }
        }
      }

      if (!chosen) {
        // Programma del periodo già coperto: l'ora resta comunque in agenda come ora libera
        const freeMinutes = slotTeachingMinutes;
        generatedFutureLessons.push({
          id: `les-${classRoom.id}-${slot.date}-f${Math.random().toString(36).slice(2, 6)}`,
          classId: classRoom.id,
          date: slot.date,
          startTime: slot.startTime,
          durationHours: slot.hours,
          term,
          unitId: null,
          unitTitle: 'Programma del periodo completato',
          lessonTopic: 'Ora libera: ripasso, approfondimento o recupero',
          explanationPlan: '',
          exercisesPlan: 'Ripasso, approfondimento o recupero.',
          lessonType: 'standard',
          status: 'programmata',
          completionRatio: 0,
          activities: [
            {
              id: newActivityId(),
              kind: 'ora_libera',
              minutes: freeMinutes,
              description: 'Ripasso, approfondimento o recupero.',
            },
          ],
          updatedAt: now,
          version: 1,
        });
        continue;
      }

      const progressRatio = Math.min(
        0.999,
        chosen.hoursUsedInUnit / Math.max(1, chosen.totalSubEst),
      );
      let subIdx = 0;
      let cumWeight = 0;
      for (let s = 0; s < chosen.subtopics.length; s++) {
        cumWeight +=
          Math.max(1, chosen.subtopics[s].estimatedHours || 1) /
          chosen.totalSubEst;
        if (progressRatio < cumWeight - 1e-9 || s === chosen.subtopics.length - 1) {
          subIdx = s;
          break;
        }
      }
      let sub = chosen.subtopics[subIdx];
      // L'argomento saltato passa semplicemente alla lezione successiva, senza etichette speciali
      const isFirstRecoverySlot = false;

      // Argomenti coperti da questa lezione (una lezione lunga può coprirne più d'uno)
      const endRatio = Math.min(
        1,
        (chosen.hoursUsedInUnit + slotTeachingHours) / Math.max(1, chosen.totalSubEst),
      );
      const coveredSubs: typeof chosen.subtopics = [];
      {
        // Un argomento compare solo nella lezione in cui inizia; se in questa lezione non ne
        // inizia nessuno (argomento lungo), la lezione prosegue quello in corso.
        let anyStarts = false;
        {
          let c = 0;
          for (let s = 0; s < chosen.subtopics.length; s++) {
            if (c >= progressRatio - 1e-9 && c < endRatio - 1e-9) anyStarts = true;
            c += Math.max(1, chosen.subtopics[s].estimatedHours || 1) / chosen.totalSubEst;
          }
        }
        let cumStart = 0;
        for (let s = 0; s < chosen.subtopics.length; s++) {
          const w =
            Math.max(1, chosen.subtopics[s].estimatedHours || 1) / chosen.totalSubEst;
          const cumEnd = cumStart + w;
          // ogni argomento compare nella lezione in cui inizia (anche se l'unità è stata compressa)
          const startsHere = cumStart >= progressRatio - 1e-9 && cumStart < endRatio - 1e-9;
          const nextAny = nextSlotForTrack(slotIdx, chosen.track);
          const lastLessonOfUnit =
            chosen.hoursToAssign - slotTeachingHours <= 0.05 ||
            (Boolean(chosen.conclusiveDate) &&
              slot.date < chosen.conclusiveDate! &&
              (!nextAny || nextAny.date >= chosen.conclusiveDate!));
          if (
            (s === subIdx && (startsHere || !anyStarts || lastLessonOfUnit)) ||
            (s > subIdx && (startsHere || lastLessonOfUnit))
          ) {
            coveredSubs.push(chosen.subtopics[s]);
          }
          cumStart = cumEnd;
        }
      }
      if (coveredSubs.length === 0) coveredSubs.push(sub);
      sub = coveredSubs[0];
      const lastCoveredIdx = chosen.subtopics.indexOf(coveredSubs[coveredSubs.length - 1]);

      const nextSlot = nextSlotForTrack(slotIdx, chosen.track);
      const isLastBeforeTest =
        Boolean(chosen.conclusiveDate) &&
        slot.date < chosen.conclusiveDate! &&
        (chosen.hoursToAssign - slotTeachingHours <= 0.05 ||
          !nextSlot ||
          nextSlot.date >= chosen.conclusiveDate!);
      const phase: TeachingPhase = isFirstRecoverySlot
        ? 'recovery'
        : isLastBeforeTest
          ? 'review'
          : subIdx !== chosen.lastSubIdx
            ? 'intro'
            : 'practice';
      chosen.lastSubIdx = lastCoveredIdx >= 0 ? lastCoveredIdx : subIdx;
      // Lezione dedicata all'esercitazione: nessuna parte teorica
      const practiceOnly =
        coveredSubs.length === 1 && isPracticeOnlySubtopic(sub, chosen.item.unit);
      const lessonPhase: TeachingPhase =
        practiceOnly && phase === 'intro' ? 'practice' : phase;
      const explanationText =
        coveredSubs.length > 1
          ? coveredSubs.map((x) => x.explanation).filter(Boolean).join(' ')
          : practiceOnly
            ? ''
            : sub.explanation || chosen.item.unit.explanationSummary;
      const exercisesText =
        coveredSubs.length > 1
          ? coveredSubs.map((x) => x.exercises).filter(Boolean).join(' ')
          : sub.exercises || chosen.item.unit.exercisesSummary;
      const totalTeachingMinutes = slotTeachingMinutes;
      let teachingActivities: LessonActivity[];
      if (
        coveredSubs.length > 1 &&
        phase !== 'recovery' &&
        totalTeachingMinutes >= coveredSubs.length * 15
      ) {
        // Un blocco spiegazione/esercitazione per ciascun argomento
        teachingActivities = [];
        let remaining = totalTeachingMinutes;
        coveredSubs.forEach((cs, i) => {
          const isLast = i === coveredSubs.length - 1;
          const share = isLast
            ? remaining
            : Math.max(10, Math.round(totalTeachingMinutes / coveredSubs.length / 5) * 5);
          remaining -= share;
          teachingActivities.push(
            ...buildTeachingActivities({
              totalMinutes: share,
              explanation: isPracticeOnlySubtopic(cs, chosen!.item.unit)
                ? ''
                : cs.explanation || chosen!.item.unit.explanationSummary,
              exercises: cs.exercises || chosen!.item.unit.exercisesSummary,
              phase:
                isLast && phase === 'review'
                  ? 'review'
                  : isPracticeOnlySubtopic(cs, chosen!.item.unit)
                    ? 'practice'
                    : 'intro',
              profile: classRoom.teachingProfile,
            }),
          );
        });
      } else if (coveredSubs.length === 1 && sub.activities && sub.activities.length > 0) {
        // Lezione già sistemata dal docente (programmazione salvata): stesse attività
        const acts: LessonActivity[] = (
          practiceOnly
            ? withoutExplanation(sub.activities, chosen.item.unit.explanationSummary)
            : sub.activities
        ).map((a) => ({ ...a, id: newActivityId() }));
        const sum = acts.reduce((t, a) => t + a.minutes, 0);
        if (sum < totalTeachingMinutes) acts[acts.length - 1].minutes += totalTeachingMinutes - sum;
        teachingActivities = fitActivitiesToDuration(acts, totalTeachingMinutes);
      } else {
        teachingActivities = buildTeachingActivities({
          totalMinutes: totalTeachingMinutes,
          explanation: explanationText,
          exercises: exercisesText,
          phase: lessonPhase,
          profile: classRoom.teachingProfile,
        });
      }
      const lessonTopicText =
        coveredSubs.length > 1 ? coveredSubs.map((x) => x.title).join(' · ') : sub.title;

      generatedFutureLessons.push({
        id: `les-${classRoom.id}-${slot.date}-${Math.random().toString(36).slice(2, 6)}`,
        classId: classRoom.id,
        date: slot.date,
        startTime: slot.startTime,
        durationHours: slot.hours,
        term,
        unitId: chosen.item.unit.id,
        unitTitle: chosen.item.unit.title,
        trackLabel:
          parallelEnabled && pt
            ? chosen.track === 'secondary'
              ? pt.secondaryLabel || 'Geometria'
              : pt.primaryLabel || 'Algebra'
            : undefined,
        lessonTopic: isFirstRecoverySlot
          ? `Recupero prioritario: ${sub.title}`
          : lessonTopicText,
        explanationPlan: explanationText,
        exercisesPlan: exercisesText,
        lessonType: isFirstRecoverySlot ? 'recupero' : 'standard',
        activities: teachingActivities,
        status: 'programmata',
        completionRatio: 0,
        isPriorityRecovery: isFirstRecoverySlot,
        subtopicIds: coveredSubs
          .map((x) => x.id)
          .filter((id) => chosen.item.unit.subtopics.some((x) => x.id === id)),
        priorityScore: chosen.item.unit.priorityScore,
        updatedAt: now,
        version: 1,
      });

      if (isFirstRecoverySlot) recoveryLessonsCreated++;
      chosen.hoursToAssign -= slotTeachingHours;
      chosen.hoursUsedInUnit += slotTeachingHours;
    }

    // Argomenti che non hanno trovato posto nel periodo
    for (const c of allCursors) {
      if (c.subtopics.length > 0 && c.lastSubIdx < c.subtopics.length - 1) {
        for (const x of c.subtopics.slice(c.lastSubIdx + 1)) {
          unplacedTopics.push(`${c.item.unit.title}: ${x.title}`);
        }
      }
    }
  };

  planTermLessons('trimestre');
  planTermLessons('pentamestre');

  // 4. Inserisce le prove brevi (recuperi, interrogazioni compensative, correzioni...)
  //    come attività dentro la lezione del giorno, e ripulisce quelle non più valide.
  const changedLockedLessonIds = new Set<string>();
  const outputLessons: LessonSlot[] = [...lockedLessons, ...generatedFutureLessons];
  const editableHosts = outputLessons
    .filter((l) => l.status === 'programmata' && l.date >= anchorDate && !l.deleted)
    .sort((a, b) =>
      a.date === b.date
        ? a.startTime.localeCompare(b.startTime)
        : a.date.localeCompare(b.date),
    );
  const hostByDate = new Map<string, LessonSlot>();
  for (const l of editableHosts) {
    // La lezione dedicata interamente a una prova non ospita altre attività se c'è un'alternativa
    const isWholeAssessment = (l.activities ?? []).some(
      (a) => a.linkedAssessmentId && a.minutes >= lessonMinutes(l),
    );
    const current = hostByDate.get(l.date);
    if (!current) {
      hostByDate.set(l.date, l);
    } else {
      const currentIsWhole = (current.activities ?? []).some(
        (a) => a.linkedAssessmentId && a.minutes >= lessonMinutes(current),
      );
      if (currentIsWhole && !isWholeAssessment) hostByDate.set(l.date, l);
    }
  }
  const desiredLinkedByLessonId = new Map<string, LessonActivity[]>();
  // Prove brevi in giorni senza una lezione in piano: si crea comunque l'impegno in agenda
  const orphanByDate = new Map<string, Assessment[]>();
  for (const asmt of activeAssessments) {
    if (!asmt.durationMinutes || asmt.scheduledDate < anchorDate) continue;
    if (asmt.status === 'svolta') continue;
    if (!hostByDate.has(asmt.scheduledDate)) {
      const list = orphanByDate.get(asmt.scheduledDate) ?? [];
      list.push(asmt);
      orphanByDate.set(asmt.scheduledDate, list);
    }
  }
  for (const [date, list] of orphanByDate) {
    const slot = futureSlotsAll.find((s) => s.date === date);
    const linkedTotal = list.reduce((s, a) => s + (a.durationMinutes ?? 0), 0);
    const slotMinutes = slot ? Math.round(slot.hours * 60) : 0;
    const durationMinutes = slot && linkedTotal < slotMinutes ? slotMinutes : linkedTotal;
    const activities: LessonActivity[] = list.map((a) =>
      buildLinkedActivity(a, a.durationMinutes ?? 0),
    );
    if (durationMinutes > linkedTotal) {
      activities.push({
        id: newActivityId(),
        kind: 'altro',
        minutes: durationMinutes - linkedTotal,
        description: 'Tempo libero: da pianificare (ripasso, esercitazione...).',
      });
    }
    const first = list[0];
    const legacy = deriveLegacyFields(activities);
    const host: LessonSlot = {
      id: `les-${classRoom.id}-${date}-${first.id.slice(-4)}-${Math.random().toString(36).slice(2, 5)}`,
      classId: classRoom.id,
      date,
      startTime: slot?.startTime ?? '09:00',
      durationHours: durationMinutes / 60,
      term: first.term,
      unitId: first.unitIds[0] ?? null,
      unitTitle: titlesForAssessment(first).join(' · ') || first.title,
      lessonTopic:
        list.length === 1
          ? `${PURPOSE_META[getPurpose(first)].label}: ${first.title}`
          : `Prove programmate (${list.length})`,
      explanationPlan: legacy.explanationPlan,
      exercisesPlan: legacy.exercisesPlan,
      lessonType: legacy.lessonType,
      status: 'programmata',
      completionRatio: 0,
      activities,
      updatedAt: now,
      version: 1,
    };
    generatedFutureLessons.push(host);
  }

  for (const asmt of activeAssessments) {
    if (!asmt.durationMinutes || asmt.scheduledDate < anchorDate) continue;
    const host = hostByDate.get(asmt.scheduledDate);
    if (!host || !isEmbeddedAssessment(asmt, lessonMinutes(host))) continue;
    const list = desiredLinkedByLessonId.get(host.id) ?? [];
    list.push(buildLinkedActivity(asmt, asmt.durationMinutes));
    desiredLinkedByLessonId.set(host.id, list);
  }
  for (const lesson of editableHosts) {
    const current = getLessonActivities(lesson);
    const ownLinked = current.filter(
      (a) => a.linkedAssessmentId && a.minutes >= lessonMinutes(lesson),
    );
    // Le lezioni-verifica intere mantengono la loro attività principale
    const desired = [
      ...ownLinked,
      ...(desiredLinkedByLessonId.get(lesson.id) ?? []),
    ];
    const hasStaleOrMissing =
      current.some((a) => a.linkedAssessmentId) || desired.length > 0;
    if (!hasStaleOrMissing) continue;
    const next =
      ownLinked.length > 0 && desired.length === ownLinked.length
        ? current
        : applyLinkedActivities(lesson, desired);
    if (sameActivities(next, current)) continue;
    lesson.activities = next;
    const legacy = deriveLegacyFields(next, lesson.lessonType);
    lesson.explanationPlan = legacy.explanationPlan || lesson.explanationPlan;
    lesson.exercisesPlan = legacy.exercisesPlan || lesson.exercisesPlan;
    if (lockedLessons.includes(lesson)) changedLockedLessonIds.add(lesson.id);
  }
  for (const l of lockedLessons) {
    if (changedLockedLessonIds.has(l.id)) {
      l.updatedAt = now;
      l.version += 1;
    }
  }

  generatedFutureLessons.sort((a, b) =>
    a.date === b.date
      ? a.startTime.localeCompare(b.startTime)
      : a.date.localeCompare(b.date),
  );

  const hoursDeficit = Math.max(0, totalRequiredUnitHours - totalAvailableFutureHours);

  if (triggerReason || shiftedAssessments.length > 0) {
    alerts.push({
      type: 'reschedule',
      title: `Calendario aggiornato — ${classRoom.name}`,
      message: triggerReason
        ? `${triggerReason}: gli argomenti successivi passano alla lezione seguente.`
        : `Piano delle lezioni ricalcolato su ${futureSlotsAll.length} slot disponibili.`,
      actionDate: generatedFutureLessons[0]?.date,
    });
  }

  for (const sq of squeezedBeforeTest) {
    const h = Math.round(sq.missing);
    alerts.push({
      type: 'priority_alert',
      title: `Poche lezioni prima della verifica del ${formatItalianDate(sq.date)} — ${classRoom.name}`,
      message: `${sq.unit}: ${h === 1 ? 'manca 1 lezione' : `mancano ${h} lezioni`}, quindi alcuni argomenti sono uniti nella stessa lezione. Se preferisci, elimina l'argomento di una lezione saltata o sposta la verifica.`,
      actionDate: sq.date,
    });
  }

  if (unplacedTopics.length > 0) {
    const shown = unplacedTopics.slice(0, 4).join('; ');
    alerts.push({
      type: 'priority_alert',
      title: `Non tutto entra entro la fine del periodo — ${classRoom.name}`,
      message: `Restano fuori ${unplacedTopics.length} argomenti: ${shown}${unplacedTopics.length > 4 ? '…' : ''}. Elimina gli argomenti che non servono o usa le ore libere.`,
    });
  }

  return {
    units: updatedUnits,
    lessonsToUpsert: [...lockedLessons, ...generatedFutureLessons],
    lessonsToDeleteIds: disposableLessonIds,
    assessments: activeAssessments,
    summary: {
      classId: classRoom.id,
      recalculatedAt: now,
      anchorDate,
      availableFutureHours: totalAvailableFutureHours,
      requiredUnitHours: totalRequiredUnitHours,
      hoursDeficit,
      recoveryLessonsCreated,
      condensedUnits,
      shiftedAssessments,
      priorityQueue: priorityQueue.sort((a, b) => b.priorityScore - a.priorityScore),
      alerts,
    },
  };
}
