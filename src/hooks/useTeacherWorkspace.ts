import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  clearAllStores,
  getDbDiagnostics,
  getMeta,
  loadAllLocalData,
  markAllNotificationsReadLocal,
  markNotificationReadLocal,
  saveNotifications,
  setMeta,
  upsertEntitiesAndQueueSync,
} from '../db/localDb';
import { buildInitialSeedWorkspace } from '../db/seedData';
import {
  getOrInitSyncIdentity,
  pushAndPullSync,
  pushFullSnapshotIfServerEmpty,
  setSyncWorkspaceCode,
  subscribeRealtimeSync,
  type SyncStatusState,
} from '../db/syncEngine';
import {
  addDays,
  firstTeachingDateOnOrAfter,
  getTodayIso,
  formatItalianDate,
  replanClassSchedule,
} from '../engine/rescheduler';
import { parseSyllabusText, type ExtractedTestDraft } from '../engine/pdfParser';
import { placePlannedAssessments } from '../engine/importPlan';
import { applyPlanTemplate, buildPlanTemplate, parsePlanTemplate } from '../engine/planTemplate';
import {
  deriveLegacyFields,
  getLessonActivities,
  sameActivities,
  teachingHoursOf,
} from '../engine/activities';
import type {
  AppNotification,
  Assessment,
  AssessmentKind,
  AssessmentPurpose,
  LessonActivity,
  AssessmentScope,
  AssessmentStatus,
  ClassRoom,
  Commitment,
  DidacticUnit,
  HolidayExclusion,
  LessonSlot,
  LessonStatus,
  RescheduleSummary,
  TermType,
  UnitPriority,
  UnitTrack,
} from '../types/domain';
import { useOnlineStatus } from './useOnlineStatus';

export function inferUnitTrack(title: string): UnitTrack {
  const lower = title.toLowerCase();
  const secondaryHints = [
    'geometr',
    'euclid',
    'triangol',
    'poligon',
    'circonferenz',
    'cerchio',
    'cartesian',
    'pitagora',
    'talete',
    'rette',
    'angol',
    'solid',
    'congruenz',
    'similitudin',
    'trigonometr',
    'vettor',
    'coniche',
    'parabola',
    'ellisse',
    'iperbole',
  ];
  return secondaryHints.some((kw) => lower.includes(kw))
    ? 'secondary'
    : 'primary';
}

export interface AssessmentDraftInput {
  id?: string;
  title: string;
  term: TermType;
  kind: AssessmentKind;
  scope?: AssessmentScope;
  scheduledDate: string;
  status?: AssessmentStatus;
  unitIds: string[];
}

/** Prova collegata da creare dopo una verifica (recupero, compensativa, suppletiva, correzione). */
export interface FollowUpDraftInput {
  purpose: Exclude<AssessmentPurpose, 'ordinaria'>;
  title: string;
  kind: AssessmentKind;
  scheduledDate: string;
  /** undefined = intera lezione */
  durationMinutes?: number;
  participantsNote?: string;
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
    (new Date(`${termEndDate}T00:00:00Z`).getTime() -
      new Date(`${date}T00:00:00Z`).getTime()) /
      (1000 * 60 * 60 * 24),
  );
  return { term, termEndDate, daysBeforeTermEnd };
}

export interface DbDiagnostics {
  classesCount: number;
  unitsCount: number;
  lessonsCount: number;
  assessmentsCount: number;
  holidaysCount: number;
  pendingOutboxCount: number;
  tombstonesCount: number;
}

export async function dispatchBrowserPushNotification(
  title: string,
  body: string,
) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          tag: `cattedra-${Date.now()}`,
        });
        return;
      }
    }
    new Notification(title, { body, icon: '/pwa-192x192.png' });
  } catch {
    // Ignore blocked notification environments
  }
}

