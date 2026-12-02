"use client";

import { useMemo, useState } from "react";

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
  onAddCapture: (content: string) => void;
  onAddActionStep: (content: string) => void;
  onBack: () => void;
  onComplete: () => void;
  onIntentionChange: (value: string) => void;
  onNotesChange: (value: string) => void;
  onNext: (() => void) | null;
  onPrevious: (() => void) | null;
  onRemoveCapture: (id: string) => void;
  onRemoveActionStep: (id: string) => void;
  onReopen: () => void;
  onSplitBlocked: () => void;
  onToggleTimer: () => void;
  onToggleActionStep: (id: string) => void;
  pageCount: number;
  pageIndex: number;
  task: Subtask;
};

const primaryButtonClassName =
  "inline-flex min-h-12 items-center justify-center rounded-2xl border border-violet-400/20 bg-gradient-to-br from-violet-600 via-[#6258d9] to-indigo-600 px-7 py-3 font-semibold text-white shadow-[0_12px_26px_rgba(91,85,223,0.26),inset_0_1px_0_rgba(255,255,255,0.25)] transition hover:-translate-y-0.5 hover:shadow-[0_17px_32px_rgba(91,85,223,0.34)] focus:ring-4 focus:ring-violet-500/20 focus:outline-none";
const secondaryButtonClassName =
  "inline-flex min-h-12 items-center justify-center rounded-2xl border border-indigo-200/80 bg-white/85 px-6 py-3 font-semibold text-slate-700 shadow-[0_7px_18px_rgba(67,56,126,0.08),inset_0_1px_0_white] transition hover:-translate-y-0.5 hover:border-violet-300 hover:text-violet-800 focus:ring-4 focus:ring-violet-500/15 focus:outline-none";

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
    <li className="group flex items-start gap-3 rounded-xl border border-transparent px-2 py-2 transition hover:border-indigo-100 hover:bg-white/55">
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

function formatClockTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
  }).format(new Date(value));
}

function formatDuration(seconds: number) {
  if (seconds < 60) return "不到 1 分钟";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
}

