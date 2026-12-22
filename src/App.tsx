import { useEffect, useState } from "react";
import {
  Bell,
  BarChart3,
  BookOpen,
  CalendarDays,
  CalendarRange,
  CheckCheck,
  ClipboardCheck,
  Database,
  GraduationCap,
  Menu,
  X,
} from "lucide-react";
import { AgendaView } from "./components/AgendaView";
import { ArchitectureSyncView } from "./components/ArchitectureSyncView";
import { SummaryView } from "./components/SummaryView";
import { AssessmentsView } from "./components/AssessmentsView";
import { CalendarPlanView } from "./components/CalendarPlanView";
import { ClassesAndPdfView } from "./components/ClassesAndPdfView";
import { DailyLogView } from "./components/DailyLogView";
import { OfflineIndicator } from "./components/OfflineIndicator";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { useTeacherWorkspace } from "./hooks/useTeacherWorkspace";
import { BUILD_LABEL, STANDALONE, WEB_SITE } from "./config";

type NavTab =
  | "daily"
  | "agenda"
  | "calendar"
  | "classes"
  | "assessments"
  | "summary"
  | "architecture";

export default function App() {
  const workspace = useTeacherWorkspace();
  const [activeTab, setActiveTab] = useState<NavTab>("daily");
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [trialNoticeClosed, setTrialNoticeClosed] = useState(false);

  useEffect(() => {
    if (!selectedClassId && workspace.classes.length > 0) {
      setSelectedClassId(workspace.classes[0].id);
    }
  }, [selectedClassId, workspace.classes]);

  const navItems: Array<{ id: NavTab; label: string; icon: typeof BookOpen }> =
    [
      { id: "daily", label: "Oggi & Diario", icon: BookOpen },
      { id: "agenda", label: "Agenda settimanale", icon: CalendarRange },
      { id: "calendar", label: "Calendario & Piano", icon: CalendarDays },
      { id: "classes", label: "Classi & PDF", icon: GraduationCap },
      { id: "assessments", label: "Verifiche", icon: ClipboardCheck },
      { id: "summary", label: "Riepilogo", icon: BarChart3 },
      { id: "architecture", label: "Architettura & Sync", icon: Database },
    ];

  const handleOpenClassCalendar = (classId: string) => {
    setSelectedClassId(classId);
    setActiveTab("calendar");
  };

  if (workspace.loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-6">
          <div className="h-5 w-40 rounded bg-slate-200 animate-pulse" />
          <div className="h-3 w-full rounded bg-slate-100 animate-pulse" />
          <div className="h-3 w-4/5 rounded bg-slate-100 animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white">
        <div className="flex h-16 items-center px-6 border-b border-slate-200">
          <span className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Cattedra
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? "bg-blue-50 text-blue-800"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? "text-blue-700" : "text-slate-400"
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          {/* Quick Class Shortcuts */}
          <div className="pt-6 px-3">
            <div className="text-xs font-semibold text-slate-400">
              Le tue classi
            </div>
            <div className="mt-2 space-y-1">
              {workspace.classes.map((cls) => (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => handleOpenClassCalendar(cls.id)}
                  className={`w-full text-left rounded-lg px-2.5 py-2 text-xs transition-colors ${
                    activeTab === "calendar" && selectedClassId === cls.id
                      ? "bg-slate-100 font-semibold text-slate-900"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  <div className="truncate">{cls.name}</div>
                  <div className="truncate text-slate-400">
                    {cls.subject} · {cls.weeklyHours}h/sett
                  </div>
                </button>
              ))}
            </div>
          </div>
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-2 text-xs text-slate-500">
          <div className="flex items-center justify-between">
            <span>Workspace</span>
            <span className="font-mono-tabular text-slate-800 truncate max-w-[130px]">
              {workspace.syncState.syncCode}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Coda offline</span>
            <span className="font-mono-tabular text-slate-800">
              {workspace.syncState.pendingChanges} in attesa
            </span>
          </div>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-72 flex-col bg-white border-r border-slate-200">
            <div className="flex h-16 items-center justify-between px-5 border-b border-slate-200">
              <span className="font-display text-xl font-bold text-slate-900">
                Cattedra
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
                aria-label="Chiudi menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active
                        ? "bg-blue-50 text-blue-800"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract: 3 clean zones */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-8 border-b border-slate-200 bg-white/95 backdrop-blur-sm px-4 sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              aria-label="Apri menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="lg:hidden font-display text-lg font-bold text-slate-900 whitespace-nowrap">
              Cattedra
            </span>
            <span className="hidden lg:inline text-sm font-medium text-slate-500 whitespace-nowrap truncate">
              {navItems.find((n) => n.id === activeTab)?.label}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton />

            {/* Real Notifications Bell Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                aria-label="Notifiche e scadenze"
              >
                <Bell className="w-4 h-4 text-slate-600" />
                <span className="hidden sm:inline">Avvisi</span>
                {workspace.unreadNotificationsCount > 0 && (
                  <span className="font-mono-tabular font-semibold text-red-700">
                    ({workspace.unreadNotificationsCount})
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 bg-white shadow-lg z-40">
                  <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                    <span className="text-xs font-semibold text-slate-900">
                      Notifiche automatiche
                    </span>
                    {workspace.unreadNotificationsCount > 0 && (
                      <button
                        type="button"
                        onClick={workspace.markAllNotificationsRead}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        Segna tutte lette
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {workspace.notifications.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500 text-center">
                        Nessun avviso recente.
                      </div>
                    ) : (
                      workspace.notifications.slice(0, 12).map((n) => (
                        <div
                          key={n.id}
                          onClick={() => workspace.markNotificationRead(n.id)}
                          className={`p-3.5 cursor-pointer transition-colors ${
                            n.read ? "bg-white" : "bg-blue-50/40"
                          } hover:bg-slate-50`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {n.title}
                            </span>
                            {!n.read && (
                              <span className="text-[11px] font-medium text-blue-700 shrink-0">
                                Nuovo
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                            {n.message}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
          {STANDALONE && !trialNoticeClosed && (
            <div className="mb-6 flex items-start justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-950">
              {WEB_SITE ? (
                <p>
                  <span className="font-semibold">Cattedra, versione web.</span>{" "}
                  I dati restano solo in questo browser, su questo dispositivo:
                  per tenerne una copia o passarli su un altro computer usa
                  &quot;Salva su file&quot; in Classi &amp; PDF. Senza server
                  non sono disponibili sincronizzazione, import del PDF con
                  l&apos;AI e notifiche.
                </p>
              ) : (
                <p>
                  <span className="font-semibold">
                    Versione di prova online
                    {BUILD_LABEL ? ` (aggiornata il ${BUILD_LABEL})` : ""}.
                  </span>{" "}
                  Parte con dati di esempio, che puoi modificare liberamente.
                  Quello che inserisci resta solo in questo browser
                  {(window as unknown as { __cattedraMemoryDb?: boolean })
                    .__cattedraMemoryDb
                    ? " e si perde chiudendo la pagina (il browser non permette di salvarlo)"
                    : ""}
                  . Non sono disponibili: sincronizzazione tra dispositivi,
                  import del PDF con l&apos;AI e notifiche.
                </p>
              )}
              <button
                type="button"
                aria-label="Chiudi avviso"
                onClick={() => setTrialNoticeClosed(true)}
                className="shrink-0 rounded p-1 text-blue-700 hover:bg-blue-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {activeTab === "daily" && (
            <DailyLogView
              classes={workspace.classes}
              units={workspace.units}
              lessons={workspace.lessons}
              assessments={workspace.assessments}
              commitments={workspace.commitments}
              onLogLesson={workspace.logLessonOutcome}
              onSetTopicDropped={workspace.setLessonTopicDropped}
              onSetCorrected={workspace.setAssessmentCorrected}
              onSelectClassAndCalendar={handleOpenClassCalendar}
              onOpenAgenda={() => setActiveTab("agenda")}
            />
          )}

          {activeTab === "agenda" && (
            <AgendaView
              classes={workspace.classes}
              lessons={workspace.lessons}
              assessments={workspace.assessments}
              commitments={workspace.commitments}
              holidays={workspace.holidays}
              onSaveCommitment={workspace.saveCommitment}
              onDeleteCommitment={workspace.deleteCommitment}
              onSetCorrected={workspace.setAssessmentCorrected}
              onOpenClassCalendar={handleOpenClassCalendar}
            />
          )}

          {activeTab === "summary" && (
            <SummaryView
              classes={workspace.classes}
              lessons={workspace.lessons}
              assessments={workspace.assessments}
              onOpenClassCalendar={handleOpenClassCalendar}
            />
          )}

          {activeTab === "calendar" && (
            <CalendarPlanView
              classes={workspace.classes}
              selectedClassId={selectedClassId}
              onSelectClassId={setSelectedClassId}
              units={workspace.units}
              lessons={workspace.lessons}
              assessments={workspace.assessments}
              lastSummary={workspace.lastRescheduleByClass[selectedClassId]}
              onReplanClass={(cls) =>
                workspace.executeReplanForClass(
                  cls,
                  undefined,
                  undefined,
                  undefined,
                  undefined,
                  "Ricalcolo piano didattico",
                  undefined,
                  { skipDelayShift: true },
                )
              }
              onResetPlanFromStart={workspace.resetAndReplanFromStart}
              onCompleteUnit={workspace.completeUnitAndReplan}
              onUpdateLessonPlan={workspace.updateLessonPlan}
              onLogLesson={workspace.logLessonOutcome}
              onSetTopicDropped={workspace.setLessonTopicDropped}
              onQuickAddOuting={workspace.addHolidayAndReplan}
            />
          )}

          {activeTab === "classes" && (
            <ClassesAndPdfView
              classes={workspace.classes}
              units={workspace.units}
              assessments={workspace.assessments}
              holidays={workspace.holidays}
              onCreateClass={workspace.createClassRoom}
              onUpdateClass={workspace.updateClassRoom}
              onDeleteClass={workspace.deleteClassRoom}
              onResetPlanFromStart={workspace.resetAndReplanFromStart}
              onImportPdf={workspace.importUnitsFromPdf}
              onExportPlan={workspace.exportPlanTemplate}
              onImportPlan={workspace.importPlanTemplate}
              onSaveBatchAssessments={workspace.saveBatchAssessments}
              onAddManualUnit={workspace.addManualUnit}
              onUpdateUnit={workspace.updateUnit}
              onDeleteUnit={workspace.deleteUnit}
              onAddHoliday={workspace.addHolidayAndReplan}
              onRemoveHoliday={workspace.removeHolidayAndReplan}
            />
          )}

          {activeTab === "assessments" && (
            <AssessmentsView
              classes={workspace.classes}
              assessments={workspace.assessments}
              units={workspace.units}
              holidays={workspace.holidays}
              pushPermission={workspace.pushPermission}
              onRequestPush={workspace.requestPushNotifications}
              onSaveAssessment={workspace.saveAssessment}
              onAddFollowUps={workspace.addFollowUpAssessments}
              onSetCorrected={workspace.setAssessmentCorrected}
              onSaveBatchAssessments={workspace.saveBatchAssessments}
              onDeleteAssessment={workspace.deleteAssessment}
              onRedistributeAssessments={workspace.redistributeAssessments}
            />
          )}

          {activeTab === "architecture" && (
            <ArchitectureSyncView
              syncState={workspace.syncState}
              diagnostics={workspace.diagnostics}
              onUpdateSyncCode={workspace.updateSyncCode}
              onForceSync={workspace.forceSyncNow}
              onResetDemo={workspace.resetDemoWorkspace}
            />
          )}
        </main>
      </div>

      <OfflineIndicator />
    </div>
  );
}
