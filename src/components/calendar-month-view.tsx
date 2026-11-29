"use client";

import type { DragEvent } from "react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { assignmentColors } from "@/features/pacepal/assignment-colors";
import type { Assignment } from "@/features/pacepal/model";

const weekdayLabels = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

type CalendarEntry = {
  assignmentId: string;
  assignmentTitle: string;
  block: Assignment["schedule"][number];
  colors: ReturnType<typeof assignmentColors>;
  status: Assignment["subtasks"][number]["status"];
  subtaskIndex: number;
  subtaskTitle: string;
};

type CalendarPosition = {
  assignmentId: string;
  subtaskId: string;
};

type DraggingTask = CalendarPosition;

type DropPreview = {
  date: string;
  index: number;
};

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function startOfCalendarGrid(month: Date) {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const start = new Date(firstDay);
  start.setDate(firstDay.getDate() - mondayOffset);
  return start;
}

function entryKey(entry: CalendarEntry) {
  return `${entry.assignmentId}::${entry.block.subtaskId}`;
}

function DropSlot({
  colors,
  date,
  onDrop,
}: {
  colors?: CalendarEntry["colors"];
  date: string;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      aria-hidden="true"
      className="calendar-drop-slot relative h-[3.65rem] shrink-0 overflow-hidden rounded-xl border-2 border-dashed border-violet-400 bg-violet-50/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_8px_22px_rgba(91,85,223,0.12)]"
      data-drop-placeholder={date}
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onDrop={onDrop}
      style={{
        backgroundColor: colors?.background,
        borderColor: colors?.dot,
      }}
    >
      <span
        className="absolute inset-x-3 top-1/2 h-1 -translate-y-1/2 rounded-full opacity-55 shadow-[0_0_14px_currentColor]"
        style={{ backgroundColor: colors?.dot, color: colors?.dot }}
      />
    </div>
  );
}

