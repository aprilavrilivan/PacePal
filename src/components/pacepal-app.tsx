"use client";

import type { User } from "@supabase/supabase-js";
import {
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { CalendarMonthView } from "@/components/calendar-month-view";
import { FocusAssistant } from "@/components/focus-assistant";
import { FocusJournal } from "@/components/focus-journal";
import { assignmentColors } from "@/features/pacepal/assignment-colors";
import {
  loadCloudState,
  saveCloudState,
} from "@/features/pacepal/cloud-storage";
import {
  emptyAppState,
  type Assignment,
  type AssignmentInput,
  type AppState,
  type ChatMessage,
  type FocusJournal as FocusJournalData,
  type FocusSuggestion,
  type Subtask,
} from "@/features/pacepal/model";
import {
  mergeValidatedPlan,
  PlanningClientError,
  requestPlan,
  requestFocusSupport,
  requestRefinement,
} from "@/features/pacepal/planning/client";
import { buildSchedule } from "@/features/pacepal/scheduler";
import { chainTasksByOrder } from "@/features/pacepal/task-graph";
import {
  clearAppState,
  clearAppStateOwner,
  loadAppState,
  loadAppStateOwner,
  saveAppState,
  saveAppStateOwner,
} from "@/features/pacepal/storage";
import { createClient as createSupabaseClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";

type Screen = "dashboard" | "create" | "plan" | "account";
type DashboardView = "overview" | "tasks" | "schedule";
type TaskAdjustmentMode = "ai" | "manual" | null;
type SyncStatus = "local" | "loading" | "saving" | "synced" | "error";
type FormErrors = Partial<Record<keyof AssignmentInput, string>>;
type TaskSelection = { assignmentId: string; subtaskId: string };
type FocusTimerState = TaskSelection & {
  elapsedSeconds: number;
  startedAt: string | null;
};
type TodayPlanDraftItem = TaskSelection & {
  blockId: string;
};
type FloatingPosition = { bottom: number; right: number };
type TodayPlanDragState = {
  height: number;
  moved: boolean;
  originBottom: number;
  originRight: number;
  pointerId: number;
  startX: number;
  startY: number;
  width: number;
};

const emptyForm: AssignmentInput = {
  title: "",
  requirements: "",
  deliverable: "",
  deadline: "",
};

const fieldClassName =
  "mt-2 w-full rounded-2xl border border-white/90 bg-white/80 px-4 py-3 text-base text-slate-950 shadow-[0_8px_24px_rgba(67,56,126,0.08),inset_0_1px_0_white] outline-none backdrop-blur-xl transition focus:border-violet-400 focus:bg-white focus:ring-4 focus:ring-violet-500/15";
const primaryButtonClassName =
  "inline-flex min-h-11 items-center justify-center rounded-xl border border-white/20 bg-gradient-to-br from-violet-600 via-[#5b55df] to-indigo-600 px-5 py-2.5 font-semibold text-white shadow-[0_12px_28px_rgba(91,85,223,0.32),inset_0_1px_0_rgba(255,255,255,0.28)] transition hover:-translate-y-0.5 hover:shadow-[0_18px_34px_rgba(91,85,223,0.4)] focus:outline-none focus:ring-4 focus:ring-violet-500/20 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClassName =
  "inline-flex min-h-10 items-center justify-center rounded-xl border border-white/90 bg-white/75 px-4 py-2 font-semibold text-slate-700 shadow-[0_9px_24px_rgba(67,56,126,0.1),inset_0_1px_0_white] backdrop-blur-xl transition hover:-translate-y-0.5 hover:border-violet-300 hover:bg-white hover:text-violet-800 hover:shadow-[0_14px_30px_rgba(91,85,223,0.16)] focus:outline-none focus:ring-4 focus:ring-violet-500/15";
const textButtonClassName =
  "rounded-xl px-3 py-2 text-sm font-semibold text-slate-500 transition hover:bg-white/80 hover:text-violet-800 hover:shadow-[0_8px_20px_rgba(67,56,126,0.09)] focus:outline-none focus:ring-4 focus:ring-violet-500/10";
const surfaceClassName = "luxury-surface rounded-[1.75rem]";

const statusLabels: Record<Subtask["status"], string> = {
  blocked: "卡住",
  completed: "已完成",
  in_progress: "进行中",
  paused: "已暂停",
  postponed: "已延期",
  todo: "待开始",
};

function createId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), maximum);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric",
    weekday: "short",
  }).format(new Date(value));
}

function formatCompactDate(value: string) {
  const date = new Date(value);
  return `${date.getMonth() + 1}.${date.getDate()}`;
}

function deadlineRemainingPercent(assignment: Assignment) {
  const created = new Date(assignment.createdAt).getTime();
  const deadline = new Date(assignment.deadline).getTime();
  const total = deadline - created;
  if (!Number.isFinite(total) || total <= 0) {
    return Date.now() < deadline ? 100 : 0;
  }
  return clamp(Math.round(((deadline - Date.now()) / total) * 100), 0, 100);
}

function currentDateKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function settleActiveTime(task: Subtask, now = new Date()): Subtask {
  if (!task.activeSince) return task;
  const elapsed = Math.max(
    0,
    Math.round((now.getTime() - new Date(task.activeSince).getTime()) / 60_000),
  );
  return {
    ...task,
    actualMinutes: task.actualMinutes + elapsed,
    activeSince: null,
  };
}

function elapsedFocusSeconds(timer: FocusTimerState, now = Date.now()) {
  if (!timer.startedAt) return timer.elapsedSeconds;
  return (
    timer.elapsedSeconds +
    Math.max(0, Math.floor((now - new Date(timer.startedAt).getTime()) / 1_000))
  );
}

function recordedFocusSeconds(task: Subtask | undefined) {
  return (
    task?.focusJournal?.sessions.reduce(
      (total, session) => total + session.durationSeconds,
      0,
    ) ?? 0
  );
}

function emptyFocusJournal(): FocusJournalData {
  return {
    actionSteps: [],
    captures: [],
    intention: "",
    notes: "",
    sessions: [],
    updatedAt: new Date(0).toISOString(),
  };
}

function recordFocusSession(task: Subtask, endedAt: Date): Subtask {
  if (!task.activeSince) return task;
  const durationSeconds = Math.max(
    0,
    Math.floor(
      (endedAt.getTime() - new Date(task.activeSince).getTime()) / 1_000,
    ),
  );
  if (durationSeconds === 0) return task;

  const journal = task.focusJournal ?? emptyFocusJournal();
  return {
    ...task,
    focusJournal: {
      ...journal,
      sessions: [
        ...journal.sessions,
        {
          durationSeconds,
          endedAt: endedAt.toISOString(),
          id: createId("focus-session"),
          startedAt: task.activeSince,
        },
      ].slice(-500),
      updatedAt: endedAt.toISOString(),
    },
  };
}

function rebuildAssignmentSchedule(
  assignment: Assignment,
  scheduleNotice: string,
  now = new Date(),
): Assignment {
  const result = buildSchedule(
    assignment.subtasks,
    assignment.deadline,
    now,
    assignment.schedule,
  );

  return {
    ...assignment,
    schedule: result.blocks,
    scheduleVersion: 3,
    scheduleNotice,
  };
}

function normalizeSchedules(state: AppState, now = new Date()): AppState {
  return {
    ...state,
    assignments: state.assignments.map((assignment) =>
      assignment.scheduleVersion === 3
        ? assignment
        : rebuildAssignmentSchedule(assignment, "", now),
    ),
  };
}

function validateAssignment(form: AssignmentInput) {
  const errors: FormErrors = {};

  if (!form.title.trim()) errors.title = "请输入项目名称";

  if (!form.deadline) {
    errors.deadline = "请选择截止时间";
  } else if (new Date(form.deadline).getTime() <= Date.now()) {
    errors.deadline = "截止时间需要晚于现在";
  }

  return errors;
}

function initialPlanningRequirements(
  messages: ChatMessage[],
  latestUserMessage: string,
) {
  const conversation = [
    ...messages
      .filter((message) => !message.errorCode)
      .slice(-8)
      .map((message) => ({
        role: message.role === "user" ? "用户" : "PacePal",
        content: message.content.slice(0, 1200),
      })),
    { role: "用户", content: latestUserMessage.slice(0, 3000) },
  ];

  return [
    "以下是用户为这个项目提供的规划信息：",
    ...conversation.map(({ role, content }) => `${role}：${content}`),
  ].join("\n");
}

function planningFingerprint(assignment: Assignment) {
  return JSON.stringify({
    title: assignment.title,
    requirements: assignment.requirements,
    deliverable: assignment.deliverable,
    deadline: assignment.deadline,
    subtasks: assignment.subtasks,
  });
}

