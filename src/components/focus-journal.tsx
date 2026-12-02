"use client";

import { useEffect, useRef, useState } from "react";

import { FlipCountdown } from "@/components/flip-countdown";
import type {
  FocusActionStep,
  FocusJournal as FocusJournalData,
  Subtask,
} from "@/features/pacepal/model";

type FocusJournalProps = {
  assignmentTitle: string;
  elapsedSeconds: number;
  isRunning: boolean;
  journal: FocusJournalData;
  onAddActionStep: (content: string) => void;
  onBack: () => void;
  onNext: (() => void) | null;
  onNotesChange: (value: string) => void;
  onPrevious: (() => void) | null;
  onRemoveActionStep: (id: string) => void;
  onToggleTimer: () => void;
  onToggleActionStep: (id: string) => void;
  pageCount: number;
  pageIndex: number;
  task: Subtask;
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
  assignmentTitle,
  elapsedSeconds,
  isRunning,
  journal,
  onAddActionStep,
  onBack,
  onNext,
  onNotesChange,
  onPrevious,
  onRemoveActionStep,
  onToggleTimer,
  onToggleActionStep,
  pageCount,
  pageIndex,
  task,
}: FocusJournalProps) {
  const [actionDraftState, setActionDraftState] = useState({
    taskId: task.id,
    value: "",
  });
  const [turning, setTurning] = useState<TurnDirection | null>(null);
  const turnTimersRef = useRef<number[]>([]);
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
        <p className="max-w-[75%] text-sm font-semibold tracking-[0.08em] text-violet-700 uppercase">
          {assignmentTitle}
        </p>
        <div className="mt-8 flex items-start justify-between gap-5">
          <div>
            <p className="text-sm font-semibold text-slate-400">本页子任务</p>
            <h2 className="mt-2 max-w-xl font-serif text-4xl leading-[1.14] font-semibold tracking-[-0.045em] text-slate-950 sm:text-5xl">
              {task.title}
            </h2>
          </div>
          {completed ? (
            <span className="focus-complete-stamp shrink-0" aria-label="已完成">
              完成
            </span>
          ) : null}
        </div>

        <section className="mt-10 flex min-h-0 flex-1 flex-col rounded-[1.6rem] border border-indigo-100 bg-indigo-50/50 p-5 shadow-[0_12px_30px_rgba(67,56,126,0.07)] sm:p-6">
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
            <ul className="mt-4 space-y-1">
              {journal.actionSteps.map((step) => (
                <ActionStep
                  key={step.id}
                  onRemove={() => onRemoveActionStep(step.id)}
                  onToggle={() => onToggleActionStep(step.id)}
                  step={step}
                />
              ))}
            </ul>
          ) : (
            <p className="mt-5 leading-7 text-slate-400">
              把下一步写得足够小，开始会更轻松。
            </p>
          )}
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

      <article className="focus-journal-page focus-journal-page-right flex min-h-[42rem] flex-col gap-6 px-7 pt-20 pb-9 sm:px-10 lg:min-h-[44rem] lg:px-12 lg:pt-20">
        <section className="rounded-[1.65rem] border border-[#3d354f]/20 bg-[radial-gradient(circle_at_top_right,rgba(198,181,235,0.22),transparent_16rem),linear-gradient(145deg,#302c3d,#1e1c28)] p-5 text-white shadow-[0_18px_38px_rgba(48,39,65,0.2),inset_0_1px_0_rgba(255,255,255,0.08)] sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <p className="font-serif text-xl font-semibold text-white">
                倒计时
              </p>
              <p className="mt-1 text-sm font-medium text-indigo-200">
                {completed ? "子任务已完成" : isRunning ? "计时中" : "准备开始"}
              </p>
            </div>
            <button
              className="rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-45"
              disabled={completed}
              onClick={onToggleTimer}
              type="button"
            >
              {completed ? "已完成" : timerAction}
            </button>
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

        <label className="focus-sticky-note flex min-h-0 flex-1 flex-col rounded-[1.5rem] p-5 sm:p-6">
          <span className="font-serif text-2xl font-semibold text-slate-900">
            随手记
          </span>
          <span className="mt-1 text-sm font-medium text-slate-500">
            记录想法、进展，或请 AI 帮你整理润色
          </span>
          <textarea
            aria-label="随手记"
            className="mt-4 min-h-72 flex-1 resize-none bg-transparent text-base leading-8 text-slate-800 outline-none placeholder:text-slate-400"
            maxLength={20000}
            onChange={(event) => onNotesChange(event.target.value)}
            placeholder="现在想到什么，就写下什么……"
            value={journal.notes}
          />
        </label>
      </article>
    </section>
  );
}