export function useTeacherWorkspace() {
  const isOnline = useOnlineStatus();
  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [units, setUnits] = useState<DidacticUnit[]>([]);
  const [lessons, setLessons] = useState<LessonSlot[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [holidays, setHolidays] = useState<HolidayExclusion[]>([]);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [lastRescheduleByClass, setLastRescheduleByClass] = useState<
    Record<string, RescheduleSummary>
  >({});
  const [diagnostics, setDiagnostics] = useState<DbDiagnostics>({
    classesCount: 0,
    unitsCount: 0,
    lessonsCount: 0,
    assessmentsCount: 0,
    holidaysCount: 0,
    pendingOutboxCount: 0,
    tombstonesCount: 0,
  });

  const [syncState, setSyncState] = useState<SyncStatusState>({
    syncCode: 'docente-demo-2026',
    deviceId: '',
    online: isOnline,
    syncing: false,
    pendingChanges: 0,
    lastSyncedAt: null,
    lastError: null,
    realtimeConnected: false,
  });

  const [pushPermission, setPushPermission] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'default',
  );

  const syncLockRef = useRef(false);

  const reloadFromIndexedDb = useCallback(async () => {
    const [data, diag, lastSyncedAt] = await Promise.all([
      loadAllLocalData(),
      getDbDiagnostics(),
      getMeta<number>('lastSyncedAt'),
    ]);
    setClasses(data.classes);
    setUnits(data.units);
    setLessons(data.lessons);
    setAssessments(data.assessments);
    setHolidays(data.holidays);
    setCommitments(data.commitments);
    setNotifications(data.notifications);
    setDiagnostics(diag);
    setSyncState((prev) => ({
      ...prev,
      pendingChanges: data.outbox.length,
      lastSyncedAt: lastSyncedAt ?? prev.lastSyncedAt,
    }));
  }, []);

  const runSyncCycle = useCallback(
    async (explicitCode?: string, explicitDeviceId?: string) => {
      if (syncLockRef.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      syncLockRef.current = true;
      setSyncState((prev) => ({ ...prev, syncing: true, lastError: null }));
      try {
        const identity =
          explicitCode && explicitDeviceId
            ? { syncCode: explicitCode, deviceId: explicitDeviceId }
            : await getOrInitSyncIdentity();
        const result = await pushAndPullSync(
          identity.syncCode,
          identity.deviceId,
        );
        await reloadFromIndexedDb();
        setSyncState((prev) => ({
          ...prev,
          syncing: false,
          lastSyncedAt: result.serverTimestamp,
          lastError: null,
        }));
      } catch (err) {
        setSyncState((prev) => ({
          ...prev,
          syncing: false,
          lastError:
            err instanceof Error ? err.message : 'Errore di sincronizzazione',
        }));
      } finally {
        syncLockRef.current = false;
      }
    },
    [reloadFromIndexedDb],
  );

  // Initial local-first hydration + seed + background sync
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const seeded = await getMeta<boolean>('seeded');
      if (!seeded) {
        const seed = buildInitialSeedWorkspace();
        await Promise.all([
          upsertEntitiesAndQueueSync('classes', seed.classes, true),
          upsertEntitiesAndQueueSync('units', seed.units, true),
          upsertEntitiesAndQueueSync('lessons', seed.lessons, true),
          upsertEntitiesAndQueueSync('assessments', seed.assessments, true),
          upsertEntitiesAndQueueSync('holidays', seed.holidays, true),
          saveNotifications(seed.notifications),
          setMeta('seeded', true),
        ]);
      }

      const identity = await getOrInitSyncIdentity();
      if (cancelled) return;

      setSyncState((prev) => ({
        ...prev,
        syncCode: identity.syncCode,
        deviceId: identity.deviceId,
      }));
      await reloadFromIndexedDb();
      setLoading(false);

      if (typeof navigator === 'undefined' || navigator.onLine) {
        await pushFullSnapshotIfServerEmpty(
          identity.syncCode,
          identity.deviceId,
        );
        await runSyncCycle(identity.syncCode, identity.deviceId);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [reloadFromIndexedDb, runSyncCycle]);

  // Keep online flag updated and auto-flush outbox on reconnect
  useEffect(() => {
    setSyncState((prev) => ({ ...prev, online: isOnline }));
    if (isOnline && syncState.deviceId) {
      void runSyncCycle();
    }
  }, [isOnline, runSyncCycle, syncState.deviceId]);

  // Real-time SSE subscription for multi-device sync
  useEffect(() => {
    if (!isOnline || !syncState.syncCode || !syncState.deviceId) return;

    const unsubscribe = subscribeRealtimeSync(
      syncState.syncCode,
      syncState.deviceId,
      () => {
        void runSyncCycle(syncState.syncCode, syncState.deviceId);
      },
      (connected) => {
        setSyncState((prev) => ({ ...prev, realtimeConnected: connected }));
      },
    );

    return unsubscribe;
  }, [isOnline, syncState.syncCode, syncState.deviceId, runSyncCycle]);

  const requestPushNotifications = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'denied' as NotificationPermission;
    }
    const res = await Notification.requestPermission();
    setPushPermission(res);
    if (res === 'granted') {
      await dispatchBrowserPushNotification(
        'Notifiche Cattedra attive',
        'Riceverai avvisi automatici per scadenze verifiche e riprogrammazioni.',
      );
    }
    return res;
  }, []);

  const persistNotifications = useCallback(
    async (
      items: Array<{
        classId?: string;
        type: AppNotification['type'];
        title: string;
        message: string;
        actionDate?: string;
      }>,
    ) => {
      if (items.length === 0) return;
      // Evita di ripetere un avviso identico ancora da leggere
      const existing = (await loadAllLocalData()).notifications;
      const unreadKeys = new Set(
        existing
          .filter((n) => !n.read)
          .map((n) => `${n.classId ?? ''}|${n.title}|${n.message}`),
      );
      const seen = new Set<string>();
      items = items.filter((item) => {
        const key = `${item.classId ?? ''}|${item.title}|${item.message}`;
        if (unreadKeys.has(key) || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (items.length === 0) return;
      const now = Date.now();
      const newNotifs: AppNotification[] = items.map((item, idx) => ({
        id: `notif-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        classId: item.classId,
        type: item.type,
        title: item.title,
        message: item.message,
        createdAt: now + idx,
        read: false,
        actionDate: item.actionDate,
      }));
      await saveNotifications(newNotifs);
      for (const n of newNotifs.slice(0, 2)) {
        void dispatchBrowserPushNotification(n.title, n.message);
      }
    },
    [],
  );

  const executeReplanForClass = useCallback(
    async (
      targetClass: ClassRoom,
      overrideUnits?: DidacticUnit[],
      overrideLessons?: LessonSlot[],
      overrideAssessments?: Assessment[],
      overrideHolidays?: HolidayExclusion[],
      triggerReason?: string,
      anchorOverride?: string,
      options?: {
        forceRedistributeAssessments?: boolean;
        skipDelayShift?: boolean;
      },
    ) => {
      const needsLocalRead =
        overrideUnits === undefined ||
        overrideLessons === undefined ||
        overrideAssessments === undefined ||
        overrideHolidays === undefined;
      const fresh = needsLocalRead ? await loadAllLocalData() : null;
      const effectiveUnits = overrideUnits ?? fresh?.units ?? units;
      const effectiveLessons = overrideLessons ?? fresh?.lessons ?? lessons;
      const effectiveAssessments =
        overrideAssessments ?? fresh?.assessments ?? assessments;
      const effectiveHolidays = overrideHolidays ?? fresh?.holidays ?? holidays;

      const hasExistingLessons = effectiveLessons.some(
        (l) => !l.deleted && l.classId === targetClass.id,
      );
      const todayIso = getTodayIso();
      const clampedToday =
        todayIso >= targetClass.calendar.schoolYearStart
          ? todayIso
          : targetClass.calendar.schoolYearStart;
      const anchorDate =
        anchorOverride ||
        (hasExistingLessons
          ? clampedToday
          : targetClass.calendar.schoolYearStart);
      const result = replanClassSchedule({
        classRoom: targetClass,
        units: effectiveUnits,
        existingLessons: effectiveLessons,
        existingAssessments: effectiveAssessments,
        holidays: effectiveHolidays,
        anchorDate,
        triggerReason,
        forceRedistributeAssessments: options?.forceRedistributeAssessments,
        skipDelayShift: options?.skipDelayShift,
      });

      const now = Date.now();
      const deletedLessons: LessonSlot[] = effectiveLessons
        .filter((l) => result.lessonsToDeleteIds.includes(l.id))
        .map((l) => ({
          ...l,
          deleted: true,
          updatedAt: now,
          version: l.version + 1,
        }));

      await Promise.all([
        upsertEntitiesAndQueueSync('units', result.units),
        upsertEntitiesAndQueueSync('lessons', [
          ...result.lessonsToUpsert,
          ...deletedLessons,
        ]),
        upsertEntitiesAndQueueSync('assessments', result.assessments),
      ]);

      await persistNotifications(
        result.summary.alerts.map((a) => ({
          classId: targetClass.id,
          type: a.type,
          title: a.title,
          message: a.message,
          actionDate: a.actionDate,
        })),
      );

      setLastRescheduleByClass((prev) => ({
        ...prev,
        [targetClass.id]: result.summary,
      }));

      await reloadFromIndexedDb();
      if (navigator.onLine) {
        void runSyncCycle();
      }
      return result.summary;
    },
    [
      assessments,
      holidays,
      lessons,
      persistNotifications,
      reloadFromIndexedDb,
      runSyncCycle,
      units,
    ],
  );

  const logLessonOutcome = useCallback(
    async (
      lessonId: string,
      status: LessonStatus,
      completionRatio: number,
      teacherNotes?: string,
    ) => {
      const target = lessons.find((l) => l.id === lessonId);
      if (!target) return null;
      const cls = classes.find((c) => c.id === target.classId);
      if (!cls) return null;

      const updatedLesson: LessonSlot = {
        ...target,
        status,
        completionRatio: status === 'svolta' ? 1 : status === 'da_riprogrammare' ? 0 : completionRatio,
        teacherNotes: teacherNotes ?? target.teacherNotes,
        manuallyEdited:
          status === 'da_riprogrammare' ? false : target.manuallyEdited,
        updatedAt: Date.now(),
        version: target.version + 1,
      };

      const nextLessons = lessons.map((l) =>
        l.id === lessonId ? updatedLesson : l,
      );

      await upsertEntitiesAndQueueSync('lessons', [updatedLesson]);

      // If lesson was fully completed and didn't slip, simply refresh state or replan if behind
      const needsReplan =
        status === 'da_riprogrammare' || status === 'parziale';
      if (needsReplan) {
        const anchor =
          target.date >= getTodayIso()
            ? // advance anchor by 1 day after the missed lesson so missed slot remains in history
              (() => {
                const d = new Date(`${target.date}T00:00:00Z`);
                d.setUTCDate(d.getUTCDate() + 1);
                return d.toISOString().slice(0, 10);
              })()
            : getTodayIso();

        return executeReplanForClass(
          cls,
          units,
          nextLessons,
          assessments,
          holidays,
          status === 'da_riprogrammare'
            ? `Lezione del ${formatItalianDate(target.date)} saltata`
            : `Lezione del ${target.date} completata al ${Math.round(completionRatio * 100)}%`,
          anchor,
        );
      } else {
        // Recompute unit completedHours cleanly
        const unit = units.find((u) => u.id === target.unitId);
        if (unit) {
          const unitDone = nextLessons
            .filter(
              (l) =>
                !l.deleted &&
                l.classId === cls.id &&
                l.unitId === unit.id &&
                (l.status === 'svolta' || l.status === 'parziale'),
            )
            .reduce(
              (sum, l) => sum + teachingHoursOf(l) * (l.completionRatio ?? 1),
              0,
            );
          const updatedUnit: DidacticUnit = {
            ...unit,
            completedHours: Number(unitDone.toFixed(1)),
            status:
              unitDone >= unit.plannedHours
                ? 'completata'
                : unitDone > 0
                  ? 'in_corso'
                  : unit.status,
            updatedAt: Date.now(),
            version: unit.version + 1,
          };
          await upsertEntitiesAndQueueSync('units', [updatedUnit]);
        }
        await reloadFromIndexedDb();
        if (navigator.onLine) {
          void runSyncCycle();
        }
        return null;
      }
    },
    [
      assessments,
      classes,
      executeReplanForClass,
      holidays,
      lessons,
      reloadFromIndexedDb,
      runSyncCycle,
      units,
    ],
  );

  const createClassRoom = useCallback(
    async (input: Omit<ClassRoom, 'id' | 'updatedAt' | 'version'>) => {
      const now = Date.now();
      const newClass: ClassRoom = {
        ...input,
        id: `cls-${crypto.randomUUID().slice(0, 8)}`,
        updatedAt: now,
        version: 1,
      };
      await upsertEntitiesAndQueueSync('classes', [newClass]);
      await executeReplanForClass(
        newClass,
        units,
        lessons,
        assessments,
        holidays,
        `Creazione classe ${newClass.name}`,
        newClass.calendar.schoolYearStart,
      );
      return newClass;
    },
    [assessments, executeReplanForClass, holidays, lessons, units],
  );

  const updateClassRoom = useCallback(
    async (updated: ClassRoom) => {
      const nextClass: ClassRoom = {
        ...updated,
        updatedAt: Date.now(),
        version: updated.version + 1,
      };
      await upsertEntitiesAndQueueSync('classes', [nextClass]);
      await executeReplanForClass(
        nextClass,
        units,
        lessons,
        assessments,
        holidays,
        `Aggiornamento calendario/orario per ${nextClass.name}`,
        undefined,
        { skipDelayShift: true },
      );
    },
    [assessments, executeReplanForClass, holidays, lessons, units],
  );

  const deleteClassRoom = useCallback(
    async (classId: string) => {
      const now = Date.now();
      const cls = classes.find((c) => c.id === classId);
      if (!cls) return;
      await Promise.all([
        upsertEntitiesAndQueueSync('classes', [
          { ...cls, deleted: true, updatedAt: now, version: cls.version + 1 },
        ]),
        upsertEntitiesAndQueueSync(
          'units',
          units
            .filter((u) => u.classId === classId)
            .map((u) => ({
              ...u,
              deleted: true,
              updatedAt: now,
              version: u.version + 1,
            })),
        ),
        upsertEntitiesAndQueueSync(
          'lessons',
          lessons
            .filter((l) => l.classId === classId)
            .map((l) => ({
              ...l,
              deleted: true,
              updatedAt: now,
              version: l.version + 1,
            })),
        ),
        upsertEntitiesAndQueueSync(
          'assessments',
          assessments
            .filter((a) => a.classId === classId)
            .map((a) => ({
              ...a,
              deleted: true,
              updatedAt: now,
              version: a.version + 1,
            })),
        ),
      ]);
      await reloadFromIndexedDb();
      if (navigator.onLine) void runSyncCycle();
    },
    [
      assessments,
      classes,
      lessons,
      reloadFromIndexedDb,
      runSyncCycle,
      units,
    ],
  );

  const addHolidayAndReplan = useCallback(
    async (input: {
      classId: string | 'ALL';
      startDate: string;
      endDate: string;
      reason: string;
    }) => {
      const now = Date.now();
      const newHoliday: HolidayExclusion = {
        id: `hol-${crypto.randomUUID().slice(0, 8)}`,
        ...input,
        updatedAt: now,
        version: 1,
      };
      const nextHolidays = [...holidays, newHoliday];
      await upsertEntitiesAndQueueSync('holidays', [newHoliday]);

      const affectedClasses =
        input.classId === 'ALL'
          ? classes
          : classes.filter((c) => c.id === input.classId);

      for (const cls of affectedClasses) {
        await executeReplanForClass(
          cls,
          units,
          lessons,
          assessments,
          nextHolidays,
          `Sospensione lezioni: ${input.reason}`,
        );
      }
    },
    [
      assessments,
      classes,
      executeReplanForClass,
      holidays,
      lessons,
      units,
    ],
  );

  const removeHolidayAndReplan = useCallback(
    async (holidayId: string) => {
      const target = holidays.find((h) => h.id === holidayId);
      if (!target) return;
      const now = Date.now();
      const tombstone: HolidayExclusion = {
        ...target,
        deleted: true,
        updatedAt: now,
        version: target.version + 1,
      };
      const nextHolidays = holidays.filter((h) => h.id !== holidayId);
      await upsertEntitiesAndQueueSync('holidays', [tombstone]);

      const affectedClasses =
        target.classId === 'ALL'
          ? classes
          : classes.filter((c) => c.id === target.classId);
      for (const cls of affectedClasses) {
        await executeReplanForClass(
          cls,
          units,
          lessons,
          assessments,
          nextHolidays,
          `Ripristino date dopo rimozione: ${target.reason}`,
        );
      }
    },
    [
      assessments,
      classes,
      executeReplanForClass,
      holidays,
      lessons,
      units,
    ],
  );

  const importUnitsFromPdf = useCallback(
    async (classId: string, file: File, mode: 'ai' | 'local' = 'ai') => {
      const cls = classes.find((c) => c.id === classId);
      if (!cls) throw new Error('Classe non trovata.');

      type ExtractedUnitInput = {
        code?: string;
        continuesPrevious?: boolean;
        track?: 'primary' | 'secondary';
        trackLabel?: string;
        startDate?: string;
        tests?: ExtractedTestDraft[];
        title: string;
        term?: string;
        plannedHours?: number;
        priority?: string;
        prerequisites?: string[];
        explanationSummary?: string;
        exercisesSummary?: string;
        subtopics?: Array<{
          title: string;
          explanation: string;
          exercises: string;
          estimatedHours?: number;
        }>;
      };
      let extracted: ExtractedUnitInput[] = [];

      if (mode === 'local') {
        // Lettura senza AI direttamente nel browser: nessun server necessario
        let text = '';
        try {
          const { extractText, getDocumentProxy } = await import('unpdf');
          const doc = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
          const result = await extractText(doc, { mergePages: true });
          text = String(result.text || '').trim();
        } catch {
          throw new Error(
            'Impossibile leggere il testo interno del PDF. Verifica che il file non sia protetto da password.',
          );
        }
        if (text.length < 25) {
          throw new Error(
            'Il PDF non contiene testo selezionabile (probabilmente è una scansione). Prova con l’AI oppure aggiungi le unità a mano.',
          );
        }
        extracted = parseSyllabusText(
          text,
          cls.subject || 'Disciplina',
          cls.weeklyHours || 3,
          { schoolYearStart: cls.calendar.schoolYearStart },
        );
      } else {
        const pdfBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Impossibile leggere il PDF.'));
          reader.readAsDataURL(file);
        });

        const endpoint = '/api/syllabus/parse-pdf';
        const controller = new AbortController();
        const timeoutId = setTimeout(
          () => controller.abort(),
          75000,
        );
        let res: Response;
        try {
          res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              pdfBase64,
              fileName: file.name,
              subject: cls.subject,
              className: cls.name,
              weeklyHours: cls.weeklyHours,
            }),
            signal: controller.signal,
          });
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            throw new Error(
              'Tempo scaduto durante l’analisi del PDF. Puoi riprovare oppure importare la struttura direttamente dal testo del PDF senza AI.',
            );
          }
          throw err;
        } finally {
          clearTimeout(timeoutId);
        }

        const rawBody = await res.text();
        let data: {
          error?: string;
          units?: Array<{
            title: string;
            term?: string;
            plannedHours?: number;
            priority?: string;
            prerequisites?: string[];
            explanationSummary?: string;
            exercisesSummary?: string;
            subtopics?: Array<{
              title: string;
              explanation: string;
              exercises: string;
              estimatedHours?: number;
            }>;
          }>;
        } = {};
        try {
          data = JSON.parse(rawBody);
        } catch {
          throw new Error(
            res.ok
              ? 'Risposta non valida dal server durante la lettura del PDF.'
              : `Errore del server (${res.status}) durante l’elaborazione del PDF.`,
          );
        }

        if (!res.ok) {
          throw new Error(data.error || 'Errore durante la lettura del PDF.');
        }
        extracted = data.units ?? [];
      }

      const now = Date.now();
      if (extracted.length === 0) {
        throw new Error('Nessuna unità didattica individuata nel PDF.');
      }

      // Soft-delete existing units & lessons for this class so the full-year PDF starts cleanly from day 1 of school
      const oldUnitsTombstones: DidacticUnit[] = units
        .filter((u) => u.classId === classId)
        .map((u) => ({
          ...u,
          deleted: true,
          updatedAt: now,
          version: u.version + 1,
        }));

      const oldLessonsTombstones: LessonSlot[] = lessons
        .filter((l) => l.classId === classId)
        .map((l) => ({
          ...l,
          deleted: true,
          updatedAt: now,
          version: l.version + 1,
        }));

      const oldAssessmentsTombstones: Assessment[] = assessments
        .filter((a) => a.classId === classId)
        .map((a) => ({
          ...a,
          deleted: true,
          updatedAt: now,
          version: a.version + 1,
        }));

      // Se il piano indica le date, le unità seguono l'ordine cronologico (alternando i filoni)
      if (extracted.some((u) => u.startDate)) {
        extracted = extracted
          .map((u, i) => ({ u, i }))
          .sort((a, b) => {
            const da = a.u.startDate ?? '9999';
            const db = b.u.startDate ?? '9999';
            if (da !== db) return da.localeCompare(db);
            const ta = a.u.track === 'secondary' ? 1 : 0;
            const tb = b.u.track === 'secondary' ? 1 : 0;
            return ta - tb || a.i - b.i;
          })
          .map((x) => x.u);
      }

      const newUnits: DidacticUnit[] = extracted.map((u, idx) => {
        const term: TermType = u.startDate
          ? u.startDate >= cls.calendar.pentamestreStart
            ? 'pentamestre'
            : 'trimestre'
          : u.term?.toLowerCase() === 'pentamestre'
            ? 'pentamestre'
            : 'trimestre';
        const priorityRaw = u.priority?.toLowerCase();
        const priority: UnitPriority =
          priorityRaw === 'essenziale' || priorityRaw === 'approfondimento'
            ? priorityRaw
            : 'standard';

        return {
          id: `u-${classId}-${now}-${idx}`,
          classId,
          order: idx + 1,
          title: u.title || `Unità Didattica ${idx + 1}`,
          term,
          plannedHours: Math.max(2, Math.round(u.plannedHours || 10)),
          completedHours: 0,
          priority,
          prerequisites: Array.isArray(u.prerequisites) ? u.prerequisites : [],
          explanationSummary:
            u.explanationSummary || 'Spiegazione teorica dei concetti chiave.',
          exercisesSummary:
            u.exercisesSummary || 'Esercitazioni guidate e compiti applicativi.',
          subtopics: (u.subtopics ?? []).map((s, sIdx) => ({
            id: `sub-${now}-${idx}-${sIdx}`,
            title: s.title || `Lezione ${sIdx + 1}`,
            explanation: s.explanation || '',
            exercises: s.exercises || '',
            estimatedHours: Math.max(1, Math.round(s.estimatedHours || 2)),
          })),
          status: 'da_iniziare',
          track: u.track ?? inferUnitTrack(u.title || ''),
          updatedAt: now,
          version: 1,
        };
      });

      // Parti successive di un'unità a cavallo dei periodi: stessa unità per l'insegnante,
      // numerazione continua (la seconda parte prende un numero frazionario per l'ordinamento).
      let shown = 0;
      newUnits.forEach((unit, idx) => {
        const draft = extracted[idx];
        if (draft.continuesPrevious && draft.code) {
          const parentIdx = extracted.findIndex((d, j) => j < idx && d.code === draft.code && !d.continuesPrevious);
          if (parentIdx >= 0) {
            unit.continuationOf = newUnits[parentIdx].id;
            unit.title = newUnits[parentIdx].title;
            unit.order = shown + 0.5;
            return;
          }
        }
        shown += 1;
        unit.order = shown;
      });

      // Due filoni nel piano (es. algebra e geometria): i giorni scelti dal docente valgono
      // dalla prima lezione del secondo filone indicata nel piano, non da una data predefinita.
      const pt = cls.parallelTracks;
      const secondaryStarts = extracted
        .filter((u) => u.track === 'secondary' && u.startDate)
        .map((u) => u.startDate!)
        .sort();
      const parallelTracks =
        pt?.enabled && secondaryStarts.length > 0
          ? {
              ...pt,
              startDate: secondaryStarts[0],
              primaryLabel:
                extracted.find((u) => u.track === 'primary' && u.trackLabel)?.trackLabel ??
                pt.primaryLabel,
              secondaryLabel:
                extracted.find((u) => u.track === 'secondary' && u.trackLabel)?.trackLabel ??
                pt.secondaryLabel,
            }
          : pt;

      const updatedClass: ClassRoom = {
        ...cls,
        parallelTracks,
        syllabusFileName: file.name,
        updatedAt: now,
        version: cls.version + 1,
      };

      // Verifiche indicate nel piano (con correzione), già collocate nella settimana prevista
      const plannedAssessments = placePlannedAssessments({
        classRoom: updatedClass,
        holidays,
        drafts: extracted,
        units: newUnits,
        now,
      });

      await Promise.all([
        upsertEntitiesAndQueueSync('classes', [updatedClass]),
        upsertEntitiesAndQueueSync('units', [...oldUnitsTombstones, ...newUnits]),
        upsertEntitiesAndQueueSync('lessons', oldLessonsTombstones),
        upsertEntitiesAndQueueSync('assessments', [
          ...oldAssessmentsTombstones,
          ...plannedAssessments,
        ]),
      ]);

      const nextUnits = [
        ...units.filter((u) => u.classId !== classId),
        ...newUnits,
      ];
      const nextLessons = lessons.filter((l) => l.classId !== classId);
      const nextAssessments = [
        ...assessments.filter((a) => a.classId !== classId),
        ...plannedAssessments,
      ];

      await executeReplanForClass(
        updatedClass,
        nextUnits,
        nextLessons,
        nextAssessments,
        holidays,
        `Importazione programmazione annuale da ${file.name}`,
        updatedClass.calendar.schoolYearStart,
      );

      return newUnits.filter((u) => !u.continuationOf).length;
    },
    [
      assessments,
      classes,
      executeReplanForClass,
      holidays,
      lessons,
      units,
    ],
  );

  /** Programmazione della classe così com'è ora, da salvare su file. */
  const exportPlanTemplate = useCallback(
    (classId: string): string | null => {
      const cls = classes.find((c) => c.id === classId);
      if (!cls) return null;
      return JSON.stringify(buildPlanTemplate(cls, units, lessons, assessments), null, 2);
    },
    [assessments, classes, lessons, units],
  );

  /**
   * Ricarica una programmazione salvata (anche dell'anno prima) sul calendario della classe:
   * sostituisce unità, lezioni e prove attuali.
   */
  const importPlanTemplate = useCallback(
    async (classId: string, text: string) => {
      const cls = classes.find((c) => c.id === classId);
      if (!cls) throw new Error('Classe non trovata.');
      const template = parsePlanTemplate(text);
      const now = Date.now();
      const applied = applyPlanTemplate({ template, classRoom: cls, holidays, now });

      const tomb = <T extends { version: number }>(x: T): T => ({
        ...x,
        deleted: true,
        updatedAt: now,
        version: x.version + 1,
      });
      const updatedClass: ClassRoom = {
        ...cls,
        ...applied.settings,
        parallelTracks: applied.parallelTracks,
        syllabusFileName: `Programmazione salvata (${template.className}, ${template.schoolYearStart.slice(0, 4)}/${Number(template.schoolYearStart.slice(0, 4)) + 1})`,
        updatedAt: now,
        version: cls.version + 1,
      };
      await Promise.all([
        upsertEntitiesAndQueueSync('classes', [updatedClass]),
        upsertEntitiesAndQueueSync('units', [
          ...units.filter((u) => u.classId === classId).map(tomb),
          ...applied.units,
        ]),
        upsertEntitiesAndQueueSync('lessons', lessons.filter((l) => l.classId === classId).map(tomb)),
        upsertEntitiesAndQueueSync('assessments', [
          ...assessments.filter((a) => a.classId === classId).map(tomb),
          ...applied.assessments,
        ]),
      ]);
      await executeReplanForClass(
        updatedClass,
        [...units.filter((u) => u.classId !== classId), ...applied.units],
        lessons.filter((l) => l.classId !== classId),
        [...assessments.filter((a) => a.classId !== classId), ...applied.assessments],
        holidays,
        `Programmazione salvata caricata`,
        updatedClass.calendar.schoolYearStart,
      );
      return {
        units: applied.units.filter((u) => !u.continuationOf).length,
        lessons: template.events.filter((e) => e.kind === 'lezione').length,
        assessments: applied.assessments.length,
        unplaced: applied.unplaced,
        sameYear: template.schoolYearStart === cls.calendar.schoolYearStart,
      };
    },
    [assessments, classes, executeReplanForClass, holidays, lessons, units],
  );

  const addManualUnit = useCallback(
    async (
      classId: string,
      input: {
        title: string;
        term: TermType;
        plannedHours: number;
        priority: UnitPriority;
        track?: UnitTrack;
        explanationSummary: string;
        exercisesSummary: string;
      },
    ) => {
      const cls = classes.find((c) => c.id === classId);
      if (!cls) return;
      const now = Date.now();
      const classUnits = units.filter((u) => u.classId === classId);
      const newUnit: DidacticUnit = {
        id: `u-${classId}-${now}`,
        classId,
        order: classUnits.length + 1,
        title: input.title,
        term: input.term,
        plannedHours: input.plannedHours,
        completedHours: 0,
        priority: input.priority,
        track: input.track ?? inferUnitTrack(input.title),
        prerequisites: [],
        explanationSummary: input.explanationSummary,
        exercisesSummary: input.exercisesSummary,
        subtopics: [
          {
            id: `sub-${now}-1`,
            title: `${input.title} — Teoria ed esempi`,
            explanation: input.explanationSummary,
            exercises: input.exercisesSummary,
            estimatedHours: Math.max(1, Math.ceil(input.plannedHours / 2)),
          },
          {
            id: `sub-${now}-2`,
            title: `${input.title} — Consolidamento ed esercizi`,
            explanation: 'Ripasso guidato e risoluzione casi notevoli.',
            exercises: input.exercisesSummary,
            estimatedHours: Math.max(1, Math.floor(input.plannedHours / 2)),
          },
        ],
        status: 'da_iniziare',
        updatedAt: now,
        version: 1,
      };
      const nextUnits = [...units, newUnit];
      await upsertEntitiesAndQueueSync('units', [newUnit]);
      await executeReplanForClass(
        cls,
        nextUnits,
        lessons,
        assessments,
        holidays,
        `Nuova unità aggiunta: ${input.title}`,
        undefined,
        { skipDelayShift: true },
      );
    },
    [assessments, classes, executeReplanForClass, holidays, lessons, units],
  );

  const saveAssessment = useCallback(
    async (
      classId: string,
      input: {
        id?: string;
        title: string;
        term: TermType;
        kind: AssessmentKind;
        scope?: AssessmentScope;
        scheduledDate: string;
        status?: AssessmentStatus;
        unitIds?: string[];
        durationMinutes?: number | null;
        participantsNote?: string;
      },
    ) => {
      const fresh = await loadAllLocalData();
      const cls = fresh.classes.find((c) => c.id === classId);
      if (!cls) return;
      const now = Date.now();
      const existing = input.id
        ? fresh.assessments.find((a) => a.id === input.id)
        : undefined;
      const effectiveTerm: TermType =
        input.scheduledDate <= cls.calendar.trimestreEnd
          ? 'trimestre'
          : input.scheduledDate >= cls.calendar.pentamestreStart
            ? 'pentamestre'
            : input.term;
      const termEnd =
        effectiveTerm === 'trimestre'
          ? cls.calendar.trimestreEnd
          : cls.calendar.pentamestreEnd;
      const daysDiff = Math.round(
        (new Date(`${termEnd}T00:00:00Z`).getTime() -
          new Date(`${input.scheduledDate}T00:00:00Z`).getTime()) /
          (1000 * 60 * 60 * 24),
      );

      const effectiveScope: AssessmentScope =
        input.scope ?? existing?.scope ?? 'conclusiva';
      const effectiveStatus: AssessmentStatus =
        input.status ?? (existing?.status === 'svolta' ? 'svolta' : 'pianificata');
      const effectiveUnitIds = input.unitIds ?? existing?.unitIds ?? [];

      const record: Assessment = {
        // Mantiene i campi delle prove collegate (purpose, parentAssessmentId...)
        ...(existing ?? {}),
        id: existing?.id ?? `asmt-${classId}-${now}-${Math.random().toString(36).slice(2, 6)}`,
        classId,
        term: effectiveTerm,
        title: input.title,
        kind: input.kind,
        scope: effectiveScope,
        scheduledDate: input.scheduledDate,
        termEndDate: termEnd,
        daysBeforeTermEnd: daysDiff,
        unitIds: effectiveUnitIds,
        status: effectiveStatus,
        rescheduleReason: undefined,
        durationMinutes:
          input.durationMinutes === null
            ? undefined
            : (input.durationMinutes ?? existing?.durationMinutes),
        participantsNote:
          input.participantsNote !== undefined
            ? input.participantsNote.trim() || undefined
            : existing?.participantsNote,
        updatedAt: now,
        version: (existing?.version ?? 0) + 1,
      };

      const nextAssessments = existing
        ? fresh.assessments.map((a) => (a.id === existing.id ? record : a))
        : [...fresh.assessments, record];

      let nextUnits = fresh.units;
      if (
        existing &&
        existing.scope !== 'intermedia' &&
        effectiveScope === 'intermedia' &&
        effectiveUnitIds.length > 0
      ) {
        const reopenSet = new Set(effectiveUnitIds);
        const reopenedUnits: DidacticUnit[] = [];
        nextUnits = fresh.units.map((u) => {
          if (u.classId === classId && reopenSet.has(u.id) && u.manuallyCompleted) {
            const updated: DidacticUnit = {
              ...u,
              manuallyCompleted: false,
              status: u.completedHours > 0 ? 'in_corso' : 'da_iniziare',
              updatedAt: now,
              version: u.version + 1,
            };
            reopenedUnits.push(updated);
            return updated;
          }
          return u;
        });
        if (reopenedUnits.length > 0) {
          await upsertEntitiesAndQueueSync('units', reopenedUnits);
        }
      }

      await upsertEntitiesAndQueueSync('assessments', [record]);
      await executeReplanForClass(
        cls,
        nextUnits,
        fresh.lessons,
        nextAssessments,
        fresh.holidays,
        `Aggiornamento verifica: ${record.title}`,
        undefined,
        { skipDelayShift: true },
      );
    },
    [executeReplanForClass],
  );

  const saveBatchAssessments = useCallback(
    async (
      classId: string,
      drafts: AssessmentDraftInput[],
      deleteIds: string[] = [],
    ) => {
      const fresh = await loadAllLocalData();
      const cls = fresh.classes.find((c) => c.id === classId);
      if (!cls) return;
      const now = Date.now();
      const existingById = new Map(fresh.assessments.map((a) => [a.id, a]));
      const deleteSet = new Set(deleteIds);
      // Le prove collegate non ancora svolte seguono la verifica di origine eliminata
      for (const a of fresh.assessments) {
        if (
          a.parentAssessmentId &&
          deleteSet.has(a.parentAssessmentId) &&
          !a.deleted &&
          a.status !== 'svolta'
        ) {
          deleteSet.add(a.id);
        }
      }

      const upsertedRecords: Assessment[] = drafts.map((d, idx) => {
        const existing = d.id ? existingById.get(d.id) : undefined;
        const effectiveTerm: TermType =
          d.scheduledDate <= cls.calendar.trimestreEnd
            ? 'trimestre'
            : d.scheduledDate >= cls.calendar.pentamestreStart
              ? 'pentamestre'
              : d.term;
        const termEnd =
          effectiveTerm === 'trimestre'
            ? cls.calendar.trimestreEnd
            : cls.calendar.pentamestreEnd;
        const daysDiff = Math.round(
          (new Date(`${termEnd}T00:00:00Z`).getTime() -
            new Date(`${d.scheduledDate}T00:00:00Z`).getTime()) /
            (1000 * 60 * 60 * 24),
        );
        return {
          ...(existing ?? {}),
          id: existing?.id ?? `asmt-${classId}-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          classId,
          term: effectiveTerm,
          title: d.title.trim(),
          kind: d.kind,
          scope: d.scope ?? existing?.scope ?? 'conclusiva',
          scheduledDate: d.scheduledDate,
          termEndDate: termEnd,
          daysBeforeTermEnd: daysDiff,
          unitIds: [...d.unitIds],
          status:
            d.status ?? (existing?.status === 'svolta' ? 'svolta' : 'pianificata'),
          rescheduleReason: undefined,
          updatedAt: now,
          version: (existing?.version ?? 0) + 1,
        };
      });

      const tombstones: Assessment[] = fresh.assessments
        .filter((a) => deleteSet.has(a.id) && a.status !== 'svolta')
        .map((a) => ({
          ...a,
          deleted: true,
          updatedAt: now,
          version: a.version + 1,
        }));

      const upsertedMap = new Map(upsertedRecords.map((r) => [r.id, r]));
      const nextAssessments: Assessment[] = [
        ...fresh.assessments
          .filter((a) => !deleteSet.has(a.id) && !upsertedMap.has(a.id)),
        ...upsertedRecords,
      ];

      await upsertEntitiesAndQueueSync('assessments', [
        ...upsertedRecords,
        ...tombstones,
      ]);

      await executeReplanForClass(
        cls,
        fresh.units,
        fresh.lessons,
        nextAssessments,
        fresh.holidays,
        `Configurazione verifiche per ${cls.name}`,
        undefined,
        { skipDelayShift: true },
      );
    },
    [executeReplanForClass],
  );

  const deleteAssessment = useCallback(
    async (assessmentId: string) => {
      const target = assessments.find((a) => a.id === assessmentId);
      if (!target) return;
      const cls = classes.find((c) => c.id === target.classId);
      const now = Date.now();
      // Elimina anche le prove collegate non ancora svolte
      const children = assessments.filter(
        (a) =>
          a.parentAssessmentId === assessmentId &&
          !a.deleted &&
          a.status !== 'svolta',
      );
      const removedIds = new Set([assessmentId, ...children.map((c) => c.id)]);
      const tombstones: Assessment[] = [target, ...children].map((a) => ({
        ...a,
        deleted: true,
        updatedAt: now,
        version: a.version + 1,
      }));
      const nextAssessments = assessments.filter((a) => !removedIds.has(a.id));
      await upsertEntitiesAndQueueSync('assessments', tombstones);
      if (cls) {
        await executeReplanForClass(
          cls,
          units,
          lessons,
          nextAssessments,
          holidays,
          `Rimossa verifica: ${target.title}`,
          undefined,
          { skipDelayShift: true },
        );
      } else {
        await reloadFromIndexedDb();
      }
    },
    [assessments, classes, executeReplanForClass, holidays, lessons, reloadFromIndexedDb, units],
  );

  /**
   * Segna una verifica come svolta (se non lo è già) e crea in un colpo solo
   * le prove collegate scelte dal docente. Un solo ricalcolo del piano.
   */
  const addFollowUpAssessments = useCallback(
    async (
      parentId: string,
      drafts: FollowUpDraftInput[],
      options?: { markParentDone?: boolean },
    ) => {
      const fresh = await loadAllLocalData();
      const parent = fresh.assessments.find((a) => a.id === parentId && !a.deleted);
      if (!parent) return;
      const cls = fresh.classes.find((c) => c.id === parent.classId);
      if (!cls) return;
      const now = Date.now();

      const toUpsert: Assessment[] = [];
      const updatedParent: Assessment =
        options?.markParentDone && parent.status !== 'svolta'
          ? { ...parent, status: 'svolta', updatedAt: now, version: parent.version + 1 }
          : parent;
      if (updatedParent !== parent) toUpsert.push(updatedParent);

      drafts.forEach((d, idx) => {
        if (!d.scheduledDate) return;
        const info = computeTermInfo(cls, d.scheduledDate, parent.term);
        toUpsert.push({
          id: `asmt-${cls.id}-${now}-f${idx}-${Math.random().toString(36).slice(2, 6)}`,
          classId: cls.id,
          term: info.term,
          title: d.title.trim() || parent.title,
          kind: d.kind,
          scope: 'intermedia',
          scheduledDate: d.scheduledDate,
          termEndDate: info.termEndDate,
          daysBeforeTermEnd: info.daysBeforeTermEnd,
          unitIds: [...parent.unitIds],
          status: 'pianificata',
          purpose: d.purpose,
          parentAssessmentId: parent.id,
          durationMinutes:
            d.durationMinutes && d.durationMinutes > 0 ? Math.round(d.durationMinutes) : undefined,
          participantsNote: d.participantsNote?.trim() || undefined,
          updatedAt: now,
          version: 1,
        });
      });

      if (toUpsert.length === 0) return;
      const upsertIds = new Set(toUpsert.map((a) => a.id));
      const nextAssessments = [
        ...fresh.assessments.filter((a) => !upsertIds.has(a.id)),
        ...toUpsert,
      ];
      await upsertEntitiesAndQueueSync('assessments', toUpsert);
      await executeReplanForClass(
        cls,
        fresh.units,
        fresh.lessons,
        nextAssessments,
        fresh.holidays,
        `Prove collegate a: ${parent.title}`,
        undefined,
        { skipDelayShift: true },
      );
    },
    [executeReplanForClass],
  );

  /** Segna una prova come corretta (o annulla il segno). */
  const setAssessmentCorrected = useCallback(
    async (assessmentId: string, corrected: boolean) => {
      const fresh = await loadAllLocalData();
      const target = fresh.assessments.find((a) => a.id === assessmentId);
      if (!target) return;
      const updated: Assessment = {
        ...target,
        correctedAt: corrected ? getTodayIso() : undefined,
        updatedAt: Date.now(),
        version: target.version + 1,
      };
      await upsertEntitiesAndQueueSync('assessments', [updated]);
      await reloadFromIndexedDb();
      if (navigator.onLine) void runSyncCycle();
    },
    [reloadFromIndexedDb, runSyncCycle],
  );

  const saveCommitment = useCallback(
    async (input: Omit<Commitment, 'id' | 'updatedAt' | 'version'> & { id?: string }) => {
      const fresh = await loadAllLocalData();
      const existing = input.id
        ? fresh.commitments.find((c) => c.id === input.id)
        : undefined;
      const now = Date.now();
      const record: Commitment = {
        ...(existing ?? {}),
        ...input,
        id: existing?.id ?? `cmt-${now}-${Math.random().toString(36).slice(2, 7)}`,
        title: input.title.trim(),
        location: input.location?.trim() || undefined,
        notes: input.notes?.trim() || undefined,
        classId: input.classId || null,
        repeatWeeklyUntil:
          input.repeatWeeklyUntil && input.repeatWeeklyUntil > input.date
            ? input.repeatWeeklyUntil
            : undefined,
        updatedAt: now,
        version: (existing?.version ?? 0) + 1,
      };
      await upsertEntitiesAndQueueSync('commitments', [record]);
      await reloadFromIndexedDb();
      if (navigator.onLine) void runSyncCycle();
    },
    [reloadFromIndexedDb, runSyncCycle],
  );

  const deleteCommitment = useCallback(
    async (commitmentId: string) => {
      const fresh = await loadAllLocalData();
      const target = fresh.commitments.find((c) => c.id === commitmentId);
      if (!target) return;
      await upsertEntitiesAndQueueSync('commitments', [
        { ...target, deleted: true, updatedAt: Date.now(), version: target.version + 1 },
      ]);
      await reloadFromIndexedDb();
      if (navigator.onLine) void runSyncCycle();
    },
    [reloadFromIndexedDb, runSyncCycle],
  );

  const updateUnit = useCallback(
    async (updatedUnit: DidacticUnit) => {
      const cls = classes.find((c) => c.id === updatedUnit.classId);
      const nextUnit: DidacticUnit = {
        ...updatedUnit,
        updatedAt: Date.now(),
        version: updatedUnit.version + 1,
      };
      // Le parti di proseguimento seguono titolo, priorità e filone della prima parte
      const parts: DidacticUnit[] = units
        .filter((u) => u.continuationOf === nextUnit.id && !u.deleted)
        .map((u) => ({
          ...u,
          title: nextUnit.title,
          priority: nextUnit.priority,
          track: nextUnit.track,
          updatedAt: Date.now(),
          version: u.version + 1,
        }));
      const changed = new Map([nextUnit, ...parts].map((u) => [u.id, u]));
      const nextUnits = units.map((u) => changed.get(u.id) ?? u);
      await upsertEntitiesAndQueueSync('units', [...changed.values()]);
      if (cls) {
        await executeReplanForClass(
          cls,
          nextUnits,
          lessons,
          assessments,
          holidays,
          `Modifica unità didattica: ${nextUnit.title}`,
          undefined,
          { skipDelayShift: true },
        );
      } else {
        await reloadFromIndexedDb();
      }
    },
    [assessments, classes, executeReplanForClass, holidays, lessons, reloadFromIndexedDb, units],
  );

  /**
   * Lezione saltata: il docente decide se l'argomento va recuperato (passa alla lezione
   * successiva, comportamento predefinito) oppure eliminato dal programma.
   */
  const setLessonTopicDropped = useCallback(
    async (lessonId: string, dropped: boolean) => {
      const target = lessons.find((l) => l.id === lessonId);
      if (!target || !target.unitId) return null;
      const cls = classes.find((c) => c.id === target.classId);
      const unit = units.find((u) => u.id === target.unitId);
      if (!cls || !unit) return null;
      const titles = target.lessonTopic.split(' · ').map((t) => t.trim());
      const ids = new Set(
        target.subtopicIds?.length
          ? target.subtopicIds
          : unit.subtopics.filter((x) => titles.includes(x.title)).map((x) => x.id),
      );
      const now = Date.now();
      const updatedUnit: DidacticUnit = {
        ...unit,
        subtopics: unit.subtopics.map((x) => (ids.has(x.id) ? { ...x, dropped } : x)),
        updatedAt: now,
        version: unit.version + 1,
      };
      const updatedLesson: LessonSlot = {
        ...target,
        topicsDropped: dropped,
        subtopicIds: [...ids],
        updatedAt: now,
        version: target.version + 1,
      };
      const nextUnits = units.map((u) => (u.id === unit.id ? updatedUnit : u));
      const nextLessons = lessons.map((l) => (l.id === lessonId ? updatedLesson : l));
      await upsertEntitiesAndQueueSync('units', [updatedUnit]);
      await upsertEntitiesAndQueueSync('lessons', [updatedLesson]);
      const d = new Date(`${target.date}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 1);
      const dayAfter = d.toISOString().slice(0, 10);
      const today = getTodayIso();
      return executeReplanForClass(
        cls,
        nextUnits,
        nextLessons,
        assessments,
        holidays,
        dropped
          ? `Argomento della lezione del ${formatItalianDate(target.date)} eliminato`
          : `Argomento della lezione del ${formatItalianDate(target.date)} ripristinato`,
        dayAfter > today ? dayAfter : today,
        { skipDelayShift: true },
      );
    },
    [assessments, classes, executeReplanForClass, holidays, lessons, units],
  );

  const deleteUnit = useCallback(
    async (unitId: string) => {
      const target = units.find((u) => u.id === unitId);
      if (!target) return;
      const cls = classes.find((c) => c.id === target.classId);
      const removed = units.filter((u) => u.id === unitId || u.continuationOf === unitId);
      const tombstones: DidacticUnit[] = removed.map((u) => ({
        ...u,
        deleted: true,
        updatedAt: Date.now(),
        version: u.version + 1,
      }));
      const removedIds = new Set(removed.map((u) => u.id));
      const nextUnits = units.filter((u) => !removedIds.has(u.id));
      await upsertEntitiesAndQueueSync('units', tombstones);
      if (cls) {
        await executeReplanForClass(
          cls,
          nextUnits,
          lessons,
          assessments,
          holidays,
          `Rimozione unità didattica: ${target.title}`,
          undefined,
          { skipDelayShift: true },
        );
      } else {
        await reloadFromIndexedDb();
      }
    },
    [assessments, classes, executeReplanForClass, holidays, lessons, reloadFromIndexedDb, units],
  );

  const updateLessonPlan = useCallback(
    async (
      lessonId: string,
      patch: {
        lessonTopic: string;
        explanationPlan: string;
        exercisesPlan: string;
        unitId?: string | null;
        activities?: LessonActivity[];
      },
    ) => {
      const fresh = await loadAllLocalData();
      const target = fresh.lessons.find((l) => l.id === lessonId);
      if (!target) return;
      const cls = fresh.classes.find((c) => c.id === target.classId);
      const nextUnitId =
        patch.unitId !== undefined ? patch.unitId : target.unitId;
      const matchedUnit = nextUnitId
        ? fresh.units.find((u) => u.id === nextUnitId)
        : undefined;

      let activityPatch: Partial<LessonSlot> = {
        explanationPlan: patch.explanationPlan.trim(),
        exercisesPlan: patch.exercisesPlan.trim(),
      };
      if (patch.activities) {
        const cleaned = patch.activities
          .map((a) => ({
            ...a,
            minutes: Math.max(0, Math.round(a.minutes)),
            description: a.description.trim(),
          }))
          .filter((a) => a.minutes > 0 || a.linkedAssessmentId);
        const activitiesChanged = !sameActivities(
          cleaned,
          getLessonActivities(target),
        );
        if (activitiesChanged || target.activities) {
          activityPatch = {
            activities: cleaned,
            ...deriveLegacyFields(cleaned, target.lessonType),
          };
        }
      }

      const updatedLesson: LessonSlot = {
        ...target,
        unitId: nextUnitId,
        unitTitle: matchedUnit ? matchedUnit.title : target.unitTitle,
        lessonTopic: patch.lessonTopic.trim() || target.lessonTopic,
        ...activityPatch,
        manuallyEdited: true,
        updatedAt: Date.now(),
        version: target.version + 1,
      };
      await upsertEntitiesAndQueueSync('lessons', [updatedLesson]);
      const nextLessons = fresh.lessons.map((l) =>
        l.id === lessonId ? updatedLesson : l,
      );

      if (cls) {
        const todayIso = getTodayIso();
        const anchor =
          todayIso >= cls.calendar.schoolYearStart
            ? todayIso
            : cls.calendar.schoolYearStart;
        if (updatedLesson.date >= anchor) {
          await executeReplanForClass(
            cls,
            fresh.units,
            nextLessons,
            fresh.assessments,
            fresh.holidays,
            `Lezione personalizzata del ${updatedLesson.date}`,
            anchor,
            { skipDelayShift: true },
          );
          return;
        }
      }

      await reloadFromIndexedDb();
      if (navigator.onLine) {
        void runSyncCycle();
      }
    },
    [executeReplanForClass, reloadFromIndexedDb, runSyncCycle],
  );

  const completeUnitAndReplan = useCallback(
    async (unitId: string) => {
      const fresh = await loadAllLocalData();
      const target = fresh.units.find((u) => u.id === unitId);
      if (!target) return null;
      const cls = fresh.classes.find((c) => c.id === target.classId);
      if (!cls) return null;
      const now = Date.now();

      const updatedUnit: DidacticUnit = {
        ...target,
        manuallyCompleted: true,
        status: 'completata',
        updatedAt: now,
        version: target.version + 1,
      };
      const nextUnits = fresh.units.map((u) =>
        u.id === unitId ? updatedUnit : u,
      );
      await upsertEntitiesAndQueueSync('units', [updatedUnit]);

      return executeReplanForClass(
        cls,
        nextUnits,
        fresh.lessons,
        fresh.assessments,
        fresh.holidays,
        `Concluso argomento: ${target.title}`,
        undefined,
        { skipDelayShift: true },
      );
    },
    [executeReplanForClass],
  );

  const resetAndReplanFromStart = useCallback(
    async (classId: string) => {
      const fresh = await loadAllLocalData();
      const cls = fresh.classes.find((c) => c.id === classId);
      if (!cls) return null;
      const now = Date.now();

      const oldLessonsTombstones: LessonSlot[] = fresh.lessons
        .filter((l) => l.classId === classId)
        .map((l) => ({
          ...l,
          deleted: true,
          updatedAt: now,
          version: l.version + 1,
        }));

      const resetUnits: DidacticUnit[] = fresh.units.map((u) =>
        u.classId === classId
          ? {
              ...u,
              completedHours: 0,
              manuallyCompleted: false,
              status: 'da_iniziare',
              updatedAt: now,
              version: u.version + 1,
            }
          : u,
      );

      await Promise.all([
        upsertEntitiesAndQueueSync('lessons', oldLessonsTombstones),
        upsertEntitiesAndQueueSync(
          'units',
          resetUnits.filter((u) => u.classId === classId),
        ),
      ]);

      const remainingLessons = fresh.lessons.filter((l) => l.classId !== classId);

      return executeReplanForClass(
        cls,
        resetUnits,
        remainingLessons,
        fresh.assessments,
        fresh.holidays,
        `Rigenerazione completa dal primo giorno di scuola (${cls.name})`,
        cls.calendar.schoolYearStart,
        { skipDelayShift: true },
      );
    },
    [executeReplanForClass],
  );

  const redistributeAssessments = useCallback(
    async (targetClassId: string | 'ALL') => {
      const fresh = await loadAllLocalData();
      const targets =
        targetClassId === 'ALL'
          ? fresh.classes
          : fresh.classes.filter((c) => c.id === targetClassId);
      let shiftedTotal = 0;
      for (const cls of targets) {
        const summary = await executeReplanForClass(
          cls,
          undefined,
          undefined,
          undefined,
          undefined,
          `Verifica compatibilità calendario e margine 21 giorni (${cls.name})`,
          undefined,
          { skipDelayShift: true },
        );
        shiftedTotal += summary.shiftedAssessments.length;
      }
      return { classesUpdated: targets.length, shiftedTotal };
    },
    [executeReplanForClass],
  );

  const markNotificationRead = useCallback(
    async (id: string) => {
      await markNotificationReadLocal(id);
      await reloadFromIndexedDb();
    },
    [reloadFromIndexedDb],
  );

  const markAllNotificationsRead = useCallback(async () => {
    await markAllNotificationsReadLocal();
    await reloadFromIndexedDb();
  }, [reloadFromIndexedDb]);

  const updateSyncCode = useCallback(
    async (newCode: string) => {
      const finalCode = await setSyncWorkspaceCode(newCode);
      setSyncState((prev) => ({ ...prev, syncCode: finalCode }));
      await pushFullSnapshotIfServerEmpty(finalCode, syncState.deviceId);
      await runSyncCycle(finalCode, syncState.deviceId);
    },
    [runSyncCycle, syncState.deviceId],
  );

  const resetDemoWorkspace = useCallback(async () => {
    await clearAllStores();
    const seed = buildInitialSeedWorkspace();
    await Promise.all([
      upsertEntitiesAndQueueSync('classes', seed.classes, true),
      upsertEntitiesAndQueueSync('units', seed.units, true),
      upsertEntitiesAndQueueSync('lessons', seed.lessons, true),
      upsertEntitiesAndQueueSync('assessments', seed.assessments, true),
      upsertEntitiesAndQueueSync('holidays', seed.holidays, true),
      saveNotifications(seed.notifications),
      setMeta('seeded', true),
    ]);
    await reloadFromIndexedDb();
  }, [reloadFromIndexedDb]);

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  return {
    loading,
    classes,
    units,
    lessons,
    assessments,
    holidays,
    commitments,
    notifications,
    unreadNotificationsCount,
    lastRescheduleByClass,
    diagnostics,
    syncState,
    pushPermission,
    requestPushNotifications,
    logLessonOutcome,
    setLessonTopicDropped,
    exportPlanTemplate,
    importPlanTemplate,
    createClassRoom,
    updateClassRoom,
    deleteClassRoom,
    addHolidayAndReplan,
    removeHolidayAndReplan,
    importUnitsFromPdf,
    addManualUnit,
    updateUnit,
    deleteUnit,
    updateLessonPlan,
    completeUnitAndReplan,
    saveAssessment,
    saveBatchAssessments,
    deleteAssessment,
    addFollowUpAssessments,
    setAssessmentCorrected,
    saveCommitment,
    deleteCommitment,
    redistributeAssessments,
    resetAndReplanFromStart,
    executeReplanForClass,
    markNotificationRead,
    markAllNotificationsRead,
    updateSyncCode,
    forceSyncNow: () => runSyncCycle(),
    resetDemoWorkspace,
  };
}
