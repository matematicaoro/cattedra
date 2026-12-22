import type { Assessment, ClassRoom, DidacticUnit, HolidayExclusion, TermType } from '../types/domain';
import type { ExtractedTestDraft } from './pdfParser';
import { addDays, firstTeachingDateOnOrAfter } from './rescheduler';

interface DraftWithTests {
  code?: string;
  track?: 'primary' | 'secondary';
  tests?: ExtractedTestDraft[];
}

function computeTermInfo(cls: ClassRoom, date: string, fallback: TermType) {
  const term: TermType =
    date <= cls.calendar.trimestreEnd
      ? 'trimestre'
      : date >= cls.calendar.pentamestreStart
        ? 'pentamestre'
        : fallback;
  const termEndDate =
    term === 'trimestre' ? cls.calendar.trimestreEnd : cls.calendar.pentamestreEnd;
  const daysBeforeTermEnd = Math.round(
    (new Date(`${termEndDate}T00:00:00Z`).getTime() - new Date(`${date}T00:00:00Z`).getTime()) /
      86_400_000,
  );
  return { term, termEndDate, daysBeforeTermEnd };
}

/**
 * Crea le verifiche (e le relative correzioni) indicate nel piano importato,
 * collocandole nei giorni di lezione della classe:
 * data esatta se il piano la indica, altrimenti la lezione giusta del filone in quella settimana.
 */
export function placePlannedAssessments(input: {
  classRoom: ClassRoom;
  holidays: HolidayExclusion[];
  drafts: DraftWithTests[];
  units: DidacticUnit[];
  now: number;
}): Assessment[] {
  const { classRoom: cls, holidays, now } = input;
  const extracted = input.drafts;
  const newUnits = input.units;
  const classId = cls.id;
  const plannedAssessments: Assessment[] = [];
  const pendingCorrections: Array<{
    mainId: string;
    testDate: string;
    t: ExtractedTestDraft;
    code: string;
    unit: DidacticUnit;
    track?: 'primary' | 'secondary';
  }> = [];
  const termInfoFor = (date: string) => computeTermInfo(cls, date, 'trimestre');

  // Giorni di lezione del filone (con i filoni paralleli attivi) a partire da una data
  const pt = cls.parallelTracks;
  const isTrackDay = (date: string, track?: 'primary' | 'secondary') => {
    if (!track || !pt?.enabled || date < pt.startDate) return true;
    const jsDay = new Date(`${date}T00:00:00Z`).getUTCDay() as 1 | 2 | 3 | 4 | 5 | 6;
    const mode = pt.dayAssignments[jsDay] ?? 'alternato';
    return mode === track || mode === 'alternato';
  };
  const trackDaysFrom = (from: string, track: 'primary' | 'secondary' | undefined, until: string) => {
    const days: string[] = [];
    let d = firstTeachingDateOnOrAfter(cls, holidays, from);
    for (let i = 0; i < 20 && d < until; i++) {
      if (isTrackDay(d, track)) days.push(d);
      const next = firstTeachingDateOnOrAfter(cls, holidays, addDays(d, 1));
      if (next <= d) break;
      d = next;
    }
    return days;
  };

  extracted.forEach((u, idx) => {
    const unit = newUnits[idx];
    (u.tests ?? []).forEach((t, tIdx) => {
      let testDate: string | undefined;
      if (t.date) {
        // Data esatta indicata nel piano
        testDate = firstTeachingDateOnOrAfter(cls, holidays, t.date);
      } else if (t.weekStartDate) {
        // n-esima lezione del filone in quella settimana
        const weekDays = trackDaysFrom(t.weekStartDate, u.track, addDays(t.weekStartDate, 7));
        testDate =
          weekDays[Math.min(t.weekLessonIndex ?? 0, Math.max(0, weekDays.length - 1))] ??
          firstTeachingDateOnOrAfter(cls, holidays, t.weekStartDate);
      }
      if (!testDate || testDate > cls.calendar.pentamestreEnd) return;
      const info = termInfoFor(testDate);
      const mainId = `asmt-${classId}-${now}-p${idx}-${tIdx}`;
      plannedAssessments.push({
        id: mainId,
        classId,
        term: info.term,
        title: t.title,
        kind: t.kind ?? 'scritta',
        scope: t.scope ?? 'conclusiva',
        scheduledDate: testDate,
        termEndDate: info.termEndDate,
        daysBeforeTermEnd: info.daysBeforeTermEnd,
        unitIds: [unit.id],
        status: 'pianificata',
        purpose: 'ordinaria',
        updatedAt: now,
        version: 1,
      });
      if (t.correctionLessonAfter || t.correctionMinutes) {
        pendingCorrections.push({ mainId, testDate, t, code: u.code ?? unit.title, unit, track: u.track });
      }
    });
  });

  // Correzioni: dopo aver fissato tutte le verifiche, nella lezione successiva dello stesso filone
  const busy = new Set(plannedAssessments.map((a) => a.scheduledDate));
  pendingCorrections.sort(
    (a, b) =>
      Number(b.t.correctionLessonAfter) - Number(a.t.correctionLessonAfter) ||
      a.testDate.localeCompare(b.testDate),
  );
  const pushCorrection = (pc: (typeof pendingCorrections)[number], corrDate: string) => {
    const corrInfo = termInfoFor(corrDate);
    plannedAssessments.push({
      id: `${pc.mainId}-corr`,
      classId,
      term: corrInfo.term,
      title: pc.t.correctionLessonAfter
        ? `Correzione e recupero — ${pc.code}`
        : `Correzione — ${pc.code}`,
      kind: 'scritta',
      scope: 'intermedia',
      scheduledDate: corrDate,
      termEndDate: corrInfo.termEndDate,
      daysBeforeTermEnd: corrInfo.daysBeforeTermEnd,
      unitIds: [pc.unit.id],
      status: 'pianificata',
      purpose: 'correzione',
      parentAssessmentId: pc.mainId,
      durationMinutes: pc.t.correctionLessonAfter ? undefined : pc.t.correctionMinutes,
      updatedAt: now,
      version: 1,
    });
  };
  for (const pc of pendingCorrections) {
    // Dove il piano colloca la correzione, se lo indica
    let planned: string | undefined;
    if (pc.t.correctionDate) {
      planned = firstTeachingDateOnOrAfter(cls, holidays, pc.t.correctionDate);
    } else if (pc.t.correctionWeekStartDate) {
      const wk = trackDaysFrom(
        pc.t.correctionWeekStartDate,
        pc.track,
        addDays(pc.t.correctionWeekStartDate, 7),
      );
      planned = wk[Math.min(pc.t.correctionWeekLessonIndex ?? 0, Math.max(0, wk.length - 1))];
    }
    if (planned && planned > pc.testDate && !(pc.t.correctionLessonAfter && busy.has(planned))) {
      if (pc.t.correctionLessonAfter) busy.add(planned);
      pushCorrection(pc, planned);
      continue;
    }
    const candidates = trackDaysFrom(addDays(pc.testDate, 1), pc.track, addDays(pc.testDate, 45));
    const corrDate =
      candidates.find((d) => !busy.has(d)) ??
      candidates[0] ??
      firstTeachingDateOnOrAfter(cls, holidays, addDays(pc.testDate, 1));
    if (pc.t.correctionLessonAfter) busy.add(corrDate);
    pushCorrection(pc, corrDate);
  }
  return plannedAssessments;
}
