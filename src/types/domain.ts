export type TermType = 'trimestre' | 'pentamestre';

export type UnitPriority = 'essenziale' | 'standard' | 'approfondimento';

export type UnitStatus =
  | 'da_iniziare'
  | 'in_corso'
  | 'completata'
  | 'in_ritardo'
  | 'condensata';

export type LessonType =
  | 'standard'
  | 'recupero'
  | 'verifica_scritta'
  | 'verifica_orale'
  | 'verifica_pratica';

export type LessonStatus =
  | 'programmata'
  | 'svolta'
  | 'parziale'
  | 'da_riprogrammare'
  | 'annullata';

export type AssessmentKind = 'scritta' | 'orale' | 'pratica';

export type AssessmentScope = 'conclusiva' | 'intermedia';

export type AssessmentStatus = 'pianificata' | 'svolta' | 'riprogrammata';

/**
 * Ruolo della prova nell'agenda.
 * - ordinaria: verifica "principale" (conta per le quote minime del periodo)
 * - recupero: verifica di recupero collegata a una prova svolta
 * - compensativa: interrogazione/prova compensativa (es. misure PDP), collegata a una prova svolta
 * - suppletiva: prova per gli assenti, collegata a una prova svolta
 * - correzione: consegna e correzione in classe di una prova svolta
 * Nessun dato sugli studenti viene memorizzato: solo l'impegno in agenda.
 */
export type AssessmentPurpose =
  | 'ordinaria'
  | 'recupero'
  | 'compensativa'
  | 'suppletiva'
  | 'correzione';

/** Tipi di attività in cui si suddivide una lezione. */
export type ActivityKind =
  | 'spiegazione'
  | 'esercitazione'
  | 'laboratorio'
  | 'ripasso'
  | 'verifica_scritta'
  | 'verifica_orale'
  | 'verifica_pratica'
  | 'verifica_recupero'
  | 'interrogazione_compensativa'
  | 'verifica_suppletiva'
  | 'correzione_consegna'
  | 'ora_riserva'
  | 'ora_libera'
  | 'altro';

export interface LessonActivity {
  id: string;
  kind: ActivityKind;
  minutes: number;
  description: string;
  /** Se presente, l'attività è generata da una prova in agenda (si aggiorna da sola). */
  linkedAssessmentId?: string;
}

export interface WeeklyScheduleSlot {
  dayOfWeek: 1 | 2 | 3 | 4 | 5 | 6; // 1 = Lunedì ... 6 = Sabato
  hours: number;
  startTime: string; // HH:mm
}

export interface AcademicCalendarConfig {
  schoolYearStart: string; // YYYY-MM-DD
  trimestreEnd: string; // YYYY-MM-DD
  pentamestreStart: string; // YYYY-MM-DD
  pentamestreEnd: string; // YYYY-MM-DD
  verificationLeadDays: number; // default 21 (almeno 3 settimane prima)
  /** Come chiamare i due periodi. I dati restano 'trimestre'/'pentamestre' internamente. */
  periodScheme?: PeriodScheme;
}

export type PeriodScheme = 'trimestre_pentamestre' | 'quadrimestri';

/** Sequenza tipo con cui il piano automatico divide le lezioni. */
export interface TeachingProfile {
  /** % di spiegazione nella prima lezione di un argomento (resto: pratica). */
  introExplanationPct: number;
  /** % di spiegazione nelle lezioni successive dello stesso argomento. */
  practiceExplanationPct: number;
  /** Attività pratica predefinita. */
  practiceKind: 'esercitazione' | 'laboratorio';
  /** Ultima lezione prima di una verifica dedicata al ripasso. */
  reviewBeforeTest: boolean;
  /** % di ripasso nella lezione prima della verifica. */
  reviewPct: number;
}

export interface SyncEntityBase {
  id: string;
  updatedAt: number;
  version: number;
  deleted?: boolean;
}

export type UnitTrack = 'primary' | 'secondary';

export type ParallelTrackDayMode = 'primary' | 'secondary' | 'alternato';

/** Periodo in cui tutte le ore vanno a un solo filone (es. recupero e retta a gennaio). */
export interface TrackPeriodOverride {
  from: string; // YYYY-MM-DD, incluso
  to: string; // YYYY-MM-DD, incluso
  track: 'primary' | 'secondary';
}

export interface ParallelTracksConfig {
  enabled: boolean;
  startDate: string; // YYYY-MM-DD
  primaryLabel: string;
  secondaryLabel: string;
  dayAssignments: Partial<
    Record<1 | 2 | 3 | 4 | 5 | 6, ParallelTrackDayMode>
  >;
  /** Periodi in cui il giorno della settimana non conta: tutte le ore vanno a un filone. */
  periodOverrides?: TrackPeriodOverride[];
}

export interface ClassRoom extends SyncEntityBase {
  name: string;
  subject: string;
  weeklyHours: number;
  weeklySchedule: WeeklyScheduleSlot[];
  minVerificheTrimestre: number;
  minVerifichePentamestre: number;
  calendar: AcademicCalendarConfig;
  syllabusFileName?: string;
  parallelTracks?: ParallelTracksConfig;
  teachingProfile?: TeachingProfile;
  /** Ogni quante settimane lasciare un'ora di riserva (0 o assente = mai). */
  reserveEveryNWeeks?: number;
  /** Giorni entro cui consegnare le verifiche scritte corrette (default 15). */
  correctionDeadlineDays?: number;
}