export function PacePalApp() {
  const cloudEnabled = isSupabaseConfigured();
  const [hydrated, setHydrated] = useState(false);
  const [appState, setAppState] = useState<AppState>(emptyAppState);
  const [screen, setScreen] = useState<Screen>("dashboard");
  const [accountReturnScreen, setAccountReturnScreen] =
    useState<Screen>("dashboard");
  const [dashboardView, setDashboardView] = useState<DashboardView>("tasks");
  const [formMode, setFormMode] = useState<"create" | "edit">("create");
  const [form, setForm] = useState<AssignmentInput>(emptyForm);
  const [errors, setErrors] = useState<FormErrors>({});
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [planError, setPlanError] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [cloudReady, setCloudReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("local");
  const [authEmail, setAuthEmail] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [chatDraft, setChatDraft] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [focusChatBusy, setFocusChatBusy] = useState(false);
  const appStateRef = useRef(appState);
  const chatRequestInFlightRef = useRef(false);
  const focusChatRequestInFlightRef = useRef(false);
  const [taskAdjustmentMode, setTaskAdjustmentMode] =
    useState<TaskAdjustmentMode>("ai");
  const draggedTaskIdRef = useRef<string | null>(null);
  const [focusedTask, setFocusedTask] = useState<TaskSelection | null>(null);
  const lastFocusedTaskByAssignmentRef = useRef(new Map<string, string>());
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [focusTimer, setFocusTimer] = useState<FocusTimerState | null>(null);
  const [todayPlanOpen, setTodayPlanOpen] = useState(false);
  const [todayPlanEditing, setTodayPlanEditing] = useState(false);
  const [todayPlanPosition, setTodayPlanPosition] = useState<FloatingPosition>({
    bottom: 24,
    right: 24,
  });
  const [todayPlanDraft, setTodayPlanDraft] = useState<TodayPlanDraftItem[]>(
    [],
  );
  const todayPlanRef = useRef<HTMLElement | null>(null);
  const todayPlanDragRef = useRef<TodayPlanDragState | null>(null);
  const suppressTodayPlanClickRef = useRef(false);
  const userId = user?.id ?? null;

  useEffect(() => {
    appStateRef.current = appState;
  }, [appState]);

  useEffect(() => {
    if (focusedTask) {
      lastFocusedTaskByAssignmentRef.current.set(
        focusedTask.assignmentId,
        focusedTask.subtaskId,
      );
    }
  }, [focusedTask]);

  const hasRunningTask = appState.assignments.some((item) =>
    item.subtasks.some(
      (subtask) =>
        subtask.status === "in_progress" && Boolean(subtask.activeSince),
    ),
  );

  useEffect(() => {
    if (!hasRunningTask) return;
    const timer = window.setInterval(() => setClockTick(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [hasRunningTask]);

  useEffect(() => {
    if (!todayPlanOpen) return;

    function collapseOnOutsidePointer(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        todayPlanRef.current?.contains(event.target)
      ) {
        return;
      }
      setTodayPlanOpen(false);
      setTodayPlanEditing(false);
    }

    document.addEventListener("pointerdown", collapseOnOutsidePointer);
    return () =>
      document.removeEventListener("pointerdown", collapseOnOutsidePointer);
  }, [todayPlanOpen]);

  useEffect(() => {
    function keepTodayPlanInViewport() {
      const bounds = todayPlanRef.current?.getBoundingClientRect();
      if (!bounds) return;
      setTodayPlanPosition((current) => {
        const next = {
          bottom: clamp(
            current.bottom,
            16,
            Math.max(16, window.innerHeight - bounds.height - 16),
          ),
          right: clamp(
            current.right,
            16,
            Math.max(16, window.innerWidth - bounds.width - 16),
          ),
        };
        return next.bottom === current.bottom && next.right === current.right
          ? current
          : next;
      });
    }

    const animationFrame = window.requestAnimationFrame(
      keepTodayPlanInViewport,
    );
    window.addEventListener("resize", keepTodayPlanInViewport);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener("resize", keepTodayPlanInViewport);
    };
  }, [todayPlanOpen]);

  useEffect(() => {
    let cancelled = false;

    async function initialize() {
      let storedState = normalizeSchedules(loadAppState());
      const storedOwner = loadAppStateOwner();

      if (!cloudEnabled) {
        if (!cancelled) {
          setAppState(storedState);
          if (
            storedState.assignments.find(
              (item) => item.id === storedState.selectedAssignmentId,
            )?.status === "planning"
          )
            setScreen("plan");
          setHydrated(true);
        }
        return;
      }

      try {
        const client = createSupabaseClient();
        const { data, error } = await client.auth.getSession();
        if (error) throw error;
        const currentUser = data.session?.user ?? null;

        if (!currentUser) {
          if (storedOwner) {
            clearAppState();
            clearAppStateOwner();
            storedState = emptyAppState;
          }

          if (!cancelled) {
            setAppState(storedState);
            if (
              storedState.assignments.find(
                (item) => item.id === storedState.selectedAssignmentId,
              )?.status === "planning"
            ) {
              setScreen("plan");
            }
            setSyncStatus("local");
          }
        } else {
          const loadedCloudState = await loadCloudState(client, currentUser.id);
          const cloudState = loadedCloudState
            ? normalizeSchedules(loadedCloudState)
            : null;
          const canMigrateLocalState =
            !storedOwner || storedOwner === currentUser.id;
          const nextState =
            cloudState ?? (canMigrateLocalState ? storedState : emptyAppState);

          if (!cloudState) {
            await saveCloudState(client, currentUser.id, nextState);
          }

          saveAppState(nextState);
          saveAppStateOwner(currentUser.id);

          if (!cancelled) {
            setUser(currentUser);
            setAppState(nextState);
            setCloudReady(true);
            setSyncStatus("synced");
            if (
              nextState.assignments.find(
                (item) => item.id === nextState.selectedAssignmentId,
              )?.status === "planning"
            )
              setScreen("plan");
          }
        }
      } catch {
        if (!cancelled) {
          setAppState(storedOwner ? emptyAppState : storedState);
          setSyncStatus("error");
          setAuthError("暂时无法连接云端");
        }
      } finally {
        if (!cancelled) {
          if (new URLSearchParams(window.location.search).has("auth")) {
            setScreen("account");
            window.history.replaceState({}, "", window.location.pathname);
          }
          setHydrated(true);
        }
      }
    }

    void initialize();
    return () => {
      cancelled = true;
    };
  }, [cloudEnabled]);

  useEffect(() => {
    if (!hydrated) return;

    saveAppState(appState);
    if (!userId || !cloudReady) return;

    saveAppStateOwner(userId);

    const saveTimer = window.setTimeout(() => {
      setSyncStatus("saving");
      void saveCloudState(createSupabaseClient(), userId, appState)
        .then(() => setSyncStatus("synced"))
        .catch(() => setSyncStatus("error"));
    }, 500);

    return () => window.clearTimeout(saveTimer);
  }, [appState, cloudReady, hydrated, userId]);

  const assignments = appState.assignments;
  const assignmentColorsById = useMemo(
    () =>
      new Map(
        assignments.map((item, index) => [item.id, assignmentColors(index)]),
      ),
    [assignments],
  );
  const assignment =
    assignments.find((item) => item.id === appState.selectedAssignmentId) ??
    assignments[0] ??
    null;
  const planningChatMessages =
    assignment?.chatMessages.filter((message) => message.context !== "focus") ??
    [];
  const todayKey = currentDateKey();
  const globalSchedule = useMemo(
    () =>
      assignments
        .flatMap((item) =>
          item.schedule.map((block) => ({ assignment: item, block })),
        )
        .sort(
          (left, right) =>
            left.block.date.localeCompare(right.block.date) ||
            left.block.order - right.block.order,
        ),
    [assignments],
  );
  const todayBlocks = useMemo(
    () => globalSchedule.filter(({ block }) => block.date === todayKey),
    [globalSchedule, todayKey],
  );

  function updateAssignment(
    updater: (current: Assignment) => Assignment,
    assignmentId = assignment?.id,
  ) {
    setAppState((current) => {
      if (!assignmentId) return current;
      const next = {
        ...current,
        assignments: current.assignments.map((item) =>
          item.id === assignmentId ? updater(item) : item,
        ),
      };
      appStateRef.current = next;
      return next;
    });
  }

  function selectAssignment(id: string, view: DashboardView = "overview") {
    setAppState((current) => ({ ...current, selectedAssignmentId: id }));
    setDashboardView(view);
    setScreen("dashboard");
  }

  function focusScheduledSubtask(assignmentId: string, subtaskId: string) {
    const targetAssignment = appStateRef.current.assignments.find(
      (item) => item.id === assignmentId,
    );
    const targetTask = targetAssignment?.subtasks.find(
      (task) => task.id === subtaskId,
    );
    if (!targetAssignment || !targetTask) return;

    setAppState((current) => ({
      ...current,
      selectedAssignmentId: assignmentId,
    }));
    setFocusedTask({ assignmentId, subtaskId });
    setDashboardView("overview");
    setScreen("dashboard");
  }

  function switchFocusedAssignment(assignmentId: string) {
    const targetAssignment = appStateRef.current.assignments.find(
      (item) => item.id === assignmentId,
    );
    const lastFocusedTaskId =
      lastFocusedTaskByAssignmentRef.current.get(assignmentId);
    const targetTask =
      targetAssignment?.subtasks.find(
        (task) => task.id === lastFocusedTaskId,
      ) ??
      targetAssignment?.subtasks.find(
        (task) => task.status !== "completed" && task.status !== "blocked",
      ) ??
      targetAssignment?.subtasks[0];
    if (!targetAssignment || !targetTask) return;

    if (
      focusedAssignment &&
      focusedSubtask?.status === "in_progress" &&
      focusedSubtask.activeSince
    ) {
      pauseFocusTask(focusedSubtask.id, focusedAssignment.id);
    }
    setFocusTimer(null);
    focusScheduledSubtask(targetAssignment.id, targetTask.id);
  }

  function openAccount() {
    setAccountReturnScreen(screen);
    setAuthError("");
    setAuthMessage("");
    setScreen("account");
  }

  async function sendLoginLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cloudEnabled || !authEmail.trim()) return;

    setAuthBusy(true);
    setAuthError("");
    setAuthMessage("");

    const { error } = await createSupabaseClient().auth.signInWithOtp({
      email: authEmail.trim(),
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        shouldCreateUser: true,
      },
    });

    if (error) {
      setAuthError("登录邮件发送失败，请稍后重试");
    } else {
      setAuthMessage("登录邮件已发送");
    }
    setAuthBusy(false);
  }

  async function signOut() {
    setAuthBusy(true);
    setAuthError("");

    const { error } = await createSupabaseClient().auth.signOut();
    if (error) {
      setAuthError("退出失败，请稍后重试");
      setAuthBusy(false);
      return;
    }

    clearAppState();
    clearAppStateOwner();
    setAppState(emptyAppState);
    setUser(null);
    setCloudReady(false);
    setSyncStatus("local");
    setScreen("dashboard");
    setAuthBusy(false);
  }

  function openCreate() {
    setFormMode("create");
    setForm(emptyForm);
    setErrors({});
    setScreen("create");
  }

  function closeAssignmentForm() {
    setErrors({});
    setDashboardView("tasks");
    setScreen("dashboard");
  }

  function openEditAssignment() {
    if (!assignment) return;
    setFormMode("edit");
    setForm({
      title: assignment.title,
      requirements: assignment.requirements,
      deliverable: assignment.deliverable,
      deadline: assignment.deadline,
    });
    setErrors({});
    setScreen("create");
  }

  function handleAssignmentSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validateAssignment(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;
    setPlanError("");

    if (formMode === "edit" && assignment) {
      updateAssignment((current) =>
        rebuildAssignmentSchedule(
          {
            ...current,
            title: form.title.trim(),
            deadline: form.deadline,
          },
          "项目信息已更新，安排已重算",
        ),
      );
      setDashboardView("tasks");
      setScreen("dashboard");
      return;
    }

    const nextAssignment: Assignment = {
      ...form,
      title: form.title.trim(),
      id: createId("assignment"),
      createdAt: new Date().toISOString(),
      status: "scheduled",
      subtasks: [],
      schedule: [],
      scheduleVersion: 3,
      checkIn: { availableMinutes: 30 },
      scheduleNotice: "",
      chatMessages: [],
    };

    setAppState((current) => ({
      ...current,
      assignments: [...current.assignments, nextAssignment],
      selectedAssignmentId: nextAssignment.id,
      version: 2,
    }));
    setEditingTaskId(null);
    setTaskAdjustmentMode("ai");
    setDashboardView("tasks");
    setScreen("dashboard");
  }

  function updateSubtask(id: string, patch: Partial<Subtask>) {
    updateAssignment((current) => ({
      ...current,
      subtasks: current.subtasks.map((subtask) =>
        subtask.id === id ? { ...subtask, ...patch } : subtask,
      ),
    }));
  }

  function moveSubtask(id: string, direction: -1 | 1) {
    updateAssignment((current) => {
      const index = current.subtasks.findIndex((subtask) => subtask.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.subtasks.length) {
        return current;
      }

      const reordered = [...current.subtasks];
      [reordered[index], reordered[target]] = [
        reordered[target],
        reordered[index],
      ];
      return { ...current, subtasks: chainTasksByOrder(reordered) };
    });
  }

  function deleteSubtask(id: string) {
    updateAssignment((current) => ({
      ...current,
      subtasks: chainTasksByOrder(
        current.subtasks.filter((subtask) => subtask.id !== id),
      ),
    }));
    setEditingTaskId((current) => (current === id ? null : current));
  }

  function addSubtask() {
    const id = createId("task");
    updateAssignment((current) => ({
      ...current,
      subtasks: chainTasksByOrder([
        ...current.subtasks,
        {
          actualMinutes: 0,
          activeSince: null,
          id,
          title: "新任务",
          description: "新任务",
          completionCriteria: "新任务已完成",
          dependencies: [],
          status: "todo",
          postponedUntil: null,
        },
      ]),
    }));
    setEditingTaskId(id);
  }

  function applyManualSubtasks(
    current: Assignment,
    subtasks: Subtask[],
    normalizeOrder = true,
  ): Assignment {
    const adjusted = {
      ...current,
      subtasks: normalizeOrder ? chainTasksByOrder(subtasks) : subtasks,
    };
    return current.status === "scheduled"
      ? rebuildAssignmentSchedule(adjusted, "")
      : adjusted;
  }

  function updateManualSubtask(id: string, patch: Partial<Subtask>) {
    updateAssignment((current) =>
      applyManualSubtasks(
        current,
        current.subtasks.map((subtask) =>
          subtask.id === id ? { ...subtask, ...patch } : subtask,
        ),
        false,
      ),
    );
  }

  function addManualSubtask() {
    const id = createId("task");
    updateAssignment((current) =>
      applyManualSubtasks(current, [
        ...current.subtasks,
        {
          actualMinutes: 0,
          activeSince: null,
          completionCriteria: "新子任务已完成",
          dependencies: [],
          description: "新子任务",
          id,
          postponedUntil: null,
          status: "todo",
          title: "新子任务",
        },
      ]),
    );
  }

  function deleteManualSubtask(id: string) {
    if (!assignment || assignment.subtasks.length <= 1) return;
    if (!window.confirm("删除这个子任务？")) return;
    updateAssignment((current) =>
      applyManualSubtasks(
        current,
        current.subtasks.filter((subtask) => subtask.id !== id),
      ),
    );
  }

  function reorderManualSubtasks(sourceId: string, targetId: string) {
    if (sourceId === targetId) return;
    updateAssignment((current) => {
      const sourceIndex = current.subtasks.findIndex(
        (subtask) => subtask.id === sourceId,
      );
      const targetIndex = current.subtasks.findIndex(
        (subtask) => subtask.id === targetId,
      );
      if (sourceIndex < 0 || targetIndex < 0) return current;

      const reordered = [...current.subtasks];
      const [moved] = reordered.splice(sourceIndex, 1);
      reordered.splice(targetIndex, 0, moved);
      return applyManualSubtasks(current, reordered);
    });
  }

  function approvePlan() {
    if (!assignment || assignment.subtasks.length === 0) {
      setPlanError("至少保留一个任务");
      return;
    }

    const invalidTask = assignment.subtasks.some(
      (subtask) => !subtask.title.trim(),
    );

    if (invalidTask) {
      setPlanError("请补全任务信息");
      return;
    }

    setPlanError("");
    setEditingTaskId(null);
    const result = buildSchedule(assignment.subtasks, assignment.deadline);

    updateAssignment((current) => ({
      ...current,
      status: "scheduled",
      schedule: result.blocks,
      scheduleVersion: 3,
      scheduleNotice: "",
    }));
    setDashboardView("overview");
    setScreen("dashboard");
  }

  function toggleCompleted(id: string, assignmentId = assignment?.id) {
    updateAssignment((current) => {
      const now = new Date();
      const reopening = current.subtasks.some(
        (subtask) => subtask.id === id && subtask.status === "completed",
      );
      const subtasks = current.subtasks.map((subtask) => {
        if (subtask.id !== id) return subtask;
        if (subtask.status === "completed") {
          return {
            ...subtask,
            activeSince: null,
            status: "todo" as const,
          };
        }
        return {
          ...settleActiveTime(recordFocusSession(subtask, now), now),
          postponedUntil: null,
          status: "completed" as const,
        };
      });
      if (reopening) {
        return rebuildAssignmentSchedule(
          { ...current, subtasks },
          "任务已恢复，日历安排已更新",
          now,
        );
      }
      return rebuildAssignmentSchedule(
        { ...current, subtasks },
        "完成状态已更新，后续安排已重排",
        now,
      );
    }, assignmentId);
  }

  function startTask(id: string, assignmentId = assignment?.id) {
    if (!assignmentId) return;
    const now = new Date();
    setClockTick(now.getTime());
    setAppState((current) => ({
      ...current,
      assignments: current.assignments.map((item) => ({
        ...item,
        subtasks: item.subtasks.map((subtask) => {
          if (item.id === assignmentId && subtask.id === id) {
            return {
              ...subtask,
              activeSince: now.toISOString(),
              postponedUntil: null,
              status: "in_progress",
            };
          }
          return subtask.status === "in_progress"
            ? { ...settleActiveTime(subtask, now), status: "paused" }
            : subtask;
        }),
      })),
    }));
  }

  function startFocusTask(id: string, assignmentId: string) {
    const now = new Date();
    const storedSeconds = recordedFocusSeconds(
      appStateRef.current.assignments
        .find((item) => item.id === assignmentId)
        ?.subtasks.find((subtask) => subtask.id === id),
    );
    setFocusTimer((current) => {
      const sameTask =
        current?.assignmentId === assignmentId && current.subtaskId === id;
      return {
        assignmentId,
        elapsedSeconds:
          sameTask && current
            ? elapsedFocusSeconds(current, now.getTime())
            : storedSeconds,
        startedAt: now.toISOString(),
        subtaskId: id,
      };
    });
    startTask(id, assignmentId);
  }

  function updateFocusJournal(
    id: string,
    assignmentId: string,
    updater: (journal: FocusJournalData) => FocusJournalData,
  ) {
    const now = new Date().toISOString();
    updateAssignment(
      (current) => ({
        ...current,
        subtasks: current.subtasks.map((subtask) => {
          if (subtask.id !== id) return subtask;
          return {
            ...subtask,
            focusJournal: {
              ...updater(subtask.focusJournal ?? emptyFocusJournal()),
              updatedAt: now,
            },
          };
        }),
      }),
      assignmentId,
    );
  }

  function addFocusActionStep(
    id: string,
    assignmentId: string,
    content: string,
  ) {
    updateFocusJournal(id, assignmentId, (journal) => ({
      ...journal,
      actionSteps: [
        ...journal.actionSteps,
        { completed: false, content, id: createId("focus-action") },
      ].slice(-100),
    }));
  }

  function toggleFocusActionStep(
    id: string,
    assignmentId: string,
    actionId: string,
  ) {
    updateFocusJournal(id, assignmentId, (journal) => ({
      ...journal,
      actionSteps: journal.actionSteps.map((step) =>
        step.id === actionId ? { ...step, completed: !step.completed } : step,
      ),
    }));
  }

  function removeFocusActionStep(
    id: string,
    assignmentId: string,
    actionId: string,
  ) {
    updateFocusJournal(id, assignmentId, (journal) => ({
      ...journal,
      actionSteps: journal.actionSteps.filter((step) => step.id !== actionId),
    }));
  }

  function pauseFocusTask(id: string, assignmentId: string) {
    const now = new Date();
    setFocusTimer((current) => {
      if (current?.assignmentId === assignmentId && current.subtaskId === id) {
        return {
          ...current,
          elapsedSeconds: elapsedFocusSeconds(current, now.getTime()),
          startedAt: null,
        };
      }
      const activeSince = appStateRef.current.assignments
        .find((item) => item.id === assignmentId)
        ?.subtasks.find((subtask) => subtask.id === id)?.activeSince;
      return {
        assignmentId,
        elapsedSeconds: activeSince
          ? Math.max(
              0,
              Math.floor(
                (now.getTime() - new Date(activeSince).getTime()) / 1_000,
              ),
            )
          : 0,
        startedAt: null,
        subtaskId: id,
      };
    });
    updateAssignment(
      (current) => ({
        ...current,
        subtasks: current.subtasks.map((subtask) =>
          subtask.id === id
            ? {
                ...settleActiveTime(recordFocusSession(subtask, now), now),
                status: "paused",
              }
            : subtask,
        ),
      }),
      assignmentId,
    );
  }

  function splitBlockedTask(id: string, assignmentId = assignment?.id) {
    const now = new Date();
    updateAssignment((current) => {
      const targetIndex = current.subtasks.findIndex((task) => task.id === id);
      if (targetIndex < 0) return current;
      const target = current.subtasks[targetIndex];
      const smallTaskId = createId("step");
      const smallerTask: Subtask = {
        actualMinutes: 0,
        activeSince: null,
        completionCriteria: "留下一个可以继续推进的结果",
        dependencies: target.dependencies,
        description: `先为“${target.title}”完成一个最小可行动步骤。`,
        id: smallTaskId,
        postponedUntil: null,
        status: "todo",
        title: `${target.title}：先做一步`,
      };
      const subtasks = [...current.subtasks];
      subtasks.splice(targetIndex, 1, smallerTask, {
        ...target,
        dependencies: [smallTaskId],
        status: "paused",
      });
      return rebuildAssignmentSchedule(
        { ...current, subtasks },
        "已拆出一个 15 分钟的小步骤",
        now,
      );
    }, assignmentId);
  }

  function beginTodayPlanDrag(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    if (
      todayPlanOpen &&
      event.target instanceof Element &&
      event.target.closest("button, input, select, textarea, a")
    ) {
      return;
    }

    const bounds = todayPlanRef.current?.getBoundingClientRect();
    if (!bounds) return;

    todayPlanDragRef.current = {
      height: bounds.height,
      moved: false,
      originBottom: todayPlanPosition.bottom,
      originRight: todayPlanPosition.right,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      width: bounds.width,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveTodayPlan(event: ReactPointerEvent<HTMLElement>) {
    const drag = todayPlanDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(deltaX, deltaY) < 5) return;

    drag.moved = true;
    event.preventDefault();
    setTodayPlanPosition({
      bottom: clamp(
        drag.originBottom - deltaY,
        16,
        Math.max(16, window.innerHeight - drag.height - 16),
      ),
      right: clamp(
        drag.originRight - deltaX,
        16,
        Math.max(16, window.innerWidth - drag.width - 16),
      ),
    });
  }

  function endTodayPlanDrag(event: ReactPointerEvent<HTMLElement>) {
    const drag = todayPlanDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    todayPlanDragRef.current = null;
    suppressTodayPlanClickRef.current = drag.moved;
    if (drag.moved) {
      window.setTimeout(() => {
        suppressTodayPlanClickRef.current = false;
      }, 150);
    }
  }

  function openTodayPlan() {
    if (suppressTodayPlanClickRef.current) return;
    setTodayPlanOpen(true);
  }

  function openTodayPlanEditor() {
    setTodayPlanDraft(
      todayBlocks.map(({ assignment: item, block }) => ({
        assignmentId: item.id,
        blockId: block.id,
        subtaskId: block.subtaskId,
      })),
    );
    setTodayPlanEditing(true);
  }

  function addTodayPlanTask(value: string) {
    const [assignmentId, subtaskId] = value.split("::");
    if (!assignmentId || !subtaskId) return;
    const targetAssignment = assignments.find(
      (item) => item.id === assignmentId,
    );
    const targetTask = targetAssignment?.subtasks.find(
      (subtask) => subtask.id === subtaskId,
    );
    if (!targetTask) return;
    setTodayPlanDraft((current) =>
      current.some(
        (item) =>
          item.assignmentId === assignmentId && item.subtaskId === subtaskId,
      )
        ? current
        : [
            ...current,
            {
              assignmentId,
              blockId: createId("block"),
              subtaskId,
            },
          ],
    );
  }

  function moveTodayPlanItem(index: number, direction: -1 | 1) {
    setTodayPlanDraft((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const reordered = [...current];
      [reordered[index], reordered[target]] = [
        reordered[target],
        reordered[index],
      ];
      return reordered;
    });
  }

  function saveTodayPlan() {
    const today = currentDateKey();
    const normalized = todayPlanDraft.map((item, order) => ({
      ...item,
      date: today,
      locked: true,
      order,
    }));

    setAppState((current) => ({
      ...current,
      assignments: current.assignments.map((item) => {
        const selected = normalized.filter(
          (block) => block.assignmentId === item.id,
        );
        const selectedTaskIds = new Set(
          selected.map((block) => block.subtaskId),
        );
        const manualBlocks = [
          ...item.schedule.filter(
            (block) =>
              block.date !== today && !selectedTaskIds.has(block.subtaskId),
          ),
          ...selected.map((block) => ({
            date: block.date,
            id: block.blockId,
            locked: block.locked,
            order: block.order,
            subtaskId: block.subtaskId,
          })),
        ];
        const result = buildSchedule(
          item.subtasks,
          item.deadline,
          new Date(),
          manualBlocks,
        );
        return {
          ...item,
          schedule: result.blocks,
          scheduleNotice: "",
          scheduleVersion: 3 as const,
        };
      }),
    }));
    setTodayPlanEditing(false);
  }

  function moveScheduledSubtask(
    assignmentId: string,
    subtaskId: string,
    date: string,
    before?: { assignmentId: string; subtaskId: string },
  ) {
    setAppState((current) => {
      const entries = current.assignments
        .flatMap((item, assignmentIndex) =>
          item.schedule.map((block) => ({
            assignmentId: item.id,
            assignmentIndex,
            block,
          })),
        )
        .sort(
          (left, right) =>
            left.block.date.localeCompare(right.block.date) ||
            left.block.order - right.block.order ||
            left.assignmentIndex - right.assignmentIndex,
        );
      const entryKey = (entry: (typeof entries)[number]) =>
        `${entry.assignmentId}::${entry.block.subtaskId}`;
      const movingKey = `${assignmentId}::${subtaskId}`;
      const moving = entries.find((entry) => entryKey(entry) === movingKey);
      if (!moving) return current;

      const sourceDate = moving.block.date;
      const entriesOn = (targetDate: string) =>
        entries.filter(
          (entry) =>
            entry.block.date === targetDate && entryKey(entry) !== movingKey,
        );
      const sourceEntries = entriesOn(sourceDate);
      const targetEntries =
        sourceDate === date ? sourceEntries : entriesOn(date);
      const beforeKey = before
        ? `${before.assignmentId}::${before.subtaskId}`
        : null;
      const insertionIndex = beforeKey
        ? targetEntries.findIndex((entry) => entryKey(entry) === beforeKey)
        : -1;
      const targetOrder = [...targetEntries];
      targetOrder.splice(
        insertionIndex < 0 ? targetOrder.length : insertionIndex,
        0,
        moving,
      );

      if (
        sourceDate === date &&
        entries
          .filter((entry) => entry.block.date === date)
          .map(entryKey)
          .every((key, index) => key === entryKey(targetOrder[index]!))
      ) {
        return current;
      }

      const updates = new Map<string, Assignment["schedule"][number]>();
      const normalize = (targetDate: string, ordered: typeof targetOrder) => {
        for (const [order, entry] of ordered.entries()) {
          updates.set(`${entry.assignmentId}::${entry.block.id}`, {
            ...entry.block,
            date: targetDate,
            locked: true,
            order,
          });
        }
      };

      if (sourceDate !== date) {
        normalize(sourceDate, sourceEntries);
      }
      normalize(date, targetOrder);

      return {
        ...current,
        assignments: current.assignments.map((item) => {
          const changed = item.schedule.some((block) =>
            updates.has(`${item.id}::${block.id}`),
          );
          if (!changed) return item;
          return {
            ...item,
            schedule: item.schedule
              .map((block) => updates.get(`${item.id}::${block.id}`) ?? block)
              .sort(
                (left, right) =>
                  left.date.localeCompare(right.date) ||
                  left.order - right.order,
              ),
            scheduleNotice: "日历安排已手动调整",
            scheduleVersion: 3,
          };
        }),
      };
    });
  }

  async function sendChatMessage(
    content: string,
    options: { removeMessageIds?: string[] } = {},
  ) {
    const message = content.trim();
    if (!assignment || !message || chatBusy || chatRequestInFlightRef.current)
      return;

    chatRequestInFlightRef.current = true;
    const requestFingerprint = planningFingerprint(assignment);
    const requestAssignmentId = assignment.id;
    const removedIds = new Set(options.removeMessageIds ?? []);
    const previousMessages = assignment.chatMessages.filter(
      (entry) => !removedIds.has(entry.id),
    );
    const userMessage: ChatMessage = {
      content: message,
      context: "assignment",
      createdAt: new Date().toISOString(),
      id: createId("message"),
      role: "user",
    };
    setChatDraft("");
    setChatBusy(true);
    updateAssignment((current) => ({
      ...current,
      chatMessages: [
        ...current.chatMessages.filter((entry) => !removedIds.has(entry.id)),
        userMessage,
      ],
    }));

    try {
      const assertCurrentPlan = () => {
        const current = appStateRef.current.assignments.find(
          (item) => item.id === requestAssignmentId,
        );
        if (!current || planningFingerprint(current) !== requestFingerprint) {
          throw new PlanningClientError(
            "项目在 AI 处理期间已发生修改，请查看最新版本后重试。",
            {
              code: "concurrent_modification",
              reason: "concurrent-modification",
              retryable: true,
              status: 409,
            },
          );
        }
      };

      if (assignment.subtasks.length === 0) {
        const requirements = initialPlanningRequirements(
          previousMessages,
          message,
        );
        const response = await requestPlan({
          title: assignment.title,
          requirements,
          deliverable: assignment.deliverable,
          deadline: assignment.deadline,
        });
        assertCurrentPlan();
        const assistantMessage: ChatMessage = {
          content: response.assistantMessage,
          context: "assignment",
          createdAt: new Date().toISOString(),
          id: createId("message"),
          role: "assistant",
        };

        updateAssignment((current) => {
          if (response.needsClarification) {
            return {
              ...current,
              language: response.language,
              chatMessages: [...current.chatMessages, assistantMessage],
            };
          }

          const planned = rebuildAssignmentSchedule(
            {
              ...current,
              requirements,
              subtasks: response.subtasks,
              language: response.language,
              planVersion: response.planVersion,
              planHistory: response.planHistory,
              planningSummary: response.assistantMessage,
              planningAssumptions: response.assumptions,
            },
            "AI 已生成初步任务拆解",
          );
          return {
            ...planned,
            chatMessages: [...planned.chatMessages, assistantMessage],
          };
        });
        return;
      }

      const response = await requestRefinement(
        {
          ...assignment,
          chatMessages: previousMessages,
        },
        message,
      );
      assertCurrentPlan();
      const assistantMessage: ChatMessage = {
        content: response.assistantMessage,
        context: "assignment",
        createdAt: new Date().toISOString(),
        id: createId("message"),
        role: "assistant",
      };

      updateAssignment((current) => {
        const refined = response.changed
          ? mergeValidatedPlan(current, response)
          : current;
        const changedTaskPlan = response.appliedOperations.some(
          (operation) => operation.type !== "reschedule",
        );
        const next = response.changed
          ? rebuildAssignmentSchedule(
              refined,
              changedTaskPlan ? "AI 调整已应用" : "后续日程已重新计算",
            )
          : refined;
        return {
          ...next,
          chatMessages: [...next.chatMessages, assistantMessage],
        };
      });
    } catch (error) {
      const retryable = error instanceof PlanningClientError && error.retryable;
      const errorCode =
        error instanceof PlanningClientError ? error.code : null;
      const failureMessage =
        error instanceof Error
          ? error.message
          : "当前 AI 模型不可用，请稍后重试。";
      updateAssignment((current) => ({
        ...current,
        chatMessages: [
          ...current.chatMessages,
          {
            content: `${failureMessage} 你的计划没有变化。`,
            context: "assignment",
            createdAt: new Date().toISOString(),
            errorCode: retryable
              ? (errorCode ?? "provider_unavailable")
              : undefined,
            id: createId("message"),
            retryForMessageId: retryable ? userMessage.id : undefined,
            role: "assistant",
          },
        ],
      }));
    } finally {
      chatRequestInFlightRef.current = false;
      setChatBusy(false);
    }
  }

  function retryChatMessage(failureMessage: ChatMessage) {
    if (
      !assignment ||
      !failureMessage.errorCode ||
      !failureMessage.retryForMessageId ||
      chatBusy
    ) {
      return;
    }
    const originalMessage = assignment.chatMessages.find(
      (message) => message.id === failureMessage.retryForMessageId,
    );
    if (!originalMessage || originalMessage.role !== "user") return;

    void sendChatMessage(originalMessage.content, {
      removeMessageIds: [originalMessage.id, failureMessage.id],
    });
  }

  function submitChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendChatMessage(chatDraft);
  }

  async function sendFocusChatMessage(
    assignmentId: string,
    subtaskId: string,
    content: string,
    options: { removeMessageIds?: string[] } = {},
  ) {
    const message = content.trim();
    const targetAssignment = appStateRef.current.assignments.find(
      (item) => item.id === assignmentId,
    );
    if (
      !targetAssignment ||
      !message ||
      focusChatBusy ||
      focusChatRequestInFlightRef.current
    ) {
      return;
    }

    const removedIds = new Set(options.removeMessageIds ?? []);
    const previousMessages = targetAssignment.chatMessages.filter(
      (entry) => !removedIds.has(entry.id),
    );
    const userMessage: ChatMessage = {
      content: message,
      context: "focus",
      createdAt: new Date().toISOString(),
      id: createId("focus-message"),
      role: "user",
      subtaskId,
    };

    focusChatRequestInFlightRef.current = true;
    setFocusChatBusy(true);
    updateAssignment(
      (current) => ({
        ...current,
        chatMessages: [
          ...current.chatMessages.filter((entry) => !removedIds.has(entry.id)),
          userMessage,
        ],
      }),
      assignmentId,
    );

    try {
      const response = await requestFocusSupport(
        { ...targetAssignment, chatMessages: previousMessages },
        subtaskId,
        message,
      );
      const currentAssignment = appStateRef.current.assignments.find(
        (item) => item.id === assignmentId,
      );
      if (!currentAssignment?.subtasks.some((task) => task.id === subtaskId)) {
        return;
      }
      updateAssignment(
        (current) => ({
          ...current,
          chatMessages: [
            ...current.chatMessages,
            {
              content: response.assistantMessage,
              context: "focus",
              createdAt: new Date().toISOString(),
              focusSuggestion: response.suggestion ?? undefined,
              id: createId("focus-message"),
              role: "assistant",
              subtaskId,
            },
          ],
        }),
        assignmentId,
      );
    } catch (error) {
      const retryable = error instanceof PlanningClientError && error.retryable;
      const errorCode =
        error instanceof PlanningClientError ? error.code : null;
      const failureMessage =
        error instanceof Error
          ? error.message
          : "当前 AI 模型不可用，请稍后重试。";
      updateAssignment(
        (current) => ({
          ...current,
          chatMessages: [
            ...current.chatMessages,
            {
              content: `${failureMessage} 手帐没有变化。`,
              context: "focus",
              createdAt: new Date().toISOString(),
              errorCode: retryable
                ? (errorCode ?? "provider_unavailable")
                : undefined,
              id: createId("focus-message"),
              retryForMessageId: retryable ? userMessage.id : undefined,
              role: "assistant",
              subtaskId,
            },
          ],
        }),
        assignmentId,
      );
    } finally {
      focusChatRequestInFlightRef.current = false;
      setFocusChatBusy(false);
    }
  }

  function retryFocusChatMessage(
    assignmentId: string,
    failureMessage: ChatMessage,
  ) {
    if (
      !failureMessage.errorCode ||
      !failureMessage.retryForMessageId ||
      !failureMessage.subtaskId ||
      focusChatBusy
    ) {
      return;
    }
    const targetAssignment = appStateRef.current.assignments.find(
      (item) => item.id === assignmentId,
    );
    const originalMessage = targetAssignment?.chatMessages.find(
      (message) => message.id === failureMessage.retryForMessageId,
    );
    if (!originalMessage || originalMessage.role !== "user") return;
    void sendFocusChatMessage(
      assignmentId,
      failureMessage.subtaskId,
      originalMessage.content,
      { removeMessageIds: [originalMessage.id, failureMessage.id] },
    );
  }

  function applyFocusSuggestion(
    assignmentId: string,
    subtaskId: string,
    messageId: string,
    suggestion: FocusSuggestion,
  ) {
    const now = new Date().toISOString();
    updateAssignment((current) => {
      const sourceMessage = current.chatMessages.find(
        (message) => message.id === messageId,
      );
      if (!sourceMessage || sourceMessage.suggestionAppliedAt) return current;
      return {
        ...current,
        chatMessages: current.chatMessages.map((message) =>
          message.id === messageId
            ? { ...message, suggestionAppliedAt: now }
            : message,
        ),
        subtasks: current.subtasks.map((task) => {
          if (task.id !== subtaskId) return task;
          const journal = task.focusJournal ?? emptyFocusJournal();
          const existingSteps = new Set(
            journal.actionSteps.map((step) =>
              step.content.trim().toLowerCase(),
            ),
          );
          const addedSteps = suggestion.actionSteps
            .filter(
              (content) => !existingSteps.has(content.trim().toLowerCase()),
            )
            .map((content) => ({
              completed: false,
              content,
              id: createId("focus-action"),
            }));
          const notes = suggestion.notesReplacement
            ? suggestion.notesReplacement
            : suggestion.notesAppend
              ? [journal.notes.trim(), suggestion.notesAppend]
                  .filter(Boolean)
                  .join("\n\n")
                  .slice(0, 20000)
              : journal.notes;
          return {
            ...task,
            focusJournal: {
              ...journal,
              actionSteps: [...journal.actionSteps, ...addedSteps].slice(-100),
              notes,
              updatedAt: now,
            },
          };
        }),
      };
    }, assignmentId);
  }

  function deleteAssignment() {
    if (!window.confirm("删除当前任务计划？")) return;
    if (!assignment) return;
    setAppState((current) => {
      const assignments = current.assignments.filter(
        (item) => item.id !== assignment.id,
      );
      return {
        ...current,
        assignments,
        selectedAssignmentId: assignments[0]?.id ?? null,
      };
    });
    setScreen("dashboard");
    setDashboardView("tasks");
  }

  const appFrameProps = {
    accountLabel: user ? "账户" : cloudEnabled ? "登录" : "本机保存",
    onAccount: openAccount,
  };
  const syncStatusText: Record<SyncStatus, string> = {
    error: "同步失败",
    loading: "正在加载",
    local: "本机保存",
    saving: "正在同步",
    synced: "云端已同步",
  };

  if (!hydrated) {
    return (
      <main className="grid min-h-dvh place-items-center px-6">
        <h1 className="text-4xl font-semibold tracking-tight text-slate-950">
          PacePal
        </h1>
      </main>
    );
  }

  if (screen === "account") {
    return (
      <AppFrame {...appFrameProps}>
        <div className="mx-auto w-full max-w-md py-10 sm:py-16">
          <button
            className={textButtonClassName}
            onClick={() =>
              setScreen(
                accountReturnScreen === "account"
                  ? "dashboard"
                  : accountReturnScreen,
              )
            }
            type="button"
          >
            返回
          </button>

          {!cloudEnabled ? (
            <div className="mt-6">
              <h1 className="text-3xl font-semibold tracking-[-0.03em] text-slate-950">
                本机保存
              </h1>
              <p className="mt-6 text-slate-600">云端服务尚未配置。</p>
            </div>
          ) : user ? (
            <div className="mt-6">
              <h1 className="text-3xl font-semibold tracking-[-0.03em] text-slate-950">
                账户
              </h1>
              <dl className="mt-8 divide-y divide-slate-200 border-y border-slate-200">
                <div className="flex items-center justify-between gap-4 py-4">
                  <dt className="text-slate-500">邮箱</dt>
                  <dd className="min-w-0 truncate font-medium text-slate-950">
                    {user.email}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-4">
                  <dt className="text-slate-500">数据</dt>
                  <dd className="font-medium text-slate-950">
                    {syncStatusText[syncStatus]}
                  </dd>
                </div>
              </dl>
              {authError ? (
                <p
                  className="mt-4 text-sm font-medium text-red-700"
                  role="alert"
                >
                  {authError}
                </p>
              ) : null}
              <button
                className={`${secondaryButtonClassName} mt-8 w-full`}
                disabled={authBusy}
                onClick={() => void signOut()}
                type="button"
              >
                退出登录
              </button>
            </div>
          ) : (
            <div className="mt-6">
              <h1 className="text-3xl font-semibold tracking-[-0.03em] text-slate-950">
                登录
              </h1>
              <form
                className={`${surfaceClassName} mt-8 space-y-6 p-5 sm:p-7`}
                onSubmit={sendLoginLink}
              >
                <FormField label="邮箱">
                  <input
                    autoComplete="email"
                    className={fieldClassName}
                    id="auth-email"
                    onChange={(event) => setAuthEmail(event.target.value)}
                    required
                    type="email"
                    value={authEmail}
                  />
                </FormField>
                {authError ? (
                  <p className="text-sm font-medium text-red-700" role="alert">
                    {authError}
                  </p>
                ) : null}
                {authMessage ? (
                  <p className="font-medium text-emerald-700" role="status">
                    {authMessage}
                  </p>
                ) : null}
                <button
                  className={`${primaryButtonClassName} w-full`}
                  disabled={authBusy}
                  type="submit"
                >
                  {authBusy ? "发送中" : "发送登录链接"}
                </button>
              </form>
            </div>
          )}
        </div>
      </AppFrame>
    );
  }

  if (screen === "create") {
    return (
      <AppFrame {...appFrameProps}>
        <div className="mx-auto w-full max-w-2xl py-10 sm:py-16">
          <button
            className={secondaryButtonClassName}
            onClick={closeAssignmentForm}
            type="button"
          >
            <svg
              aria-hidden="true"
              className="mr-2 size-4"
              fill="none"
              viewBox="0 0 24 24"
            >
              <path
                d="m15 18-6-6 6-6"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
              />
            </svg>
            返回任务页
          </button>
          <h1 className="mt-6 text-3xl font-semibold tracking-[-0.03em] text-slate-950">
            {formMode === "create" ? "创建项目" : "编辑项目"}
          </h1>

          <form
            className={`${surfaceClassName} mt-8 space-y-6 p-5 sm:p-8`}
            onSubmit={handleAssignmentSubmit}
          >
            <FormField label="项目名称" error={errors.title}>
              <input
                className={fieldClassName}
                id="title"
                value={form.title}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    title: event.target.value,
                  }))
                }
              />
            </FormField>

            <FormField label="截止时间" error={errors.deadline}>
              <input
                className={fieldClassName}
                id="deadline"
                type="datetime-local"
                value={form.deadline}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    deadline: event.target.value,
                  }))
                }
              />
            </FormField>

            <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
              <button
                className={secondaryButtonClassName}
                onClick={closeAssignmentForm}
                type="button"
              >
                取消
              </button>
              <button className={primaryButtonClassName} type="submit">
                {formMode === "create" ? "创建项目" : "保存"}
              </button>
            </div>
          </form>
        </div>
      </AppFrame>
    );
  }

  if (screen === "plan" && assignment) {
    return (
      <AppFrame {...appFrameProps}>
        <div className="mx-auto w-full max-w-3xl py-10 sm:py-16">
          <button
            className={textButtonClassName}
            onClick={openEditAssignment}
            type="button"
          >
            编辑任务
          </button>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-3xl font-semibold tracking-[-0.03em] text-slate-950">
                确认任务计划
              </h1>
              <p className="mt-2 text-slate-600">
                {assignment.title} · {formatDate(assignment.deadline)}
              </p>
            </div>
            <button
              className={secondaryButtonClassName}
              onClick={addSubtask}
              type="button"
            >
              添加任务
            </button>
          </div>

          {assignment.planningSummary ? (
            <section
              className={`${surfaceClassName} mt-8 px-5 py-5 sm:px-6`}
              aria-label="AI 对任务的理解"
            >
              <h2 className="font-semibold text-slate-950">任务理解</h2>
              <p className="mt-2 leading-7 text-slate-600">
                {assignment.planningSummary}
              </p>
              {assignment.planningAssumptions?.length ? (
                <ul className="mt-3 space-y-1 text-sm text-slate-500">
                  {assignment.planningAssumptions.map((assumption) => (
                    <li key={assumption}>假设：{assumption}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          <ol
            className={`${surfaceClassName} mt-6 divide-y divide-slate-100 overflow-hidden px-5 sm:px-6`}
          >
            {assignment.subtasks.map((subtask, index) => (
              <li className="py-5" key={subtask.id}>
                {subtask.phase &&
                (index === 0 ||
                  assignment.subtasks[index - 1]?.phase !== subtask.phase) ? (
                  <p className="mb-3 text-xs font-semibold tracking-[0.08em] text-violet-600 uppercase">
                    {subtask.phase}
                  </p>
                ) : null}
                {editingTaskId === subtask.id ? (
                  <SubtaskEditor
                    subtask={subtask}
                    onChange={(patch) => updateSubtask(subtask.id, patch)}
                    onDone={() => setEditingTaskId(null)}
                  />
                ) : (
                  <div className="flex gap-4">
                    <span className="pt-0.5 text-sm font-medium text-slate-400">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <h2 className="font-semibold text-slate-950">
                            {subtask.title}
                          </h2>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-1">
                        <button
                          aria-label={`上移 ${subtask.title}`}
                          className={textButtonClassName}
                          disabled={index === 0}
                          onClick={() => moveSubtask(subtask.id, -1)}
                          type="button"
                        >
                          上移
                        </button>
                        <button
                          aria-label={`下移 ${subtask.title}`}
                          className={textButtonClassName}
                          disabled={index === assignment.subtasks.length - 1}
                          onClick={() => moveSubtask(subtask.id, 1)}
                          type="button"
                        >
                          下移
                        </button>
                        <button
                          aria-label={`编辑 ${subtask.title}`}
                          className={textButtonClassName}
                          onClick={() => setEditingTaskId(subtask.id)}
                          type="button"
                        >
                          编辑
                        </button>
                        <button
                          aria-label={`删除 ${subtask.title}`}
                          className={textButtonClassName}
                          onClick={() => deleteSubtask(subtask.id)}
                          type="button"
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ol>

          {planError ? (
            <p className="mt-4 text-sm font-medium text-red-700" role="alert">
              {planError}
            </p>
          ) : null}

          <div className="mt-8 flex justify-end">
            <button className={primaryButtonClassName} onClick={approvePlan}>
              确认任务计划
            </button>
          </div>
        </div>
      </AppFrame>
    );
  }

  if (!assignment) {
    return (
      <WorkspaceFrame
        accountLabel={appFrameProps.accountLabel}
        activeView="overview"
        onAccount={openAccount}
        onNavigate={openCreate}
        syncLabel={syncStatusText[syncStatus]}
      >
        <div className="mx-auto w-full max-w-[1180px] px-5 py-7 sm:px-8 lg:px-10 lg:py-10">
          <div className="pb-7">
            <h1 className="text-3xl font-semibold tracking-[-0.04em] text-slate-950 sm:text-[2.5rem]">
              开始新的任务计划
            </h1>
          </div>

          <section className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-2xl bg-[#5b55df] p-5 text-white shadow-[0_16px_36px_rgba(91,85,223,0.22)]">
                <p className="text-sm font-semibold text-violet-100">进行中</p>
                <p className="mt-3 text-4xl font-semibold tracking-[-0.05em]">
                  0
                </p>
              </div>
              <div className={`${surfaceClassName} p-5`}>
                <p className="text-sm font-semibold text-slate-500">今日安排</p>
                <p className="mt-3 text-3xl font-semibold tracking-[-0.04em] text-slate-950">
                  0
                </p>
              </div>
              <div className={`${surfaceClassName} p-5`}>
                <p className="text-sm font-semibold text-slate-500">已完成</p>
                <p className="mt-3 text-3xl font-semibold tracking-[-0.04em] text-slate-950">
                  0
                </p>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-[1.35fr_0.65fr]">
              <div
                className={`${surfaceClassName} flex min-h-80 flex-col justify-between overflow-hidden p-6 sm:p-8`}
              >
                <div className="flex size-12 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
                  <svg
                    aria-hidden="true"
                    className="size-6"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <path
                      d="M12 5v14M5 12h14"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeWidth="2"
                    />
                  </svg>
                </div>
                <div>
                  <h2 className="text-2xl font-semibold tracking-[-0.03em] text-slate-950 sm:text-3xl">
                    创建第一个项目
                  </h2>
                  <div className="mt-6 flex flex-wrap gap-2">
                    {["任务拆解", "每日安排", "动态调整"].map((label) => (
                      <span
                        className="rounded-full bg-slate-100 px-3 py-1.5 text-sm font-semibold text-slate-600"
                        key={label}
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                  <button
                    className={`${primaryButtonClassName} mt-8`}
                    onClick={openCreate}
                    type="button"
                  >
                    创建项目
                  </button>
                </div>
              </div>

              <div className="flex min-h-80 flex-col justify-between rounded-2xl bg-slate-950 p-6 text-white shadow-[0_18px_45px_rgba(15,23,42,0.16)] sm:p-8">
                <div className="flex size-11 items-center justify-center rounded-xl bg-violet-500 text-lg font-bold">
                  AI
                </div>
                <div>
                  <h2 className="text-2xl font-semibold tracking-[-0.03em]">
                    AI 任务规划
                  </h2>
                  <button
                    className="mt-7 inline-flex min-h-11 items-center justify-center rounded-xl bg-white px-5 py-2.5 font-semibold text-slate-950 transition hover:bg-violet-50 focus:ring-4 focus:ring-violet-400/30 focus:outline-none"
                    onClick={openCreate}
                    type="button"
                  >
                    开始规划
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </WorkspaceFrame>
    );
  }

  const focusedAssignment = focusedTask
    ? assignments.find((item) => item.id === focusedTask.assignmentId)
    : null;
  const focusedSubtask = focusedAssignment?.subtasks.find(
    (task) => task.id === focusedTask?.subtaskId,
  );
  const totalFocusedMinutes = assignment.subtasks.reduce(
    (total, task) => total + task.actualMinutes,
    0,
  );
  const pendingTaskOptions = assignments.flatMap((item) =>
    item.subtasks
      .filter(
        (task) => task.status !== "completed" && task.status !== "blocked",
      )
      .map((task) => ({ assignment: item, task })),
  );
  const focusedTaskKey = focusedSubtask
    ? `${focusedAssignment?.id}::${focusedSubtask.id}`
    : null;
  const focusTimerMatchesTask =
    Boolean(focusedTaskKey) &&
    `${focusTimer?.assignmentId}::${focusTimer?.subtaskId}` === focusedTaskKey;
  const activeFocusTimer = focusTimerMatchesTask
    ? focusTimer
    : focusedSubtask?.status === "in_progress" && focusedSubtask.activeSince
      ? {
          assignmentId: focusedAssignment!.id,
          elapsedSeconds: 0,
          startedAt: focusedSubtask.activeSince,
          subtaskId: focusedSubtask.id,
        }
      : null;
  const focusedElapsedSeconds = activeFocusTimer
    ? elapsedFocusSeconds(activeFocusTimer, clockTick)
    : recordedFocusSeconds(focusedSubtask);
  const focusedJournal = focusedSubtask?.focusJournal ?? emptyFocusJournal();
  const focusedTaskIndex = focusedAssignment
    ? focusedAssignment.subtasks.findIndex(
        (task) => task.id === focusedSubtask?.id,
      )
    : -1;
  const focusedChatMessages =
    focusedAssignment?.chatMessages.filter(
      (message) => message.context === "focus",
    ) ?? [];
  const focusTimerRunning =
    focusedSubtask?.status === "in_progress" &&
    Boolean(activeFocusTimer?.startedAt);
  const todayCompletedTasks = todayBlocks.reduce(
    (total, { assignment: item, block }) => {
      const task = item.subtasks.find(
        (subtask) => subtask.id === block.subtaskId,
      );
      return total + (task?.status === "completed" ? 1 : 0);
    },
    0,
  );
  const todayProgress = todayBlocks.length
    ? Math.round((todayCompletedTasks / todayBlocks.length) * 100)
    : 0;
  const viewTitles: Record<DashboardView, string> = {
    overview: "手帐",
    schedule: "日历",
    tasks: "任务",
  };

  return (
    <WorkspaceFrame
      accountLabel={appFrameProps.accountLabel}
      activeView={dashboardView}
      onAccount={openAccount}
      onNavigate={setDashboardView}
      syncLabel={syncStatusText[syncStatus]}
    >
      <div
        className={`mx-auto w-full px-5 py-7 sm:px-8 lg:px-10 lg:py-10 ${
          dashboardView === "schedule"
            ? "max-w-[1500px]"
            : dashboardView === "overview"
              ? "max-w-[1360px]"
              : "max-w-[1180px]"
        }`}
      >
        <div className="flex flex-col gap-5 pb-7 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="premium-heading bg-gradient-to-r from-slate-950 via-violet-950 to-indigo-700 bg-clip-text text-3xl font-semibold tracking-[-0.04em] text-transparent drop-shadow-[0_1px_0_rgba(255,255,255,0.8)] sm:text-[2.5rem]">
              {viewTitles[dashboardView]}
            </h1>
          </div>
          <div className="flex gap-2">
            {dashboardView === "tasks" ? (
              <>
                <button
                  className={textButtonClassName}
                  onClick={openEditAssignment}
                  type="button"
                >
                  编辑任务
                </button>
                <button
                  className={textButtonClassName}
                  onClick={deleteAssignment}
                  type="button"
                >
                  删除任务
                </button>
                <button
                  className={primaryButtonClassName}
                  onClick={openCreate}
                  type="button"
                >
                  新建项目
                </button>
              </>
            ) : null}
          </div>
        </div>

        {dashboardView === "overview" ? (
          <section className="space-y-5">
            {focusedSubtask && focusedAssignment ? (
              <>
                <FocusJournal
                  assignmentId={focusedAssignment.id}
                  assignmentOptions={assignments
                    .filter((item) => item.subtasks.length > 0)
                    .map((item) => ({ id: item.id, title: item.title }))}
                  assignmentTitle={focusedAssignment.title}
                  elapsedSeconds={focusedElapsedSeconds}
                  isRunning={focusTimerRunning}
                  journal={focusedJournal}
                  onAddActionStep={(content) =>
                    addFocusActionStep(
                      focusedSubtask.id,
                      focusedAssignment.id,
                      content,
                    )
                  }
                  onBack={() => setDashboardView("schedule")}
                  onComplete={() => {
                    const now = new Date();
                    setClockTick(now.getTime());
                    setFocusTimer((current) =>
                      current?.assignmentId === focusedAssignment.id &&
                      current.subtaskId === focusedSubtask.id
                        ? {
                            ...current,
                            elapsedSeconds: elapsedFocusSeconds(
                              current,
                              now.getTime(),
                            ),
                            startedAt: null,
                          }
                        : current,
                    );
                    toggleCompleted(focusedSubtask.id, focusedAssignment.id);
                  }}
                  onNext={
                    focusedTaskIndex < focusedAssignment.subtasks.length - 1
                      ? () =>
                          setFocusedTask({
                            assignmentId: focusedAssignment.id,
                            subtaskId:
                              focusedAssignment.subtasks[focusedTaskIndex + 1]!
                                .id,
                          })
                      : null
                  }
                  onNotesChange={(value) =>
                    updateFocusJournal(
                      focusedSubtask.id,
                      focusedAssignment.id,
                      (journal) => ({ ...journal, notes: value }),
                    )
                  }
                  onPrevious={
                    focusedTaskIndex > 0
                      ? () =>
                          setFocusedTask({
                            assignmentId: focusedAssignment.id,
                            subtaskId:
                              focusedAssignment.subtasks[focusedTaskIndex - 1]!
                                .id,
                          })
                      : null
                  }
                  onRemoveActionStep={(actionId) =>
                    removeFocusActionStep(
                      focusedSubtask.id,
                      focusedAssignment.id,
                      actionId,
                    )
                  }
                  onReopen={() => {
                    setFocusTimer(null);
                    toggleCompleted(focusedSubtask.id, focusedAssignment.id);
                  }}
                  onSelectAssignment={switchFocusedAssignment}
                  onSelectTask={(subtaskId) =>
                    setFocusedTask({
                      assignmentId: focusedAssignment.id,
                      subtaskId,
                    })
                  }
                  onToggleActionStep={(actionId) =>
                    toggleFocusActionStep(
                      focusedSubtask.id,
                      focusedAssignment.id,
                      actionId,
                    )
                  }
                  onToggleTimer={() =>
                    focusTimerRunning
                      ? pauseFocusTask(focusedSubtask.id, focusedAssignment.id)
                      : startFocusTask(focusedSubtask.id, focusedAssignment.id)
                  }
                  pageCount={focusedAssignment.subtasks.length}
                  pageIndex={focusedTaskIndex}
                  task={focusedSubtask}
                  taskOptions={focusedAssignment.subtasks.map((subtask) => ({
                    id: subtask.id,
                    status: subtask.status,
                    title: subtask.title,
                  }))}
                />
                <FocusAssistant
                  assignmentTitle={focusedAssignment.title}
                  busy={focusChatBusy}
                  messages={focusedChatMessages}
                  onApplySuggestion={(messageId, suggestion) =>
                    applyFocusSuggestion(
                      focusedAssignment.id,
                      focusedAssignment.chatMessages.find(
                        (message) => message.id === messageId,
                      )?.subtaskId ?? focusedSubtask.id,
                      messageId,
                      suggestion,
                    )
                  }
                  onRetry={(message) =>
                    retryFocusChatMessage(focusedAssignment.id, message)
                  }
                  onSend={(message) =>
                    void sendFocusChatMessage(
                      focusedAssignment.id,
                      focusedSubtask.id,
                      message,
                    )
                  }
                  task={focusedSubtask}
                />
              </>
            ) : (
              <section className={`${surfaceClassName} overflow-hidden`}>
                <div className="min-h-[26rem] p-8 sm:p-10">
                  <h2 className="text-2xl font-semibold text-slate-950">
                    请从日历选择一个子任务
                  </h2>
                  <button
                    className={`${primaryButtonClassName} mt-6`}
                    onClick={() => setDashboardView("schedule")}
                    type="button"
                  >
                    打开日历
                  </button>
                </div>
              </section>
            )}

            <aside
              aria-label="今日计划"
              className={`fixed z-40 ${
                todayPlanOpen
                  ? "w-[min(30rem,calc(100vw-2rem))]"
                  : "w-auto sm:w-[min(30rem,calc(100vw-2rem))]"
              }`}
              ref={todayPlanRef}
              style={{
                bottom: todayPlanPosition.bottom,
                right: todayPlanPosition.right,
              }}
            >
              {todayPlanOpen ? (
                <section
                  className={`${surfaceClassName} hover-lift max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 shadow-[0_30px_80px_rgba(64,52,124,0.25)] sm:p-6 lg:max-h-[calc(100dvh-4rem)]`}
                  id="today-plan-panel"
                >
                  <div
                    className="flex cursor-grab touch-none flex-wrap items-center justify-between gap-3 active:cursor-grabbing"
                    onPointerCancel={endTodayPlanDrag}
                    onPointerDown={beginTodayPlanDrag}
                    onPointerMove={moveTodayPlan}
                    onPointerUp={endTodayPlanDrag}
                    title="拖动今日计划"
                  >
                    <div>
                      <h2 className="text-lg font-semibold text-slate-950">
                        今日计划
                      </h2>
                      <p className="mt-1 text-sm font-medium text-slate-500">
                        {todayBlocks.length} 项 · 已完成 {todayProgress}%
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {todayPlanEditing ? (
                        <>
                          <button
                            className={textButtonClassName}
                            onClick={() => setTodayPlanEditing(false)}
                            type="button"
                          >
                            取消
                          </button>
                          <button
                            className={primaryButtonClassName}
                            onClick={saveTodayPlan}
                            type="button"
                          >
                            保存今日计划
                          </button>
                        </>
                      ) : (
                        <button
                          aria-label="手动调整今日计划"
                          className={secondaryButtonClassName}
                          onClick={openTodayPlanEditor}
                          type="button"
                        >
                          调整
                        </button>
                      )}
                      <button
                        aria-controls="today-plan-panel"
                        aria-expanded="true"
                        aria-label="收起今日计划"
                        className="flex size-10 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-950 focus:ring-4 focus:ring-violet-500/10 focus:outline-none"
                        onClick={() => {
                          setTodayPlanOpen(false);
                          setTodayPlanEditing(false);
                        }}
                        type="button"
                      >
                        <svg
                          aria-hidden="true"
                          className="size-5"
                          fill="none"
                          viewBox="0 0 24 24"
                        >
                          <path
                            d="m7 14 5-5 5 5"
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                          />
                        </svg>
                      </button>
                    </div>
                  </div>

                  {todayPlanEditing ? (
                    <div className="mt-5">
                      <ul className="space-y-2.5">
                        {todayPlanDraft.map((draft, index) => {
                          const item = assignments.find(
                            (candidate) => candidate.id === draft.assignmentId,
                          );
                          const task = item?.subtasks.find(
                            (candidate) => candidate.id === draft.subtaskId,
                          );
                          if (!item || !task) return null;
                          const colors =
                            assignmentColorsById.get(item.id) ??
                            assignmentColors(0);
                          return (
                            <li
                              className="grid gap-3 rounded-2xl border px-4 py-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]"
                              data-today-project-color={item.id}
                              key={draft.blockId}
                              style={{
                                backgroundColor: colors.background,
                                borderColor: colors.border,
                              }}
                            >
                              <span className="min-w-0">
                                <span className="block truncate font-semibold text-slate-900">
                                  {task.title}
                                </span>
                                <span
                                  className="mt-1 flex items-center gap-1.5 truncate text-sm font-medium"
                                  style={{ color: colors.text }}
                                >
                                  <span
                                    aria-hidden="true"
                                    className="size-1.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: colors.dot }}
                                  />
                                  <span className="truncate">{item.title}</span>
                                </span>
                              </span>
                              <span className="flex flex-wrap items-center gap-1">
                                <button
                                  aria-label={`上移 ${task.title}`}
                                  className={textButtonClassName}
                                  disabled={index === 0}
                                  onClick={() => moveTodayPlanItem(index, -1)}
                                  type="button"
                                >
                                  上移
                                </button>
                                <button
                                  aria-label={`下移 ${task.title}`}
                                  className={textButtonClassName}
                                  disabled={index === todayPlanDraft.length - 1}
                                  onClick={() => moveTodayPlanItem(index, 1)}
                                  type="button"
                                >
                                  下移
                                </button>
                                <button
                                  aria-label={`移出今日计划 ${task.title}`}
                                  className={textButtonClassName}
                                  onClick={() =>
                                    setTodayPlanDraft((current) =>
                                      current.filter(
                                        (entry) =>
                                          entry.blockId !== draft.blockId,
                                      ),
                                    )
                                  }
                                  type="button"
                                >
                                  移出
                                </button>
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                      <label
                        className="mt-4 block text-sm font-semibold text-slate-600"
                        htmlFor="add-today-task"
                      >
                        添加子任务
                      </label>
                      <select
                        className={fieldClassName}
                        id="add-today-task"
                        onChange={(event) => {
                          addTodayPlanTask(event.target.value);
                          event.target.value = "";
                        }}
                        defaultValue=""
                      >
                        <option value="">选择待完成子任务</option>
                        {pendingTaskOptions.map(
                          ({ assignment: item, task }) => (
                            <option
                              key={`${item.id}-${task.id}`}
                              value={`${item.id}::${task.id}`}
                            >
                              {item.title} · {task.title}
                            </option>
                          ),
                        )}
                      </select>
                    </div>
                  ) : (
                    <>
                      <ul className="mt-4 space-y-2.5">
                        {todayBlocks.map(({ assignment: item, block }) => {
                          const colors =
                            assignmentColorsById.get(item.id) ??
                            assignmentColors(0);
                          const task = item.subtasks.find(
                            (candidate) => candidate.id === block.subtaskId,
                          );
                          return (
                            <li
                              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border px-4 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]"
                              data-today-project-color={item.id}
                              key={`${item.id}-${block.id}`}
                              style={{
                                backgroundColor: colors.background,
                                borderColor: colors.border,
                              }}
                            >
                              <span className="min-w-0">
                                <span className="block truncate font-semibold text-slate-800">
                                  {task?.title ?? "任务"}
                                </span>
                                <span
                                  className="flex items-center gap-1.5 truncate text-sm font-medium"
                                  style={{ color: colors.text }}
                                >
                                  <span
                                    aria-hidden="true"
                                    className="size-1.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: colors.dot }}
                                  />
                                  <span className="truncate">{item.title}</span>
                                </span>
                              </span>
                              <span
                                className="text-sm font-semibold"
                                style={{ color: colors.text }}
                              >
                                已专注 {task?.actualMinutes ?? 0} 分钟
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                      {todayBlocks.length === 0 ? (
                        <p className="mt-5 text-slate-500">
                          今天还没有安排任务。
                        </p>
                      ) : null}
                      <div className="mt-6 border-t border-slate-100 pt-5">
                        <div className="flex items-center justify-between gap-4 text-sm font-semibold">
                          <span className="text-slate-600">今日任务进度</span>
                          <span className="text-violet-700">
                            {todayProgress}%
                          </span>
                        </div>
                        <div
                          aria-label="今日任务进度"
                          aria-valuemax={100}
                          aria-valuemin={0}
                          aria-valuenow={todayProgress}
                          className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100"
                          role="progressbar"
                        >
                          <div
                            className="h-full rounded-full bg-[#5b55df] transition-[width]"
                            style={{ width: `${todayProgress}%` }}
                          />
                        </div>
                      </div>
                    </>
                  )}
                </section>
              ) : (
                <button
                  aria-controls="today-plan-panel"
                  aria-expanded="false"
                  aria-label="展开今日计划"
                  className="luxury-surface ambient-float ml-auto flex w-auto cursor-grab touch-none items-center gap-4 rounded-[1.35rem] border border-violet-200/70 p-2.5 text-left shadow-[0_24px_70px_rgba(70,54,145,0.25)] transition hover:-translate-y-1 hover:border-violet-300 hover:shadow-[0_32px_80px_rgba(70,54,145,0.32)] focus:ring-4 focus:ring-violet-500/20 focus:outline-none active:cursor-grabbing sm:min-w-80 sm:rounded-[1.6rem] sm:p-5"
                  onClick={openTodayPlan}
                  onPointerCancel={endTodayPlanDrag}
                  onPointerDown={beginTodayPlanDrag}
                  onPointerMove={moveTodayPlan}
                  onPointerUp={endTodayPlanDrag}
                  type="button"
                >
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 via-[#5b55df] to-indigo-700 text-white shadow-[0_12px_28px_rgba(91,85,223,0.38),inset_0_1px_0_rgba(255,255,255,0.3)] sm:size-14 sm:rounded-2xl">
                    <svg
                      aria-hidden="true"
                      className="size-6"
                      fill="none"
                      viewBox="0 0 24 24"
                    >
                      <path
                        d="M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="1.8"
                      />
                    </svg>
                  </span>
                  <span className="hidden min-w-0 flex-1 sm:block">
                    <span className="block text-lg font-semibold text-slate-950">
                      今日计划
                    </span>
                    <span className="mt-0.5 block text-sm font-medium text-slate-500">
                      {todayBlocks.length} 项 · {todayProgress}%
                    </span>
                  </span>
                  <svg
                    aria-hidden="true"
                    className="hidden size-5 shrink-0 text-slate-400 sm:block"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <path
                      d="m9 7 5 5-5 5"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                    />
                  </svg>
                </button>
              )}
            </aside>
          </section>
        ) : null}

        {dashboardView === "tasks" ? (
          <section>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {assignments.map((item) => {
                const done = item.subtasks.filter(
                  (task) => task.status === "completed",
                ).length;
                const progress = item.subtasks.length
                  ? Math.round((done / item.subtasks.length) * 100)
                  : 0;
                const deadlineProgress = deadlineRemainingPercent(item);
                const selected = item.id === assignment.id;
                const colors =
                  assignmentColorsById.get(item.id) ?? assignmentColors(0);
                return (
                  <article
                    className={`premium-task-card hover-lift relative min-h-52 overflow-hidden rounded-[1.6rem] border backdrop-blur-2xl transition ${
                      selected
                        ? "border-indigo-300/80 bg-[linear-gradient(145deg,rgba(255,255,255,0.98),rgba(238,242,255,0.9))] shadow-[0_22px_55px_rgba(67,56,202,0.18),inset_0_1px_0_white]"
                        : "border-white/90 bg-[linear-gradient(145deg,rgba(255,255,255,0.94),rgba(245,247,255,0.8))] shadow-[0_1px_2px_rgba(31,41,79,0.05),0_18px_42px_rgba(53,51,112,0.1),inset_0_1px_0_white] hover:border-indigo-200"
                    }`}
                    key={item.id}
                    style={{
                      background: `radial-gradient(circle at 90% 0%, ${colors.background}, transparent 15rem), linear-gradient(145deg, rgba(255,255,255,0.97), ${colors.background})`,
                      borderColor: selected ? colors.dot : colors.border,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-1"
                      style={{ backgroundColor: colors.dot }}
                    />
                    <button
                      aria-pressed={selected}
                      className="flex min-h-52 w-full flex-col p-6 text-left focus:ring-4 focus:ring-violet-500/10 focus:outline-none focus:ring-inset"
                      onClick={() => selectAssignment(item.id, "tasks")}
                      type="button"
                    >
                      <span
                        className="pr-36 text-lg font-semibold"
                        style={{ color: colors.text }}
                      >
                        {item.title}
                      </span>
                      <span className="mt-auto block w-full pt-5">
                        <span className="mb-2 block text-sm font-medium text-slate-500">
                          剩余时间
                        </span>
                        <span className="flex w-full items-center gap-3">
                          <span
                            aria-label={`${item.title}截止倒计时`}
                            aria-valuemax={100}
                            aria-valuemin={0}
                            aria-valuenow={deadlineProgress}
                            className="flex h-1.5 flex-1 justify-end overflow-hidden rounded-full bg-slate-200/65 shadow-inner"
                            role="progressbar"
                          >
                            <span
                              className={`block h-full rounded-full transition-[width] ${
                                deadlineProgress <= 25
                                  ? "bg-gradient-to-r from-rose-500 to-orange-400"
                                  : "bg-gradient-to-r from-cyan-400 via-blue-500 to-violet-500"
                              }`}
                              style={{ width: `${deadlineProgress}%` }}
                            />
                          </span>
                          <span className="w-11 text-right text-sm font-semibold text-slate-500 tabular-nums">
                            {formatCompactDate(item.deadline)}
                          </span>
                        </span>
                      </span>
                      <span className="mt-3 block w-full">
                        <span className="mb-2 block text-sm font-medium text-slate-500">
                          任务进度
                        </span>
                        <span className="flex w-full items-center gap-3">
                          <span
                            aria-label={`${item.title}完成进度`}
                            aria-valuemax={100}
                            aria-valuemin={0}
                            aria-valuenow={progress}
                            className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200/70"
                            role="progressbar"
                          >
                            <span
                              className="block h-full rounded-full transition-[width]"
                              style={{
                                backgroundColor: colors.dot,
                                width: `${progress}%`,
                              }}
                            />
                          </span>
                          <span className="w-11 text-right text-sm font-semibold text-slate-500 tabular-nums">
                            {item.subtasks.length > 0
                              ? `${done}/${item.subtasks.length}`
                              : "待拆解"}
                          </span>
                        </span>
                      </span>
                    </button>
                  </article>
                );
              })}
              <button
                className="hover-lift flex min-h-52 items-center justify-center rounded-[1.6rem] border border-dashed border-violet-300/80 bg-white/60 p-5 font-semibold text-violet-700 shadow-[0_16px_40px_rgba(67,56,126,0.08),inset_0_1px_0_white] backdrop-blur-xl transition hover:bg-white/85 focus:ring-4 focus:ring-violet-500/10 focus:outline-none"
                onClick={openCreate}
                type="button"
              >
                ＋ 新建项目
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="mt-8 font-medium text-slate-500">
                {assignment.subtasks.length > 0
                  ? `总共已专注 ${totalFocusedMinutes} 分钟`
                  : "还没有任务拆解"}
              </p>
              <div className="mt-8 flex flex-wrap gap-2">
                <button
                  aria-controls="task-ai-panel"
                  aria-expanded={taskAdjustmentMode === "ai"}
                  className={
                    taskAdjustmentMode === "ai"
                      ? primaryButtonClassName
                      : secondaryButtonClassName
                  }
                  onClick={() =>
                    setTaskAdjustmentMode((mode) =>
                      mode === "ai" ? null : "ai",
                    )
                  }
                  type="button"
                >
                  {assignment.subtasks.length > 0
                    ? "AI任务调整"
                    : "开始 AI 拆解"}
                </button>
                <button
                  aria-controls="manual-task-editor"
                  aria-expanded={taskAdjustmentMode === "manual"}
                  className={
                    taskAdjustmentMode === "manual"
                      ? primaryButtonClassName
                      : secondaryButtonClassName
                  }
                  onClick={() =>
                    setTaskAdjustmentMode((mode) =>
                      mode === "manual" ? null : "manual",
                    )
                  }
                  type="button"
                >
                  手动任务调整
                </button>
              </div>
            </div>
            <div
              className={`mt-5 grid gap-5 ${
                taskAdjustmentMode === "ai"
                  ? "xl:grid-cols-[minmax(0,1fr)_minmax(24rem,0.78fr)]"
                  : ""
              }`}
            >
              <ul
                className={`${surfaceClassName} divide-y divide-slate-100 overflow-hidden ${
                  taskAdjustmentMode === "ai"
                    ? "xl:h-[42rem] xl:overflow-y-auto"
                    : ""
                }`}
                id={
                  taskAdjustmentMode === "manual"
                    ? "manual-task-editor"
                    : undefined
                }
              >
                {assignment.subtasks.length === 0 &&
                taskAdjustmentMode === "manual" ? (
                  <li className="flex min-h-72 flex-col items-center justify-center px-6 py-12 text-center sm:px-10">
                    <div className="flex size-12 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
                      <svg
                        aria-hidden="true"
                        className="size-6"
                        fill="none"
                        viewBox="0 0 24 24"
                      >
                        <path
                          d="M12 5v14M5 12h14"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeWidth="1.8"
                        />
                      </svg>
                    </div>
                    <h2 className="mt-5 text-xl font-semibold text-slate-950">
                      手动添加详细任务
                    </h2>
                    <button
                      className={`${primaryButtonClassName} mt-6`}
                      onClick={addManualSubtask}
                      type="button"
                    >
                      添加第一个详细任务
                    </button>
                  </li>
                ) : assignment.subtasks.length === 0 ? (
                  <li className="flex min-h-72 flex-col items-center justify-center px-6 py-12 text-center sm:px-10">
                    <div className="flex size-12 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
                      <svg
                        aria-hidden="true"
                        className="size-6"
                        fill="none"
                        viewBox="0 0 24 24"
                      >
                        <path
                          d="M8 7h8M8 12h5m-5 5h8M5 4h14v16H5z"
                          stroke="currentColor"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="1.8"
                        />
                      </svg>
                    </div>
                    <h2 className="mt-5 text-xl font-semibold text-slate-950">
                      任务拆解将在对话后生成
                    </h2>
                    <p className="mt-2 max-w-md leading-7 text-slate-500">
                      在右侧告诉 PacePal
                      项目成果、主要要求和已知进度。信息足够时会生成初步拆解，不足时会继续向你提问。
                    </p>
                  </li>
                ) : taskAdjustmentMode === "manual" ? (
                  assignment.subtasks.map((subtask, index) => (
                    <ManualSubtaskRow
                      canDelete={assignment.subtasks.length > 1}
                      index={index}
                      key={subtask.id}
                      onChange={(patch) =>
                        updateManualSubtask(subtask.id, patch)
                      }
                      onDelete={() => deleteManualSubtask(subtask.id)}
                      onDragEnd={() => {
                        draggedTaskIdRef.current = null;
                      }}
                      onDragStart={() => {
                        draggedTaskIdRef.current = subtask.id;
                      }}
                      onDrop={(sourceId) => {
                        const resolvedSourceId =
                          sourceId || draggedTaskIdRef.current;
                        draggedTaskIdRef.current = null;
                        if (resolvedSourceId) {
                          reorderManualSubtasks(resolvedSourceId, subtask.id);
                        }
                      }}
                      onToggleCompleted={() => toggleCompleted(subtask.id)}
                      subtask={subtask}
                    />
                  ))
                ) : (
                  assignment.subtasks.map((subtask) => (
                    <li
                      className="flex items-start gap-4 px-5 py-4 sm:px-6"
                      key={subtask.id}
                    >
                      <input
                        aria-label={`完成 ${subtask.title}`}
                        checked={subtask.status === "completed"}
                        className="mt-0.5 size-5 rounded border-slate-300 accent-violet-600"
                        onChange={() => toggleCompleted(subtask.id)}
                        type="checkbox"
                      />
                      <div className="min-w-0 flex-1">
                        <button
                          aria-label={`打开 ${subtask.title} 手帐`}
                          className="group w-full rounded-xl px-2 py-1.5 text-left transition hover:bg-indigo-50/80 focus:ring-4 focus:ring-violet-500/10 focus:outline-none"
                          onClick={() =>
                            focusScheduledSubtask(assignment.id, subtask.id)
                          }
                          type="button"
                        >
                          <span
                            className={`font-semibold transition group-hover:text-violet-800 ${
                              subtask.status === "completed"
                                ? "text-slate-400 line-through"
                                : "text-slate-900"
                            }`}
                          >
                            {subtask.title}
                          </span>
                          <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-sm font-medium text-slate-500">
                            <span>{statusLabels[subtask.status]}</span>
                            <span>已专注 {subtask.actualMinutes} 分钟</span>
                          </span>
                        </button>
                        {subtask.status === "blocked" ? (
                          <button
                            className={`${textButtonClassName} mt-2 -ml-2.5`}
                            onClick={() => splitBlockedTask(subtask.id)}
                            type="button"
                          >
                            拆小一步
                          </button>
                        ) : null}
                      </div>
                    </li>
                  ))
                )}
                {taskAdjustmentMode === "manual" &&
                assignment.subtasks.length > 0 ? (
                  <li className="p-4 sm:p-5">
                    <button
                      className="flex min-h-12 w-full items-center justify-center rounded-xl border border-dashed border-violet-300 font-semibold text-violet-700 transition hover:bg-violet-50 focus:ring-4 focus:ring-violet-500/10 focus:outline-none"
                      onClick={addManualSubtask}
                      type="button"
                    >
                      ＋ 添加子任务
                    </button>
                  </li>
                ) : null}
              </ul>

              {taskAdjustmentMode === "ai" ? (
                <aside
                  aria-label="AI 对话调整"
                  className={`${surfaceClassName} flex min-h-[620px] flex-col overflow-hidden xl:h-[42rem] xl:min-h-0`}
                  id="task-ai-panel"
                >
                  <div className="flex items-center justify-between gap-4 border-b border-white/10 bg-[radial-gradient(circle_at_85%_0%,rgba(99,102,241,0.25),transparent_18rem),linear-gradient(135deg,#171a2d,#101326)] px-5 py-4 text-white sm:px-6">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 font-bold text-violet-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
                        AI
                      </div>
                      <div className="min-w-0">
                        <h2 className="font-semibold text-white">PacePal</h2>
                        <p className="truncate text-sm font-medium text-slate-400">
                          {assignment.title}
                        </p>
                      </div>
                    </div>
                    <button
                      className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white focus:ring-4 focus:ring-violet-400/20 focus:outline-none"
                      onClick={() => setTaskAdjustmentMode(null)}
                      type="button"
                    >
                      隐藏
                    </button>
                  </div>

                  <div
                    aria-live="polite"
                    className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-[radial-gradient(circle_at_top_right,rgba(199,210,254,0.24),transparent_22rem),linear-gradient(145deg,rgba(248,250,252,0.88),rgba(244,244,255,0.76))] px-5 py-6 sm:px-6"
                  >
                    {planningChatMessages.length === 0 ? (
                      <div className="max-w-[88%] rounded-2xl rounded-tl-md border border-slate-200 bg-white px-4 py-3 leading-7 text-slate-700 shadow-sm">
                        {assignment.subtasks.length === 0
                          ? "先告诉我这个项目需要交付什么、主要要求和你已经知道的信息。我会生成初步任务拆解；如果信息还不够，我会先问你一个关键问题。"
                          : "告诉我哪里需要调整，我会更新任务和后续安排。"}
                      </div>
                    ) : null}
                    {planningChatMessages.map((message) => (
                      <div
                        className={`flex ${
                          message.role === "user"
                            ? "justify-end"
                            : "justify-start"
                        }`}
                        key={message.id}
                      >
                        <div
                          className={`max-w-[88%] rounded-2xl px-4 py-3 leading-7 shadow-sm ${
                            message.role === "user"
                              ? "rounded-tr-md bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-[0_12px_28px_rgba(79,70,229,0.24),inset_0_1px_0_rgba(255,255,255,0.2)]"
                              : "rounded-tl-md border border-white/90 bg-white/[0.82] text-slate-700 shadow-[0_8px_22px_rgba(53,51,112,0.09),inset_0_1px_0_white] backdrop-blur-xl"
                          }`}
                        >
                          <p className="whitespace-pre-wrap">
                            {message.content}
                          </p>
                          {message.errorCode && message.retryForMessageId ? (
                            <button
                              className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 py-1 text-sm font-semibold text-violet-700 transition hover:bg-violet-50 focus:ring-4 focus:ring-violet-500/10 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                              disabled={chatBusy}
                              onClick={() => retryChatMessage(message)}
                              type="button"
                            >
                              <svg
                                aria-hidden="true"
                                className="size-4"
                                fill="none"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  d="M20 11a8.1 8.1 0 0 0-15.5-2M4 4v5h5m-5 4a8.1 8.1 0 0 0 15.5 2M20 20v-5h-5"
                                  stroke="currentColor"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth="2"
                                />
                              </svg>
                              重试
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                    {chatBusy ? (
                      <div className="max-w-[88%] rounded-2xl rounded-tl-md border border-slate-200 bg-white px-4 py-3 font-medium text-slate-500 shadow-sm">
                        正在分析进度与依赖…
                      </div>
                    ) : null}
                  </div>

                  <div className="border-t border-white/80 bg-white/75 p-4 backdrop-blur-2xl sm:p-5">
                    {assignment.subtasks.length > 0 ? (
                      <div className="mb-3 flex flex-wrap gap-2">
                        {[
                          "把当前任务拆小",
                          "检查并校准任务耗时",
                          "依据进度和阻塞优化计划",
                        ].map((prompt) => (
                          <button
                            className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-600 transition hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700 focus:ring-4 focus:ring-violet-500/10 focus:outline-none disabled:opacity-50"
                            disabled={chatBusy}
                            key={prompt}
                            onClick={() => void sendChatMessage(prompt)}
                            type="button"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <form
                      className="flex items-end gap-3"
                      onSubmit={submitChat}
                    >
                      <label className="sr-only" htmlFor="chat-message">
                        给 AI 助手的消息
                      </label>
                      <textarea
                        className="min-h-12 flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-base text-slate-950 transition outline-none focus:border-violet-500 focus:bg-white focus:ring-4 focus:ring-violet-500/10"
                        disabled={chatBusy}
                        id="chat-message"
                        onChange={(event) => setChatDraft(event.target.value)}
                        placeholder={
                          assignment.subtasks.length === 0
                            ? "说明项目要求、成果形式和已知信息"
                            : "输入你想调整的内容"
                        }
                        rows={1}
                        value={chatDraft}
                      />
                      <button
                        className={primaryButtonClassName}
                        disabled={chatBusy || !chatDraft.trim()}
                        type="submit"
                      >
                        发送
                      </button>
                    </form>
                  </div>
                </aside>
              ) : null}
            </div>
          </section>
        ) : null}

        {dashboardView === "schedule" ? (
          <CalendarMonthView
            assignments={assignments}
            onMoveSubtask={moveScheduledSubtask}
            onSelectSubtask={focusScheduledSubtask}
          />
        ) : null}
      </div>
    </WorkspaceFrame>
  );
}

function WorkspaceFrame({
  accountLabel,
  activeView,
  children,
  onAccount,
  onNavigate,
  syncLabel,
}: {
  accountLabel: string;
  activeView: DashboardView;
  children: React.ReactNode;
  onAccount: () => void;
  onNavigate: (view: DashboardView) => void;
  syncLabel: string;
}) {
  const navigation: Array<{ label: string; view: DashboardView }> = [
    { label: "任务", view: "tasks" },
    { label: "日历", view: "schedule" },
    { label: "手帐", view: "overview" },
  ];

  return (
    <div className="luxury-shell">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col overflow-hidden border-r border-white/10 bg-[radial-gradient(circle_at_20%_0%,rgba(99,102,241,0.3),transparent_18rem),linear-gradient(165deg,rgba(20,24,45,0.97),rgba(10,13,27,0.98))] px-4 py-6 shadow-[22px_0_70px_rgba(26,25,58,0.22),inset_-1px_0_0_rgba(255,255,255,0.06)] backdrop-blur-2xl lg:flex">
        <div className="flex items-center gap-3 px-2">
          <span className="flex size-10 items-center justify-center rounded-2xl border border-white/30 bg-gradient-to-br from-violet-500 via-[#5b55df] to-indigo-700 text-lg font-bold text-white shadow-[0_12px_28px_rgba(91,85,223,0.38),inset_0_1px_0_rgba(255,255,255,0.35)]">
            P
          </span>
          <span className="text-xl font-semibold tracking-[-0.03em] text-white">
            PacePal
          </span>
        </div>

        <nav aria-label="主要导航" className="mt-10 space-y-1">
          {navigation.map((item) => {
            const active = item.view === activeView;
            return (
              <button
                aria-current={active ? "page" : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left font-semibold transition focus:ring-4 focus:ring-violet-500/10 focus:outline-none ${
                  active
                    ? "border border-white/15 bg-white/[0.12] text-white shadow-[0_14px_32px_rgba(0,0,0,0.24),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl"
                    : "border border-transparent text-slate-300 hover:border-white/10 hover:bg-white/[0.08] hover:text-white"
                }`}
                key={item.view}
                onClick={() => onNavigate(item.view)}
                type="button"
              >
                <WorkspaceIcon view={item.view} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto space-y-2">
          <p className="px-3 text-xs font-semibold text-slate-500">
            {syncLabel}
          </p>
          <button
            className="flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left font-semibold text-slate-300 transition hover:border-white/10 hover:bg-white/[0.08] hover:text-white focus:ring-4 focus:ring-violet-400/20 focus:outline-none"
            onClick={onAccount}
            type="button"
          >
            <span className="flex size-8 items-center justify-center rounded-full border border-white/10 bg-white/10 text-sm font-bold text-white shadow-inner">
              {accountLabel.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 truncate">{accountLabel}</span>
          </button>
        </div>
      </aside>

      <div className="relative z-10 lg:pl-60">
        <header className="sticky top-0 z-20 border-b border-white/70 bg-white/72 shadow-[0_10px_30px_rgba(67,56,126,0.07)] backdrop-blur-2xl lg:hidden">
          <div className="flex h-16 items-center justify-between px-5">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-700 font-bold text-white shadow-[0_8px_20px_rgba(91,85,223,0.32)]">
                P
              </span>
              <span className="text-lg font-semibold tracking-[-0.03em] text-slate-950">
                PacePal
              </span>
            </div>
            <button
              className={textButtonClassName}
              onClick={onAccount}
              type="button"
            >
              {accountLabel}
            </button>
          </div>
          <nav
            aria-label="主要导航"
            className="flex gap-1 overflow-x-auto px-4 pb-3"
          >
            {navigation.map((item) => {
              const active = item.view === activeView;
              return (
                <button
                  aria-current={active ? "page" : undefined}
                  className={`shrink-0 rounded-lg px-3 py-2 text-sm font-semibold transition focus:ring-4 focus:ring-violet-500/10 focus:outline-none ${
                    active
                      ? "bg-gradient-to-r from-violet-100 to-indigo-50 text-violet-800 shadow-sm"
                      : "text-slate-500"
                  }`}
                  key={item.view}
                  onClick={() => onNavigate(item.view)}
                  type="button"
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </header>
        <main>{children}</main>
      </div>
    </div>
  );
}

function WorkspaceIcon({ view }: { view: DashboardView }) {
  if (view === "overview") {
    return (
      <svg
        aria-hidden="true"
        className="size-5"
        fill="none"
        viewBox="0 0 24 24"
      >
        <path
          d="M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5m-5-1 7-7m0 0v4m0-4h-4"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
        />
      </svg>
    );
  }
  if (view === "tasks") {
    return (
      <svg
        aria-hidden="true"
        className="size-5"
        fill="none"
        viewBox="0 0 24 24"
      >
        <path
          d="m4 7 2 2 3-4M12 7h8M4 15l2 2 3-4M12 15h8"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
        />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" className="size-5" fill="none" viewBox="0 0 24 24">
      <path
        d="M6 3v3M18 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function AppFrame({
  accountLabel,
  children,
  onAccount,
}: {
  accountLabel: string;
  children: React.ReactNode;
  onAccount: () => void;
}) {
  return (
    <div className="luxury-shell">
      <header className="sticky top-0 z-20 border-b border-white/70 bg-white/72 shadow-[0_10px_35px_rgba(67,56,126,0.07)] backdrop-blur-2xl">
        <div className="mx-auto flex h-[76px] max-w-6xl items-center justify-between px-5 sm:px-8">
          <span className="text-xl font-bold tracking-[-0.03em] text-slate-950">
            PacePal
          </span>
          <button
            className={textButtonClassName}
            onClick={onAccount}
            type="button"
          >
            {accountLabel}
          </button>
        </div>
      </header>
      <main className="px-5 sm:px-8">{children}</main>
    </div>
  );
}

function FormField({
  label,
  error,
  htmlFor,
  children,
}: {
  label: string;
  error?: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  const childId =
    htmlFor ??
    (typeof children === "object" && children && "props" in children
      ? (children.props as { id?: string }).id
      : undefined);

  return (
    <div>
      <label className="font-medium text-slate-800" htmlFor={childId}>
        {label}
      </label>
      {children}
      {error ? (
        <p className="mt-2 text-sm font-medium text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ManualSubtaskRow({
  canDelete,
  index,
  onChange,
  onDelete,
  onDragEnd,
  onDragStart,
  onDrop,
  onToggleCompleted,
  subtask,
}: {
  canDelete: boolean;
  index: number;
  onChange: (patch: Partial<Subtask>) => void;
  onDelete: () => void;
  onDragEnd: () => void;
  onDragStart: () => void;
  onDrop: (sourceId: string) => void;
  onToggleCompleted: () => void;
  subtask: Subtask;
}) {
  const [title, setTitle] = useState(subtask.title);

  function commitText(
    value: string,
    fallback: string,
    patch: (normalized: string) => Partial<Subtask>,
    setValue: (normalized: string) => void,
  ) {
    const normalized = value.trim() || fallback;
    setValue(normalized);
    if (normalized !== fallback) onChange(patch(normalized));
  }

  return (
    <li
      className="px-4 py-4 transition sm:px-5"
      data-testid={`manual-subtask-${subtask.id}`}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const sourceId = event.dataTransfer.getData("text/plain");
        onDrop(sourceId);
      }}
      onPointerUp={() => onDrop("")}
    >
      <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[auto_auto_minmax(0,1fr)_auto]">
        <button
          aria-label={`拖动 ${subtask.title}`}
          className="cursor-grab rounded-lg px-2 py-2 text-xl leading-none text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus:ring-4 focus:ring-violet-500/10 focus:outline-none active:cursor-grabbing"
          draggable
          onDragEnd={onDragEnd}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", subtask.id);
            onDragStart();
          }}
          onPointerDown={onDragStart}
          type="button"
        >
          ⠿
        </button>
        <input
          aria-label={`完成 ${subtask.title}`}
          checked={subtask.status === "completed"}
          className="size-5 shrink-0 rounded border-slate-300 accent-violet-600"
          onChange={onToggleCompleted}
          type="checkbox"
        />
        <label className="sr-only" htmlFor={`manual-title-${subtask.id}`}>
          任务名称 {index + 1}
        </label>
        <input
          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-950 transition outline-none focus:border-violet-500 focus:ring-4 focus:ring-violet-500/10"
          id={`manual-title-${subtask.id}`}
          onBlur={() =>
            commitText(
              title,
              subtask.title,
              (normalized) => ({ title: normalized }),
              setTitle,
            )
          }
          onChange={(event) => setTitle(event.target.value)}
          value={title}
        />
        <button
          aria-label={`删除 ${subtask.title}`}
          className={`${textButtonClassName} col-start-3 justify-self-start sm:col-start-auto`}
          disabled={!canDelete}
          onClick={onDelete}
          type="button"
        >
          删除
        </button>
      </div>
      <p className="mt-2 text-sm font-medium text-slate-400 sm:pl-12">
        {statusLabels[subtask.status]} · 已专注 {subtask.actualMinutes} 分钟
      </p>
    </li>
  );
}

function SubtaskEditor({
  subtask,
  onChange,
  onDone,
}: {
  subtask: Subtask;
  onChange: (patch: Partial<Subtask>) => void;
  onDone: () => void;
}) {
  return (
    <div className="space-y-4 rounded-xl border border-indigo-200 bg-white p-4 sm:p-5">
      <FormField label="任务名称">
        <input
          className={fieldClassName}
          id={`title-${subtask.id}`}
          value={subtask.title}
          onChange={(event) => onChange({ title: event.target.value })}
        />
      </FormField>
      <div className="flex justify-end">
        <button
          className={secondaryButtonClassName}
          onClick={onDone}
          type="button"
        >
          完成编辑
        </button>
      </div>
    </div>
  );
}
