"use client";

import {
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";

import type {
  ChatMessage,
  FocusSuggestion,
  Subtask,
} from "@/features/pacepal/model";

type FocusAssistantProps = {
  assignmentTitle: string;
  busy: boolean;
  messages: ChatMessage[];
  onApplySuggestion: (messageId: string, suggestion: FocusSuggestion) => void;
  onRetry: (message: ChatMessage) => void;
  onSend: (message: string) => void;
  task: Subtask;
};

type Point = { left: number; top: number };
type Size = { height: number; width: number };
type DragState = {
  pointerId: number;
  startLeft: number;
  startTop: number;
  startX: number;
  startY: number;
};
type ResizeState = {
  pointerId: number;
  startHeight: number;
  startWidth: number;
  startX: number;
  startY: number;
};

const margin = 16;
const minimumSize = { height: 420, width: 320 };

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), maximum);
}

function suggestionCount(suggestion: FocusSuggestion) {
  return (
    Number(Boolean(suggestion.intention)) +
    suggestion.actionSteps.length +
    Number(Boolean(suggestion.notesAppend)) +
    suggestion.capturesToAdd.length
  );
}

export function FocusAssistant({
  assignmentTitle,
  busy,
  messages,
  onApplySuggestion,
  onRetry,
  onSend,
  task,
}: FocusAssistantProps) {
  const [draftState, setDraftState] = useState({ taskId: task.id, value: "" });
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<Point>({ left: 280, top: 120 });
  const [size, setSize] = useState<Size>({ height: 580, width: 410 });
  const panelRef = useRef<HTMLElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const resizeRef = useRef<ResizeState | null>(null);
  const sizeRef = useRef(size);
  const draft = draftState.taskId === task.id ? draftState.value : "";

  useEffect(() => {
    function fitToViewport() {
      const nextSize = {
        height: Math.min(
          sizeRef.current.height,
          Math.max(minimumSize.height, window.innerHeight - margin * 2),
        ),
        width: Math.min(
          sizeRef.current.width,
          Math.max(minimumSize.width, window.innerWidth - margin * 2),
        ),
      };
      const mobile = window.innerWidth < 640;
      if (mobile) {
        nextSize.width = window.innerWidth - margin * 2;
        nextSize.height = Math.min(560, window.innerHeight - margin * 2);
      }
      sizeRef.current = nextSize;
      setSize(nextSize);
      setPosition((current) => ({
        left: clamp(
          mobile ? margin : current.left,
          margin,
          Math.max(margin, window.innerWidth - nextSize.width - margin),
        ),
        top: clamp(
          current.top,
          margin,
          Math.max(margin, window.innerHeight - nextSize.height - margin),
        ),
      }));
    }

    fitToViewport();
    window.addEventListener("resize", fitToViewport);
    return () => window.removeEventListener("resize", fitToViewport);
  }, []);

  useEffect(() => {
    if (!open) return;
    messagesEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [busy, messages, open]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || busy) return;
    onSend(message);
    setDraftState({ taskId: task.id, value: "" });
  }

  function beginDrag(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    if (
      event.target instanceof Element &&
      event.target.closest("button, input, textarea, a")
    ) {
      return;
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startLeft: position.left,
      startTop: position.top,
      startX: event.clientX,
      startY: event.clientY,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function drag(event: ReactPointerEvent<HTMLElement>) {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    event.preventDefault();
    setPosition({
      left: clamp(
        state.startLeft + event.clientX - state.startX,
        margin,
        Math.max(margin, window.innerWidth - size.width - margin),
      ),
      top: clamp(
        state.startTop + event.clientY - state.startY,
        margin,
        Math.max(margin, window.innerHeight - size.height - margin),
      ),
    });
  }

  function endDrag(event: ReactPointerEvent<HTMLElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function beginResize(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    resizeRef.current = {
      pointerId: event.pointerId,
      startHeight: size.height,
      startWidth: size.width,
      startX: event.clientX,
      startY: event.clientY,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function resize(event: ReactPointerEvent<HTMLButtonElement>) {
    const state = resizeRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const maximumWidth = Math.max(
      minimumSize.width,
      window.innerWidth - position.left - margin,
    );
    const maximumHeight = Math.max(
      minimumSize.height,
      window.innerHeight - position.top - margin,
    );
    const nextSize = {
      height: clamp(
        state.startHeight + event.clientY - state.startY,
        minimumSize.height,
        maximumHeight,
      ),
      width: clamp(
        state.startWidth + event.clientX - state.startX,
        minimumSize.width,
        maximumWidth,
      ),
    };
    sizeRef.current = nextSize;
    setSize(nextSize);
  }

  function endResize(event: ReactPointerEvent<HTMLButtonElement>) {
    if (resizeRef.current?.pointerId !== event.pointerId) return;
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  if (!open) {
    return (
      <button
        aria-label="打开专注 AI"
        className="fixed bottom-5 left-5 z-50 flex size-14 items-center justify-center rounded-2xl border border-white/30 bg-gradient-to-br from-violet-600 via-indigo-600 to-sky-500 font-bold text-white shadow-[0_18px_45px_rgba(79,70,229,0.35),inset_0_1px_0_rgba(255,255,255,0.3)] transition hover:-translate-y-1 focus:ring-4 focus:ring-violet-500/20 focus:outline-none sm:bottom-6 sm:left-[17rem]"
        onClick={() => setOpen(true)}
        type="button"
      >
        AI
      </button>
    );
  }

  return (
    <aside
      aria-label="专注 AI 助手"
      className="fixed z-50 flex overflow-hidden rounded-[1.6rem] border border-white/70 bg-white/90 shadow-[0_30px_90px_rgba(51,46,117,0.3),inset_0_1px_0_white] backdrop-blur-2xl"
      ref={panelRef}
      style={{
        height: size.height,
        left: position.left,
        top: position.top,
        width: size.width,
      }}
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="flex cursor-grab touch-none items-center justify-between gap-3 border-b border-white/10 bg-[radial-gradient(circle_at_90%_0%,rgba(56,189,248,0.27),transparent_12rem),linear-gradient(135deg,#342a78,#4f46b8_58%,#475ed0)] px-4 py-3.5 text-white active:cursor-grabbing"
          onPointerCancel={endDrag}
          onPointerDown={beginDrag}
          onPointerMove={drag}
          onPointerUp={endDrag}
          title="拖动 AI 窗口"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/15 text-sm font-bold shadow-inner">
              AI
            </div>
            <div className="min-w-0">
              <h2 className="font-semibold">PacePal</h2>
              <p className="truncate text-sm text-indigo-100">{task.title}</p>
            </div>
          </div>
          <button
            aria-label="折叠专注 AI"
            className="flex size-9 shrink-0 items-center justify-center rounded-xl text-lg text-indigo-100 transition hover:bg-white/15 hover:text-white focus:ring-4 focus:ring-white/15 focus:outline-none"
            onClick={() => setOpen(false)}
            type="button"
          >
            —
          </button>
        </header>

        <div
          aria-live="polite"
          className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[radial-gradient(circle_at_top_right,rgba(196,181,253,0.24),transparent_18rem),linear-gradient(145deg,#fbfcff,#f2f3ff)] px-4 py-4"
        >
          {messages.length === 0 ? (
            <div className="max-w-[90%] rounded-2xl rounded-tl-md border border-indigo-100 bg-white/90 px-4 py-3 leading-7 text-slate-700 shadow-sm">
              {`我记得“${assignmentTitle}”的规划。现在可以一起想点子，或把这一步拆成可执行的动作。`}
            </div>
          ) : null}
          {messages.map((message) => (
            <div
              className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
              key={message.id}
            >
              <div
                className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 leading-6 shadow-sm ${
                  message.role === "user"
                    ? "rounded-tr-md bg-gradient-to-br from-violet-600 to-indigo-600 text-white"
                    : "rounded-tl-md border border-indigo-100 bg-white/90 text-slate-700"
                }`}
              >
                <p className="whitespace-pre-wrap">{message.content}</p>
                {message.focusSuggestion ? (
                  <div className="mt-3 border-t border-indigo-100 pt-3">
                    <p className="font-semibold text-indigo-900">
                      可写入手帐 · {suggestionCount(message.focusSuggestion)} 项
                    </p>
                    <button
                      className="mt-2 rounded-xl bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100 focus:ring-4 focus:ring-indigo-500/10 focus:outline-none disabled:cursor-default disabled:text-slate-400"
                      disabled={Boolean(message.suggestionAppliedAt)}
                      onClick={() =>
                        onApplySuggestion(message.id, message.focusSuggestion!)
                      }
                      type="button"
                    >
                      {message.suggestionAppliedAt ? "已应用" : "应用到手帐"}
                    </button>
                  </div>
                ) : null}
                {message.errorCode && message.retryForMessageId ? (
                  <button
                    className="mt-2 rounded-lg px-2 py-1 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50 disabled:opacity-50"
                    disabled={busy}
                    onClick={() => onRetry(message)}
                    type="button"
                  >
                    重试
                  </button>
                ) : null}
              </div>
            </div>
          ))}
          {busy ? (
            <div className="max-w-[90%] rounded-2xl rounded-tl-md border border-indigo-100 bg-white px-4 py-3 font-medium text-slate-500 shadow-sm">
              正在想…
            </div>
          ) : null}
          <div ref={messagesEndRef} />
        </div>

        <div className="border-t border-indigo-100 bg-white/85 p-3.5">
          {messages.length === 0 ? (
            <div className="mb-3 flex flex-wrap gap-2">
              {["帮我找切入点", "拆成行动步骤", "整理我的想法"].map(
                (prompt) => (
                  <button
                    className="rounded-full border border-indigo-100 bg-indigo-50/70 px-3 py-1.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
                    disabled={busy}
                    key={prompt}
                    onClick={() => onSend(prompt)}
                    type="button"
                  >
                    {prompt}
                  </button>
                ),
              )}
            </div>
          ) : null}
          <form className="flex items-end gap-2" onSubmit={submit}>
            <label className="sr-only" htmlFor="focus-ai-message">
              给专注 AI 的消息
            </label>
            <textarea
              className="min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-indigo-100 bg-indigo-50/60 px-3 py-2.5 text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-500/10"
              disabled={busy}
              id="focus-ai-message"
              onChange={(event) =>
                setDraftState({ taskId: task.id, value: event.target.value })
              }
              placeholder="一起想想这一步"
              rows={1}
              value={draft}
            />
            <button
              aria-label="发送给专注 AI"
              className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 font-semibold text-white shadow-[0_8px_20px_rgba(79,70,229,0.25)] disabled:opacity-40"
              disabled={busy || !draft.trim()}
              type="submit"
            >
              ↑
            </button>
          </form>
        </div>
      </div>

      <button
        aria-label="调整 AI 窗口大小"
        className="absolute right-0 bottom-0 size-5 cursor-nwse-resize touch-none bg-[linear-gradient(135deg,transparent_45%,#818cf8_46%,#818cf8_55%,transparent_56%,transparent_67%,#6366f1_68%,#6366f1_77%,transparent_78%)]"
        onPointerCancel={endResize}
        onPointerDown={beginResize}
        onPointerMove={resize}
        onPointerUp={endResize}
        type="button"
      />
    </aside>
  );
}