export interface SubtopicPlan {
  id: string;
  title: string;
  explanation: string;
  exercises: string;
  estimatedHours: number;
  completed?: boolean;
  /** Argomento eliminato dal docente (lezione saltata da non recuperare). */
  dropped?: boolean;
  /** Suddivisione della lezione scelta dal docente (da una programmazione salvata). */
  activities?: Array<Pick<LessonActivity, 'kind' | 'minutes' | 'description'>>;
}

export interface DidacticUnit extends SyncEntityBase {
  classId: string;
  order: number;
  title: string;
  term: TermType;
  plannedHours: number;
  completedHours: number;
  priority: UnitPriority;
  prerequisites: string[];
  explanationSummary: string;
  exercisesSummary: string;
  subtopics: SubtopicPlan[];
  /**
   * Seconda parte di un'unità che prosegue nel periodo successivo: il motore la pianifica
   * nel suo periodo, ma nell'interfaccia compare come la stessa unità (id della prima parte).
   */
  continuationOf?: string;
  status: UnitStatus;
  priorityScore?: number;
  manuallyCompleted?: boolean;
  track?: UnitTrack;
}

export interface LessonSlot extends SyncEntityBase {
  classId: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  durationHours: number;
  term: TermType;
  unitId: string | null;
  unitTitle: string;
  trackLabel?: string;
  lessonTopic: string;
  explanationPlan: string;
  exercisesPlan: string;
  lessonType: LessonType;
  status: LessonStatus;
  completionRatio: number; // 0 to 1
  teacherNotes?: string;
  /** Suddivisione della lezione in attività. Se assente, si ricava dai campi legacy. */
  activities?: LessonActivity[];
  /** Argomenti (subtopic) dell'unità trattati in questa lezione. */
  subtopicIds?: string[];
  /** Lezione saltata il cui argomento il docente ha deciso di non recuperare. */
  topicsDropped?: boolean;
  isPriorityRecovery?: boolean;
  priorityScore?: number;
  manuallyEdited?: boolean;
}

export interface Assessment extends SyncEntityBase {
  classId: string;
  term: TermType;
  title: string;
  kind: AssessmentKind;
  scope?: AssessmentScope;
  scheduledDate: string; // YYYY-MM-DD
  termEndDate: string; // YYYY-MM-DD
  daysBeforeTermEnd: number;
  unitIds: string[];
  status: AssessmentStatus;
  rescheduleReason?: string;
  /** Default 'ordinaria' (dati salvati prima di questa versione). */
  purpose?: AssessmentPurpose;
  /** Prova da cui nasce (recupero, compensativa, suppletiva, correzione). */
  parentAssessmentId?: string;
  /**
   * Durata in minuti. Se inferiore alla durata della lezione, la prova viene
   * inserita come attività dentro la lezione di quel giorno invece di occuparla tutta.
   * Se assente, occupa l'intera lezione.
   */
  durationMinutes?: number;
  /** Nota libera senza nomi (es. "4 studenti", "gruppo B"). */
  participantsNote?: string;
  /** Data in cui il docente ha finito di correggere (solo prove scritte/pratiche). */
  correctedAt?: string;
}

export type CommitmentKind =
  | 'consiglio_classe'
  | 'collegio'
  | 'dipartimento'
  | 'ricevimento'
  | 'colloqui'
  | 'scrutinio'
  | 'corso'
  | 'riunione'
  | 'altro';

/** Impegno in agenda fuori dalle lezioni (riunioni, ricevimento, scrutini...). */
export interface Commitment extends SyncEntityBase {
  title: string;
  kind: CommitmentKind;
  date: string; // YYYY-MM-DD (prima occorrenza)
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  classId?: string | null;
  location?: string;
  notes?: string;
  /** Se presente, si ripete ogni settimana fino a questa data inclusa. */
  repeatWeeklyUntil?: string;
}

export interface HolidayExclusion extends SyncEntityBase {
  classId: string | 'ALL';
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  reason: string;
}

export interface AppNotification {
  id: string;
  classId?: string;
  type: 'test_deadline' | 'reschedule' | 'priority_alert' | 'sync_update';
  title: string;
  message: string;
  createdAt: number;
  read: boolean;
  actionDate?: string;
}

export type SyncEntityType =
  | 'classes'
  | 'units'
  | 'lessons'
  | 'assessments'
  | 'holidays'
  | 'commitments';

export interface SyncOutboxItem {
  id: string;
  entityType: SyncEntityType;
  entityId: string;
  operation: 'upsert' | 'delete';
  payload: SyncEntityBase;
  createdAt: number;
  attempts: number;
}

export interface RecoveryPriorityItem {
  unitId: string;
  unitTitle: string;
  priority: UnitPriority;
  priorityScore: number;
  remainingHours: number;
  recommendedAction: 'recupero_immediato' | 'mantenere' | 'condensare';
  reason: string;
}

export interface RescheduleSummary {
  classId: string;
  recalculatedAt: number;
  anchorDate: string;
  availableFutureHours: number;
  requiredUnitHours: number;
  hoursDeficit: number;
  recoveryLessonsCreated: number;
  condensedUnits: string[];
  shiftedAssessments: Array<{
    title: string;
    oldDate: string;
    newDate: string;
    withinThreeWeeksWarning: boolean;
  }>;
  priorityQueue: RecoveryPriorityItem[];
  alerts: Array<{
    type: 'test_deadline' | 'reschedule' | 'priority_alert';
    title: string;
    message: string;
    actionDate?: string;
  }>;
}

export interface WorkspaceSnapshot {
  classes: ClassRoom[];
  units: DidacticUnit[];
  lessons: LessonSlot[];
  assessments: Assessment[];
  holidays: HolidayExclusion[];
  commitments: Commitment[];
  notifications: AppNotification[];
}