export function CalendarMonthView({
  assignments,
  onMoveSubtask,
  onSelectAssignment,
}: {
  assignments: Assignment[];
  onMoveSubtask: (
    assignmentId: string,
    subtaskId: string,
    date: string,
    before?: CalendarPosition,
  ) => void;
  onSelectAssignment: (assignmentId: string) => void;
}) {
  const today = useMemo(() => new Date(), []);
  const [visibleMonth, setVisibleMonth] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  );
  const [dragging, setDragging] = useState<DraggingTask | null>(null);
  const [dropPreview, setDropPreview] = useState<DropPreview | null>(null);
  const cardRefs = useRef(new Map<string, HTMLButtonElement>());
  const previousPositions = useRef(new Map<string, DOMRect>());

  const entriesByDate = useMemo(() => {
    const grouped = new Map<string, CalendarEntry[]>();

    for (const [assignmentIndex, assignment] of assignments.entries()) {
      const subtasks = new Map(
        assignment.subtasks.map((subtask, subtaskIndex) => [
          subtask.id,
          { subtask, subtaskIndex },
        ]),
      );
      const colors = assignmentColors(assignmentIndex);

      for (const block of assignment.schedule) {
        const matchedSubtask = subtasks.get(block.subtaskId);
        if (!matchedSubtask) continue;
        const { subtask, subtaskIndex } = matchedSubtask;
        const dateEntries = grouped.get(block.date) ?? [];
        dateEntries.push({
          assignmentId: assignment.id,
          assignmentTitle: assignment.title,
          block,
          colors,
          status: subtask.status,
          subtaskIndex: subtaskIndex + 1,
          subtaskTitle: subtask.title,
        });
        grouped.set(block.date, dateEntries);
      }
    }

    for (const entries of grouped.values()) {
      entries.sort(
        (left, right) =>
          left.block.order - right.block.order ||
          left.subtaskTitle.localeCompare(right.subtaskTitle, "zh-CN"),
      );
    }

    return grouped;
  }, [assignments]);

  useLayoutEffect(() => {
    const nextPositions = new Map<string, DOMRect>();
    const draggingKey = dragging
      ? `${dragging.assignmentId}::${dragging.subtaskId}`
      : null;
    for (const [key, element] of cardRefs.current) {
      if (key === draggingKey) continue;

      element.getAnimations?.().forEach((animation) => animation.cancel());
      nextPositions.set(key, element.getBoundingClientRect());
    }
    for (const [key, next] of nextPositions) {
      const previous = previousPositions.current.get(key);
      const element = cardRefs.current.get(key);
      if (!previous || !element) continue;
      const x = previous.left - next.left;
      const y = previous.top - next.top;
      if (x === 0 && y === 0) continue;
      element.animate?.(
        [
          {
            opacity: 0.82,
            transform: `translate(${x}px, ${y}px) scale(0.985)`,
          },
          { opacity: 1, transform: "translate(0, 0) scale(1)" },
        ],
        { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      );
    }
    previousPositions.current = nextPositions;
  }, [dragging, dropPreview, entriesByDate]);

  const draggedColors = dragging
    ? [...entriesByDate.values()]
        .flat()
        .find(
          (entry) =>
            entry.assignmentId === dragging.assignmentId &&
            entry.block.subtaskId === dragging.subtaskId,
        )?.colors
    : null;

  const weeks = useMemo(() => {
    const start = startOfCalendarGrid(visibleMonth);
    const days = Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return date;
    });
    return Array.from({ length: 6 }, (_, index) =>
      days.slice(index * 7, index * 7 + 7),
    );
  }, [visibleMonth]);

  const monthTitle = new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    year: "numeric",
  }).format(visibleMonth);
  const todayKey = dateKey(today);

  function changeMonth(offset: number) {
    setVisibleMonth(
      (current) =>
        new Date(current.getFullYear(), current.getMonth() + offset, 1),
    );
  }

  function startDragging(
    event: DragEvent<HTMLButtonElement>,
    entry: CalendarEntry,
  ) {
    const value = entryKey(entry);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", value);

    const source = event.currentTarget;
    const bounds = source.getBoundingClientRect();
    const ghost = source.cloneNode(true) as HTMLElement;
    ghost.removeAttribute("aria-label");
    ghost.setAttribute("aria-hidden", "true");
    ghost.setAttribute("tabindex", "-1");
    Object.assign(ghost.style, {
      left: "-9999px",
      opacity: "0.96",
      pointerEvents: "none",
      position: "fixed",
      top: "-9999px",
      transform: "rotate(1.5deg) scale(1.04)",
      width: `${bounds.width}px`,
      zIndex: "9999",
    });
    ghost.classList.add("calendar-drag-ghost");
    document.body.appendChild(ghost);
    if (typeof event.dataTransfer.setDragImage === "function") {
      event.dataTransfer.setDragImage(
        ghost,
        Math.min(Math.max(event.clientX - bounds.left, 18), bounds.width - 18),
        Math.min(Math.max(event.clientY - bounds.top, 18), bounds.height - 18),
      );
    }
    window.setTimeout(() => ghost.remove(), 0);

    setDragging({
      assignmentId: entry.assignmentId,
      subtaskId: entry.block.subtaskId,
    });
    setDropPreview(null);
  }

  function entriesWithoutDragged(date: string, draggedKey?: string | null) {
    const excludedKey =
      draggedKey ??
      (dragging ? `${dragging.assignmentId}::${dragging.subtaskId}` : null);
    return (entriesByDate.get(date) ?? []).filter(
      (entry) => entryKey(entry) !== excludedKey,
    );
  }

  function previewDrop(date: string, index: number) {
    setDropPreview((current) =>
      current?.date === date && current.index === index
        ? current
        : { date, index },
    );
  }

  function insertionIndexAt(
    date: string,
    clientY: number,
    draggedKey?: string,
  ) {
    const entries = entriesWithoutDragged(date, draggedKey);
    const closestIndex = entries.findIndex((entry) => {
      const bounds = cardRefs.current
        .get(entryKey(entry))
        ?.getBoundingClientRect();
      return bounds ? clientY < bounds.top + bounds.height / 2 : false;
    });
    return closestIndex < 0 ? entries.length : closestIndex;
  }

  function insertionIndexAround(
    date: string,
    targetKey: string,
    target: HTMLElement,
    clientY: number,
    draggedKey?: string,
  ) {
    const entries = entriesWithoutDragged(date, draggedKey);
    const targetIndex = entries.findIndex(
      (entry) => entryKey(entry) === targetKey,
    );
    if (targetIndex < 0) return entries.length;
    const bounds = target.getBoundingClientRect();
    if (!Number.isFinite(clientY) || bounds.height <= 0) return targetIndex;
    return clientY < bounds.top + bounds.height / 2
      ? targetIndex
      : targetIndex + 1;
  }

  function dropOnDate(event: DragEvent, date: string, index: number) {
    event.preventDefault();
    const draggedKey =
      event.dataTransfer.getData("text/plain") ||
      (dragging ? `${dragging.assignmentId}::${dragging.subtaskId}` : "");
    const [assignmentId, subtaskId] = draggedKey.split("::");
    const beforeEntry = entriesWithoutDragged(date, draggedKey)[index];
    setDragging(null);
    setDropPreview(null);
    if (assignmentId && subtaskId) {
      onMoveSubtask(
        assignmentId,
        subtaskId,
        date,
        beforeEntry
          ? {
              assignmentId: beforeEntry.assignmentId,
              subtaskId: beforeEntry.block.subtaskId,
            }
          : undefined,
      );
    }
  }

  return (
    <section aria-label={`${monthTitle}日历`} className="relative pt-8">
      <p className="absolute top-0 left-0 z-10 flex min-h-16 w-[min(36rem,calc(100%-2rem))] items-center rounded-t-[1.75rem] rounded-br-[3rem] border border-b-0 border-white/10 bg-[linear-gradient(135deg,#292c58,#171a35)] px-6 pr-12 text-sm font-semibold text-indigo-50 shadow-[0_-8px_28px_rgba(15,18,43,0.1),inset_0_1px_0_rgba(255,255,255,0.12)] sm:text-base">
        拖动任务块以灵活调整任务安排
      </p>
      <div className="luxury-surface overflow-hidden rounded-[1.75rem]">
        <div className="flex min-h-28 flex-wrap items-end justify-between gap-4 border-b border-white/10 bg-[radial-gradient(circle_at_80%_0%,rgba(99,102,241,0.26),transparent_22rem),linear-gradient(135deg,#171a2d,#0d1020)] px-5 pt-10 pb-5 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] sm:px-6">
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-white">
            {monthTitle}
          </h2>
          <div className="ml-auto flex items-center gap-2">
            <button
              aria-label="上个月"
              className="flex size-9 items-center justify-center rounded-full border border-white/10 bg-white/10 text-lg font-semibold text-white shadow-inner transition hover:bg-white/20 focus:ring-4 focus:ring-violet-400/25 focus:outline-none"
              onClick={() => changeMonth(-1)}
              type="button"
            >
              <span aria-hidden="true">‹</span>
            </button>
            <button
              className="min-h-9 rounded-full border border-white/10 bg-white/10 px-4 text-sm font-semibold text-white shadow-inner transition hover:bg-white/20 focus:ring-4 focus:ring-violet-400/25 focus:outline-none"
              onClick={() =>
                setVisibleMonth(
                  new Date(today.getFullYear(), today.getMonth(), 1),
                )
              }
              type="button"
            >
              今天
            </button>
            <button
              aria-label="下个月"
              className="flex size-9 items-center justify-center rounded-full border border-white/10 bg-white/10 text-lg font-semibold text-white shadow-inner transition hover:bg-white/20 focus:ring-4 focus:ring-violet-400/25 focus:outline-none"
              onClick={() => changeMonth(1)}
              type="button"
            >
              <span aria-hidden="true">›</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[800px]">
            <div className="grid grid-cols-7 border-b border-white/70 bg-gradient-to-r from-indigo-50/90 via-white/85 to-violet-50/90 shadow-[inset_0_-1px_0_rgba(99,102,241,0.06)]">
              {weekdayLabels.map((label, index) => (
                <div
                  className={`px-3 py-2.5 text-center text-sm font-semibold ${
                    index > 4 ? "text-slate-400" : "text-slate-600"
                  }`}
                  key={label}
                >
                  {label}
                </div>
              ))}
            </div>

            <div className="divide-y divide-slate-200/80">
              {weeks.map((week) => {
                return (
                  <div
                    className="relative grid grid-cols-7 gap-px bg-indigo-100/70"
                    key={dateKey(week[0]!)}
                  >
                    {week.map((date) => {
                      const key = dateKey(date);
                      const entries = entriesByDate.get(key) ?? [];
                      const draggedKey = dragging
                        ? `${dragging.assignmentId}::${dragging.subtaskId}`
                        : null;
                      const visibleEntryCount = entries.filter(
                        (entry) => entryKey(entry) !== draggedKey,
                      ).length;
                      const previewIndex =
                        dropPreview?.date === key ? dropPreview.index : null;
                      let visibleIndex = 0;
                      const isCurrentMonth =
                        date.getMonth() === visibleMonth.getMonth() &&
                        date.getFullYear() === visibleMonth.getFullYear();
                      const isToday = key === todayKey;
                      const isWeekend =
                        date.getDay() === 0 || date.getDay() === 6;

                      return (
                        <div
                          className={`min-h-[10rem] min-w-0 p-2.5 transition ${
                            isWeekend
                              ? "bg-slate-100/90"
                              : "bg-white/90 backdrop-blur-sm"
                          } ${previewIndex !== null ? "ring-2 ring-violet-500 ring-inset" : ""}`}
                          data-date={key}
                          key={key}
                          onDragLeave={(event) => {
                            if (
                              !event.currentTarget.contains(
                                event.relatedTarget as Node | null,
                              )
                            ) {
                              setDropPreview((current) =>
                                current?.date === key ? null : current,
                              );
                            }
                          }}
                          onDragOver={(event) => {
                            if (!dragging) return;
                            event.preventDefault();
                            event.dataTransfer.dropEffect = "move";
                            previewDrop(
                              key,
                              insertionIndexAt(
                                key,
                                event.clientY,
                                event.dataTransfer.getData("text/plain") ||
                                  undefined,
                              ),
                            );
                          }}
                          onDrop={(event) =>
                            dropOnDate(
                              event,
                              key,
                              previewIndex ?? visibleEntryCount,
                            )
                          }
                        >
                          <div className="mb-2 flex justify-end">
                            <time
                              className={`flex size-7 items-center justify-center rounded-full text-sm font-semibold ${
                                isToday
                                  ? "bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-[0_6px_16px_rgba(79,70,229,0.35)]"
                                  : !isCurrentMonth || isWeekend
                                    ? "text-slate-400"
                                    : "text-slate-700"
                              }`}
                              dateTime={key}
                            >
                              {date.getDate()}
                            </time>
                          </div>

                          <div
                            aria-label={
                              entries.length > 0
                                ? `${date.getMonth() + 1}月${date.getDate()}日计划，共${entries.length}项`
                                : undefined
                            }
                            className="relative flex flex-col gap-1.5"
                            data-calendar-events={key}
                          >
                            {entries.map((entry) => {
                              const colors = entry.colors;
                              const completed = entry.status === "completed";
                              const currentKey = entryKey(entry);
                              const isDragged = currentKey === draggedKey;
                              const currentVisibleIndex = visibleIndex;
                              if (!isDragged) visibleIndex += 1;
                              return (
                                <div
                                  className={
                                    isDragged
                                      ? "pointer-events-none absolute h-0 w-0 overflow-hidden"
                                      : "contents"
                                  }
                                  key={`${entry.assignmentId}-${entry.block.id}`}
                                >
                                  {!isDragged &&
                                  previewIndex === currentVisibleIndex ? (
                                    <DropSlot
                                      colors={draggedColors ?? colors}
                                      date={key}
                                      onDrop={(event) => {
                                        event.stopPropagation();
                                        dropOnDate(
                                          event,
                                          key,
                                          currentVisibleIndex,
                                        );
                                      }}
                                    />
                                  ) : null}
                                  <button
                                    aria-hidden={isDragged || undefined}
                                    aria-label={`${entry.subtaskTitle}，属于${entry.assignmentTitle}，第${entry.subtaskIndex}个子任务`}
                                    className={`block max-h-20 w-full cursor-grab overflow-hidden rounded-xl border px-2.5 py-2 text-left shadow-[0_5px_14px_rgba(51,65,85,0.08),inset_0_1px_0_rgba(255,255,255,0.8)] transition-[transform,box-shadow,filter,opacity] duration-200 hover:-translate-y-0.5 hover:shadow-[0_8px_18px_rgba(51,65,85,0.12)] hover:brightness-[0.98] focus:ring-2 focus:ring-violet-500/30 focus:outline-none active:cursor-grabbing ${
                                      completed ? "opacity-55" : ""
                                    } ${isDragged ? "pointer-events-none absolute h-0 w-0 border-0 p-0 opacity-0" : ""}`}
                                    draggable={!completed}
                                    onClick={() =>
                                      onSelectAssignment(entry.assignmentId)
                                    }
                                    onDragEnd={() => {
                                      setDragging(null);
                                      setDropPreview(null);
                                    }}
                                    onDragOver={(event) => {
                                      if (!dragging || isDragged) return;
                                      event.preventDefault();
                                      event.stopPropagation();
                                      event.dataTransfer.dropEffect = "move";
                                      previewDrop(
                                        key,
                                        insertionIndexAround(
                                          key,
                                          currentKey,
                                          event.currentTarget,
                                          event.clientY,
                                          event.dataTransfer.getData(
                                            "text/plain",
                                          ) || undefined,
                                        ),
                                      );
                                    }}
                                    onDragStart={(event) =>
                                      startDragging(event, entry)
                                    }
                                    onDrop={(event) => {
                                      if (!dragging || isDragged) return;
                                      event.stopPropagation();
                                      dropOnDate(
                                        event,
                                        key,
                                        previewIndex ??
                                          insertionIndexAround(
                                            key,
                                            currentKey,
                                            event.currentTarget,
                                            event.clientY,
                                            event.dataTransfer.getData(
                                              "text/plain",
                                            ) || undefined,
                                          ),
                                      );
                                    }}
                                    ref={(element) => {
                                      if (element) {
                                        cardRefs.current.set(
                                          currentKey,
                                          element,
                                        );
                                      } else {
                                        cardRefs.current.delete(currentKey);
                                      }
                                    }}
                                    style={{
                                      backgroundColor: colors.background,
                                      borderColor: colors.border,
                                      color: colors.text,
                                    }}
                                    tabIndex={isDragged ? -1 : undefined}
                                    title={`第 ${entry.subtaskIndex} 项 · ${entry.subtaskTitle} · ${entry.assignmentTitle}；拖动可改期或调整顺序`}
                                    type="button"
                                  >
                                    <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
                                      <span
                                        aria-hidden="true"
                                        className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] leading-none font-bold text-white shadow-sm"
                                        data-subtask-index={entry.subtaskIndex}
                                        style={{ backgroundColor: colors.dot }}
                                      >
                                        {entry.subtaskIndex}
                                      </span>
                                      <span
                                        className={`truncate ${
                                          completed ? "line-through" : ""
                                        }`}
                                      >
                                        {entry.subtaskTitle}
                                      </span>
                                    </span>
                                    <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] font-medium opacity-75">
                                      <span
                                        aria-hidden="true"
                                        className="size-1.5 shrink-0 rounded-full"
                                        data-project-color-dot="true"
                                        style={{ backgroundColor: colors.dot }}
                                      />
                                      <span className="truncate">
                                        {entry.assignmentTitle}
                                      </span>
                                    </span>
                                  </button>
                                </div>
                              );
                            })}
                            {previewIndex !== null &&
                            previewIndex >= visibleEntryCount ? (
                              <DropSlot
                                colors={draggedColors ?? undefined}
                                date={key}
                                onDrop={(event) => {
                                  event.stopPropagation();
                                  dropOnDate(event, key, visibleEntryCount);
                                }}
                              />
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
