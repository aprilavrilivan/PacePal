"use client";

import { useMemo, useState } from "react";

import { FlipCountdown } from "@/components/flip-countdown";
import type {
  FocusJournal as FocusJournalData,
  Subtask,
} from "@/features/pacepal/model";

type FocusJournalProps = {
  assignmentTitle: string;
  elapsedSeconds: number;
  isRunning: boolean;
  journal: FocusJournalData;
  onAddCapture: (content: string) => void;
  onBack: () => void;
  onComplete: () => void;
  onIntentionChange: (value: string) => void;
  onNotesChange: (value: string) => void;
  onRemoveCapture: (id: string) => void;
  onReopen: () => void;
  onSplitBlocked: () => void;
  onToggleTimer: () => void;
  task: Subtask;
};

const primaryButtonClassName =
  "inline-flex min-h-12 items-center justify-center rounded-2xl border border-violet-400/20 bg-gradient-to-br from-violet-600 via-[#6258d9] to-indigo-600 px-7 py-3 font-semibold text-white shadow-[0_12px_26px_rgba(91,85,223,0.26),inset_0_1px_0_rgba(255,255,255,0.25)] transition hover:-translate-y-0.5 hover:shadow-[0_17px_32px_rgba(91,85,223,0.34)] focus:ring-4 focus:ring-violet-500/20 focus:outline-none";
const secondaryButtonClassName =
  "inline-flex min-h-12 items-center justify-center rounded-2xl border border-[#d7ccbc] bg-[#fffdf8]/90 px-6 py-3 font-semibold text-slate-700 shadow-[0_7px_18px_rgba(77,63,48,0.08),inset_0_1px_0_white] transition hover:-translate-y-0.5 hover:border-violet-300 hover:text-violet-800 focus:ring-4 focus:ring-violet-500/15 focus:outline-none";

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
  onBack,
  onComplete,
  onIntentionChange,
  onNotesChange,
  onRemoveCapture,
  onReopen,
  onSplitBlocked,
  onToggleTimer,
  task,
}: FocusJournalProps) {
  const [captureDraft, setCaptureDraft] = useState("");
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

  return (
    <section
      className="focus-journal-grid relative grid overflow-hidden rounded-[2rem] border border-[#d9cebe] bg-[#6f648e] shadow-[0_30px_80px_rgba(61,48,92,0.22)] lg:grid-cols-2"
      data-testid="focus-mode"
    >
      <button
        className="absolute top-5 right-5 z-20 rounded-full border border-[#d9cebe] bg-[#fffdf8]/85 px-3 py-1.5 text-sm font-semibold text-slate-600 shadow-sm backdrop-blur transition hover:bg-white hover:text-violet-800 focus:ring-4 focus:ring-violet-500/15 focus:outline-none lg:right-auto lg:left-5"
        onClick={onBack}
        type="button"
      >
        ← 日历
      </button>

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
            className="mt-2 w-full border-x-0 border-t-0 border-b-2 border-dashed border-[#b7a98f] bg-transparent px-0 py-2 text-lg text-slate-900 outline-none placeholder:text-slate-400 focus:border-violet-500 focus:ring-0"
            maxLength={500}
            onChange={(event) => onIntentionChange(event.target.value)}
            placeholder="这一轮准备推进到……"
            value={journal.intention}
          />
        </label>

        <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <section className="rounded-2xl border border-[#ddd2c1] bg-[#fffdf8]/70 p-5 shadow-[0_10px_24px_rgba(80,65,45,0.06)]">
            <h3 className="font-semibold text-slate-900">完成标准</h3>
            <p className="mt-3 leading-7 text-slate-700">
              {task.completionCriteria}
            </p>
          </section>
          <section className="rounded-2xl border border-[#ddd2c1] bg-[#fffdf8]/70 p-5 shadow-[0_10px_24px_rgba(80,65,45,0.06)]">
            <h3 className="font-semibold text-slate-900">任务说明</h3>
            <p className="mt-3 leading-7 text-slate-700">{task.description}</p>
          </section>
        </div>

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

      <article className="focus-journal-page focus-journal-page-right flex min-h-[44rem] flex-col gap-5 px-7 pt-8 pb-8 sm:px-10 lg:min-h-[46rem] lg:px-12 lg:pt-10 lg:pb-10">
        <section className="rounded-[1.65rem] border border-[#3d354f]/20 bg-[radial-gradient(circle_at_top_right,rgba(198,181,235,0.22),transparent_16rem),linear-gradient(145deg,#302c3d,#1e1c28)] p-5 text-white shadow-[0_18px_38px_rgba(48,39,65,0.2),inset_0_1px_0_rgba(255,255,255,0.08)] sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <span className="font-semibold text-[#fffaf0]">
              {completed ? "已完成" : isRunning ? "专注中" : "正计时"}
            </span>
            {task.actualMinutes > 0 ? (
              <span className="text-sm font-medium text-[#d8cee8]">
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

        <section className="rounded-[1.4rem] border border-[#d8cdbd] bg-[#f4eee2]/75 p-4 shadow-[0_10px_24px_rgba(80,65,45,0.06)] sm:p-5">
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
              className="min-w-0 flex-1 rounded-xl border border-[#d8cdbd] bg-[#fffdf8]/85 px-3 py-2.5 text-slate-900 outline-none placeholder:text-slate-400 focus:border-violet-400 focus:ring-4 focus:ring-violet-500/10"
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
                  className="flex items-start gap-2 rounded-xl bg-[#fffdf8]/75 px-3 py-2.5 text-slate-700"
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
                  className="rounded-full border border-[#d8cdbd] bg-[#fffdf8]/75 px-3 py-1.5 text-sm font-medium text-slate-600"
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