export function FocusJournal({
  assignmentTitle,
  elapsedSeconds,
  isRunning,
  journal,
  onAddCapture,
  onAddActionStep,
  onBack,
  onComplete,
  onIntentionChange,
  onNotesChange,
  onNext,
  onPrevious,
  onRemoveCapture,
  onRemoveActionStep,
  onReopen,
  onSplitBlocked,
  onToggleTimer,
  onToggleActionStep,
  pageCount,
  pageIndex,
  task,
}: FocusJournalProps) {
  const [captureDraft, setCaptureDraft] = useState("");
  const [actionDraft, setActionDraft] = useState("");
  const recentSessions = useMemo(
    () => [...journal.sessions].reverse().slice(0, 3),
    [journal.sessions],
  );
  const completed = task.status === "completed";
  const blocked = task.status === "blocked";
  const timerAction = isRunning
    ? "结束"
    : elapsedSeconds > 0 || task.status === "paused"
      ? "继续"
      : "开始";

  function submitCapture() {
    const content = captureDraft.trim();
    if (!content) return;
    onAddCapture(content);
    setCaptureDraft("");
  }

  function submitActionStep() {
    const content = actionDraft.trim();
    if (!content) return;
    onAddActionStep(content);
    setActionDraft("");
  }

  return (
    <section
      className="focus-journal-grid focus-page-turn relative grid overflow-hidden rounded-[2rem] border border-indigo-200/70 bg-gradient-to-br from-[#332d75] via-[#5046a8] to-[#4757b8] shadow-[0_30px_80px_rgba(52,46,117,0.26)] lg:grid-cols-2"
      data-testid="focus-mode"
    >
      <button
        className="absolute top-5 left-5 z-20 rounded-full border border-indigo-200/80 bg-white/80 px-3 py-1.5 text-sm font-semibold text-slate-600 shadow-sm backdrop-blur transition hover:bg-white hover:text-violet-800 focus:ring-4 focus:ring-violet-500/15 focus:outline-none"
        onClick={onBack}
        type="button"
      >
        ← 日历
      </button>

      <nav
        aria-label="子任务翻页"
        className="absolute top-5 right-5 z-20 flex items-center gap-1 rounded-full border border-indigo-200/80 bg-white/80 p-1 shadow-sm backdrop-blur"
      >
        <button
          aria-label="上一页子任务"
          className="flex size-8 items-center justify-center rounded-full font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-25"
          disabled={!onPrevious}
          onClick={() => onPrevious?.()}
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
          disabled={!onNext}
          onClick={() => onNext?.()}
          type="button"
        >
          ›
        </button>
      </nav>

      <article className="focus-journal-page focus-journal-page-left flex min-h-[44rem] flex-col px-7 pt-20 pb-8 sm:px-10 lg:min-h-[46rem] lg:px-12 lg:pt-20 lg:pb-10">
        <div className="flex items-start justify-between gap-4">
          <p className="max-w-[75%] text-lg font-semibold text-violet-800">
            {assignmentTitle}
          </p>
          {completed ? (
            <span className="focus-complete-stamp" aria-label="已完成">
              完成
            </span>
          ) : null}
        </div>

        <h2 className="mt-9 max-w-xl font-serif text-4xl leading-[1.12] font-semibold tracking-[-0.045em] text-slate-950 sm:text-5xl">
          {task.title}
        </h2>

        <label className="mt-9 block">
          <span className="font-semibold text-slate-800">本轮落点</span>
          <input
            aria-label="本轮落点"
            className="mt-2 w-full border-x-0 border-t-0 border-b-2 border-dashed border-indigo-300 bg-transparent px-0 py-2 text-lg text-slate-900 outline-none placeholder:text-slate-400 focus:border-violet-500 focus:ring-0"
            maxLength={500}
            onChange={(event) => onIntentionChange(event.target.value)}
            placeholder="这一轮准备推进到……"
            value={journal.intention}
          />
        </label>

        <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <section className="rounded-2xl border border-indigo-100 bg-white/65 p-5 shadow-[0_10px_24px_rgba(67,56,126,0.06)]">
            <h3 className="font-semibold text-slate-900">完成标准</h3>
            <p className="mt-3 leading-7 text-slate-700">
              {task.completionCriteria}
            </p>
          </section>
          <section className="rounded-2xl border border-indigo-100 bg-white/65 p-5 shadow-[0_10px_24px_rgba(67,56,126,0.06)]">
            <h3 className="font-semibold text-slate-900">任务说明</h3>
            <p className="mt-3 leading-7 text-slate-700">{task.description}</p>
          </section>
        </div>

        <section className="mt-6 rounded-2xl border border-indigo-100 bg-indigo-50/45 p-4">
          <h3 className="font-semibold text-slate-900">行动步骤</h3>
          {journal.actionSteps.length > 0 ? (
            <ul className="mt-2 space-y-0.5">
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
            className="mt-2 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              submitActionStep();
            }}
          >
            <input
              aria-label="添加行动步骤"
              className="min-w-0 flex-1 border-x-0 border-t-0 border-b border-indigo-200 bg-transparent px-1 py-2 text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-500"
              maxLength={500}
              onChange={(event) => setActionDraft(event.target.value)}
              placeholder="写下下一步"
              value={actionDraft}
            />
            <button
              aria-label="添加行动步骤"
              className="rounded-xl px-3 font-semibold text-indigo-700 transition hover:bg-white focus:ring-4 focus:ring-indigo-500/10 focus:outline-none"
              type="submit"
            >
              添加
            </button>
          </form>
        </section>

        <div className="mt-auto flex flex-wrap items-center gap-3 pt-10">
          {completed ? (
            <button
              className={primaryButtonClassName}
              onClick={onReopen}
              type="button"
            >
              恢复未完成
            </button>
          ) : blocked ? (
            <button
              className={primaryButtonClassName}
              onClick={onSplitBlocked}
              type="button"
            >
              拆小一步
            </button>
          ) : (
            <>
              <button
                className={primaryButtonClassName}
                onClick={onToggleTimer}
                type="button"
              >
                {timerAction}
              </button>
              <button
                className={secondaryButtonClassName}
                onClick={onComplete}
                type="button"
              >
                完成
              </button>
            </>
          )}
        </div>
      </article>

      <article className="focus-journal-page focus-journal-page-right flex min-h-[44rem] flex-col gap-5 px-7 pt-20 pb-8 sm:px-10 lg:min-h-[46rem] lg:px-12 lg:pt-20 lg:pb-10">
        <section className="rounded-[1.65rem] border border-[#3d354f]/20 bg-[radial-gradient(circle_at_top_right,rgba(198,181,235,0.22),transparent_16rem),linear-gradient(145deg,#302c3d,#1e1c28)] p-5 text-white shadow-[0_18px_38px_rgba(48,39,65,0.2),inset_0_1px_0_rgba(255,255,255,0.08)] sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <span className="font-semibold text-white">
              {completed ? "已完成" : isRunning ? "专注中" : "正计时"}
            </span>
            {task.actualMinutes > 0 ? (
              <span className="text-sm font-medium text-indigo-200">
                累计 {task.actualMinutes} 分钟
              </span>
            ) : null}
          </div>
          <FlipCountdown
            compact
            elapsedSeconds={elapsedSeconds}
            isRunning={isRunning}
          />
        </section>

        <label className="focus-sticky-note flex min-h-64 flex-1 flex-col rounded-[1.5rem] p-5 sm:p-6">
          <span className="font-serif text-xl font-semibold text-slate-900">
            随手记
          </span>
          <textarea
            aria-label="随手记"
            className="mt-3 min-h-44 flex-1 resize-none bg-transparent text-base leading-8 text-slate-800 outline-none placeholder:text-slate-400"
            maxLength={20000}
            onChange={(event) => onNotesChange(event.target.value)}
            placeholder="记下想法、进展或下一步"
            value={journal.notes}
          />
        </label>

        <section className="rounded-[1.4rem] border border-indigo-100 bg-indigo-50/55 p-4 shadow-[0_10px_24px_rgba(67,56,126,0.06)] sm:p-5">
          <h3 className="font-semibold text-slate-900">稍后处理</h3>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              submitCapture();
            }}
          >
            <input
              aria-label="添加稍后处理"
              className="min-w-0 flex-1 rounded-xl border border-indigo-100 bg-white/80 px-3 py-2.5 text-slate-900 outline-none placeholder:text-slate-400 focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10"
              maxLength={1000}
              onChange={(event) => setCaptureDraft(event.target.value)}
              placeholder="先记下来，不离开当前任务"
              value={captureDraft}
            />
            <button
              aria-label="添加"
              className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-xl font-semibold text-white transition hover:bg-violet-700 focus:ring-4 focus:ring-violet-500/20 focus:outline-none"
              type="submit"
            >
              +
            </button>
          </form>
          {journal.captures.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {journal.captures.map((capture) => (
                <li
                  className="flex items-start gap-2 rounded-xl bg-white/70 px-3 py-2.5 text-slate-700"
                  key={capture.id}
                >
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-violet-500" />
                  <span className="min-w-0 flex-1 leading-6 break-words">
                    {capture.content}
                  </span>
                  <button
                    aria-label={`删除稍后处理：${capture.content}`}
                    className="rounded-lg px-1.5 text-slate-400 transition hover:bg-white hover:text-slate-800 focus:ring-2 focus:ring-violet-500/20 focus:outline-none"
                    onClick={() => onRemoveCapture(capture.id)}
                    type="button"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        {recentSessions.length > 0 ? (
          <section className="px-1">
            <h3 className="font-semibold text-slate-800">专注记录</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {recentSessions.map((session) => (
                <span
                  className="rounded-full border border-indigo-100 bg-white/70 px-3 py-1.5 text-sm font-medium text-slate-600"
                  key={session.id}
                >
                  {formatClockTime(session.startedAt)}–
                  {formatClockTime(session.endedAt)} ·{" "}
                  {formatDuration(session.durationSeconds)}
                </span>
              ))}
            </div>
          </section>
        ) : null}
      </article>
    </section>
  );
}
