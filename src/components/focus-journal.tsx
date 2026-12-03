"use client";

import { useEffect, useRef, useState } from "react";

import { FlipCountdown } from "@/components/flip-countdown";
import type {
  FocusActionStep,
  FocusJournal as FocusJournalData,
  Subtask,
} from "@/features/pacepal/model";

type FocusJournalProps = {
  assignmentId: string;
  assignmentOptions: Array<{ id: string; title: string }>;
  assignmentTitle: string;
  elapsedSeconds: number;
  isRunning: boolean;
  journal: FocusJournalData;
  onAddActionStep: (content: string) => void;
  onBack: () => void;
  onComplete: () => void;
  onNext: (() => void) | null;
  onNotesChange: (value: string) => void;
  onPrevious: (() => void) | null;
  onRemoveActionStep: (id: string) => void;
  onReopen: () => void;
  onSelectAssignment: (assignmentId: string) => void;
  onSelectTask: (subtaskId: string) => void;
  onToggleTimer: () => void;
  onToggleActionStep: (id: string) => void;
  pageCount: number;
  pageIndex: number;
  task: Subtask;
  taskOptions: Array<{
    id: string;
    status: Subtask["status"];
    title: string;
  }>;
};

type TurnDirection = "next" | "previous";

function ActionStep({
  onRemove,
  onToggle,
  step,
}: {
  onRemove: () => void;
  onToggle: () => void;
  step: FocusActionStep;
}) {
  return (
    <li className="group flex items-start gap-3 rounded-xl border border-transparent px-2 py-2.5 transition hover:border-indigo-100 hover:bg-white/65">
      <button
        aria-label={`${step.completed ? "取消完成" : "完成"}行动：${step.content}`}
        className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border text-xs font-bold transition ${
          step.completed
            ? "border-indigo-500 bg-indigo-500 text-white"
            : "border-indigo-300 bg-white/80 text-transparent hover:text-indigo-400"
        }`}
        onClick={onToggle}
        type="button"
      >
        ✓
      </button>
      <span
        className={`min-w-0 flex-1 leading-6 ${
          step.completed ? "text-slate-400 line-through" : "text-slate-700"
        }`}
      >
        {step.content}
      </span>
      <button
        aria-label={`删除行动：${step.content}`}
        className="rounded-lg px-1.5 text-slate-300 opacity-0 transition group-hover:opacity-100 hover:bg-white hover:text-slate-700 focus:opacity-100 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
        onClick={onRemove}
        type="button"
      >
        ×
      </button>
    </li>
  );
}

export function FocusJournal({
  assignmentId,
  assignmentOptions,
  assignmentTitle,
  elapsedSeconds,
  isRunning,
  journal,
  onAddActionStep,
  onBack,
  onComplete,
  onNext,
  onNotesChange,
  onPrevious,
  onRemoveActionStep,
  onReopen,
  onSelectAssignment,
  onSelectTask,
  onToggleTimer,
  onToggleActionStep,
  pageCount,
  pageIndex,
  task,
  taskOptions,
}: FocusJournalProps) {
  const [actionDraftState, setActionDraftState] = useState({
    taskId: task.id,
    value: "",
  });
  const [turning, setTurning] = useState<TurnDirection | null>(null);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [taskMenuOpen, setTaskMenuOpen] = useState(false);
  const turnTimersRef = useRef<number[]>([]);
  const projectMenuRef = useRef<HTMLDivElement | null>(null);
  const taskMenuRef = useRef<HTMLDivElement | null>(null);
  const completed = task.status === "completed";
  const actionDraft =
    actionDraftState.taskId === task.id ? actionDraftState.value : "";
  const timerAction = isRunning
    ? "暂停"
    : elapsedSeconds > 0 || task.status === "paused"
      ? "继续"
      : "开始";

  useEffect(
    () => () => {
      for (const timer of turnTimersRef.current) window.clearTimeout(timer);
    },
    [],
  );

  useEffect(() => {
    function closeMenus(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (
        projectMenuRef.current &&
        !projectMenuRef.current.contains(event.target)
      )
        setProjectMenuOpen(false);
      if (taskMenuRef.current && !taskMenuRef.current.contains(event.target))
        setTaskMenuOpen(false);
    }

    document.addEventListener("pointerdown", closeMenus);
    return () => document.removeEventListener("pointerdown", closeMenus);
  }, []);

  function submitActionStep() {
    const content = actionDraft.trim();
    if (!content) return;
    onAddActionStep(content);
    setActionDraftState({ taskId: task.id, value: "" });
  }

  function turnPage(direction: TurnDirection, navigate: (() => void) | null) {
    if (!navigate || turning) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      navigate();
      return;
    }

    setTurning(direction);
    turnTimersRef.current = [
      window.setTimeout(navigate, 400),
      window.setTimeout(() => {
        setTurning(null);
        turnTimersRef.current = [];
      }, 820),
    ];
  }

  return (
    <section
      className={`focus-journal-grid relative grid overflow-hidden rounded-[2rem] border border-indigo-200/70 bg-gradient-to-br from-[#332d75] via-[#5046a8] to-[#4757b8] shadow-[0_30px_80px_rgba(52,46,117,0.26)] lg:grid-cols-2 ${
        turning ? `focus-journal-turning-${turning}` : ""
      }`}
      data-testid="focus-mode"
    >
      <button
        className="absolute top-5 left-5 z-30 rounded-full border border-indigo-200/80 bg-white/85 px-3 py-1.5 text-sm font-semibold text-slate-600 shadow-sm backdrop-blur transition hover:bg-white hover:text-violet-800 focus:ring-4 focus:ring-violet-500/15 focus:outline-none"
        onClick={onBack}
        type="button"
      >
        ← 日历
      </button>

      <nav
        aria-label="子任务翻页"
        className="absolute top-5 right-5 z-30 flex items-center gap-1 rounded-full border border-indigo-200/80 bg-white/85 p-1 shadow-sm backdrop-blur"
      >
        <button
          aria-label="上一页子任务"
          className="flex size-8 items-center justify-center rounded-full font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-25"
          disabled={!onPrevious || Boolean(turning)}
          onClick={() => turnPage("previous", onPrevious)}
          type="button"
        >
          ‹
        </button>
        <span className="min-w-12 text-center text-sm font-semibold text-slate-500">
          {pageIndex + 1} / {pageCount}
        </span>
        <button
          aria-label="下一页子任务"
          className="flex size-8 items-center justify-center rounded-full font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-25"
          disabled={!onNext || Boolean(turning)}
          onClick={() => turnPage("next", onNext)}
          type="button"
        >
          ›
        </button>
      </nav>

      <article className="focus-journal-page focus-journal-page-left flex min-h-[42rem] flex-col px-7 pt-20 pb-9 sm:px-10 lg:min-h-[44rem] lg:px-12 lg:pt-20">
        <div className="relative z-40 max-w-[78%]" ref={projectMenuRef}>
          <button
            aria-expanded={projectMenuOpen}
            aria-haspopup="menu"
            aria-label={`切换大项目：${assignmentTitle}`}
            className="group flex max-w-full items-center gap-3 rounded-2xl border border-indigo-100/80 bg-white/75 px-4 py-3 text-left shadow-[0_8px_22px_rgba(67,56,126,0.08),inset_0_1px_0_white] backdrop-blur transition hover:-translate-y-0.5 hover:border-violet-300 hover:bg-white focus:ring-4 focus:ring-violet-500/15 focus:outline-none"
            onClick={() => setProjectMenuOpen((current) => !current)}
            type="button"
          >
            <span className="min-w-0 truncate font-serif text-xl font-semibold tracking-[-0.025em] text-violet-900 sm:text-2xl">
              {assignmentTitle}
            </span>
            <span className="shrink-0 rounded-lg bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-600 transition group-hover:bg-indigo-100">
              切换
            </span>
          </button>
          {projectMenuOpen ? (
            <div
              aria-label="选择大项目"
              className="absolute top-full left-0 mt-2 w-[min(24rem,calc(100vw-5rem))] overflow-hidden rounded-2xl border border-indigo-100 bg-white/95 p-2 shadow-[0_22px_55px_rgba(52,46,117,0.22),inset_0_1px_0_white] backdrop-blur-2xl"
              role="menu"
            >
              {assignmentOptions.map((option) => {
                const selected = option.id === assignmentId;
                return (
                  <button
                    aria-current={selected ? "true" : undefined}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left font-semibold transition focus:ring-4 focus:ring-violet-500/10 focus:outline-none ${
                      selected
                        ? "bg-gradient-to-r from-violet-100 to-indigo-50 text-violet-900"
                        : "text-slate-700 hover:bg-indigo-50 hover:text-violet-900"
                    }`}
                    key={option.id}
                    onClick={() => {
                      setProjectMenuOpen(false);
                      if (!selected) onSelectAssignment(option.id);
                    }}
                    role="menuitem"
                    type="button"
                  >
                    <span
                      aria-hidden="true"
                      className={`size-2.5 shrink-0 rounded-full ${
                        selected ? "bg-violet-600" : "bg-indigo-200"
                      }`}
                    />
                    <span className="min-w-0 truncate">{option.title}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="mt-7 flex items-start justify-between gap-5">
          <div className="flex min-w-0 flex-wrap items-start gap-2.5">
            <h2 className="max-w-xl font-serif text-3xl leading-[1.16] font-semibold tracking-[-0.04em] text-slate-950 sm:text-4xl">
              {task.title}
            </h2>
            <div className="relative z-50 mt-1" ref={taskMenuRef}>
              <button
                aria-expanded={taskMenuOpen}
                aria-haspopup="menu"
                aria-label={`切换子任务：${task.title}`}
                className="flex shrink-0 items-center gap-1 rounded-lg border border-indigo-200/80 bg-white/75 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 shadow-sm backdrop-blur transition hover:-translate-y-0.5 hover:border-violet-300 hover:bg-white focus:ring-4 focus:ring-violet-500/15 focus:outline-none"
                onClick={() => setTaskMenuOpen((current) => !current)}
                type="button"
              >
                切换
                <span aria-hidden="true" className="text-[10px]">
                  ▾
                </span>
              </button>
              {taskMenuOpen ? (
                <div
                  aria-label="选择子任务"
                  className="absolute top-full left-0 mt-2 w-[min(20rem,calc(100vw-5rem))] overflow-hidden rounded-2xl border border-indigo-100 bg-white/95 p-2 shadow-[0_22px_55px_rgba(52,46,117,0.22),inset_0_1px_0_white] backdrop-blur-2xl"
                  role="menu"
                >
                  {taskOptions.map((option, index) => {
                    const selected = option.id === task.id;
                    const optionCompleted = option.status === "completed";
                    return (
                      <button
                        aria-current={selected ? "true" : undefined}
                        aria-label={option.title}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left font-semibold transition focus:ring-4 focus:ring-violet-500/10 focus:outline-none ${
                          selected
                            ? "bg-gradient-to-r from-violet-100 to-indigo-50 text-violet-900"
                            : "text-slate-700 hover:bg-indigo-50 hover:text-violet-900"
                        }`}
                        key={option.id}
                        onClick={() => {
                          setTaskMenuOpen(false);
                          if (!selected) onSelectTask(option.id);
                        }}
                        role="menuitem"
                        type="button"
                      >
                        <span
                          aria-hidden="true"
                          className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            selected
                              ? "bg-violet-600 text-white"
                              : "bg-indigo-100 text-indigo-600"
                          }`}
                        >
                          {index + 1}
                        </span>
                        <span
                          className={`min-w-0 flex-1 truncate ${
                            optionCompleted ? "text-slate-400 line-through" : ""
                          }`}
                        >
                          {option.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
          {completed ? (
            <span className="focus-complete-stamp shrink-0" aria-label="已完成">
              完成
            </span>
          ) : null}
        </div>

        <label className="focus-sticky-note mt-8 flex min-h-0 flex-1 flex-col rounded-[1.5rem] p-5 sm:p-6">
          <span className="font-serif text-2xl font-semibold text-slate-900">
            随手记
          </span>
          <textarea
            aria-label="随手记"
            className="mt-3 min-h-80 flex-1 resize-none bg-transparent text-base leading-8 text-slate-800 outline-none placeholder:text-slate-400"
            maxLength={20000}
            onChange={(event) => onNotesChange(event.target.value)}
            placeholder="现在想到什么，就写下什么……"
            value={journal.notes}
          />
        </label>
      </article>

      <article className="focus-journal-page focus-journal-page-right flex min-h-[42rem] flex-col gap-6 px-7 pt-20 pb-9 sm:px-10 lg:min-h-[44rem] lg:px-12 lg:pt-20">
        <section className="rounded-[1.65rem] border border-[#3d354f]/20 bg-[radial-gradient(circle_at_top_right,rgba(198,181,235,0.22),transparent_16rem),linear-gradient(145deg,#302c3d,#1e1c28)] p-5 text-white shadow-[0_18px_38px_rgba(48,39,65,0.2),inset_0_1px_0_rgba(255,255,255,0.08)] sm:p-6">
          <div className="mb-4 flex items-center justify-end gap-3">
            <div className="flex items-center gap-2">
              {completed ? (
                <button
                  className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/20 focus:ring-4 focus:ring-white/15 focus:outline-none"
                  onClick={onReopen}
                  type="button"
                >
                  恢复未完成
                </button>
              ) : (
                <>
                  <button
                    className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/20 focus:ring-4 focus:ring-white/15 focus:outline-none"
                    onClick={onToggleTimer}
                    type="button"
                  >
                    {timerAction}
                  </button>
                  <button
                    className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-[#302c3d] shadow-sm transition hover:bg-indigo-50 focus:ring-4 focus:ring-white/20 focus:outline-none"
                    onClick={onComplete}
                    type="button"
                  >
                    完成
                  </button>
                </>
              )}
            </div>
          </div>
          <FlipCountdown
            compact
            elapsedSeconds={elapsedSeconds}
            isRunning={isRunning}
          />
          {task.actualMinutes > 0 ? (
            <p className="mt-3 text-right text-sm font-medium text-indigo-200">
              累计 {task.actualMinutes} 分钟
            </p>
          ) : null}
        </section>

        <section className="flex min-h-0 flex-1 flex-col rounded-[1.6rem] border border-indigo-100 bg-indigo-50/50 p-5 shadow-[0_12px_30px_rgba(67,56,126,0.07)] sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-serif text-2xl font-semibold text-slate-900">
              行动步骤
            </h3>
            <span className="text-sm font-medium text-slate-400">
              {journal.actionSteps.filter((step) => step.completed).length}/
              {journal.actionSteps.length}
            </span>
          </div>
          {journal.actionSteps.length > 0 ? (
            <ul className="mt-4 space-y-1 overflow-y-auto">
              {journal.actionSteps.map((step) => (
                <ActionStep
                  key={step.id}
                  onRemove={() => onRemoveActionStep(step.id)}
                  onToggle={() => onToggleActionStep(step.id)}
                  step={step}
                />
              ))}
            </ul>
          ) : null}
          <form
            className="mt-auto flex gap-2 pt-6"
            onSubmit={(event) => {
              event.preventDefault();
              submitActionStep();
            }}
          >
            <input
              aria-label="添加行动步骤"
              className="min-w-0 flex-1 rounded-xl border border-indigo-100 bg-white/80 px-3 py-2.5 text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10"
              maxLength={500}
              onChange={(event) =>
                setActionDraftState({
                  taskId: task.id,
                  value: event.target.value,
                })
              }
              placeholder="写下一个可以马上开始的动作"
              value={actionDraft}
            />
            <button
              aria-label="添加行动步骤"
              className="rounded-xl bg-indigo-600 px-4 font-semibold text-white shadow-sm transition hover:bg-violet-700 focus:ring-4 focus:ring-indigo-500/20 focus:outline-none"
              type="submit"
            >
              添加
            </button>
          </form>
        </section>
      </article>
    </section>
  );
}
