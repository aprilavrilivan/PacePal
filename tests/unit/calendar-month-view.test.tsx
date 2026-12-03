import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarMonthView } from "@/components/calendar-month-view";
import { assignmentColors } from "@/features/pacepal/assignment-colors";
import type { Assignment } from "@/features/pacepal/model";

function assignment(): Assignment {
  const subtasks = Array.from({ length: 5 }, (_, index) => ({
    activeSince: null,
    actualMinutes: 0,
    completionCriteria: `完成任务 ${index + 1}`,
    dependencies: [],
    description: `任务 ${index + 1}`,
    id: `task-${index + 1}`,
    postponedUntil: null,
    status: "todo" as const,
    title: `任务 ${index + 1}`,
  }));

  return {
    chatMessages: [],
    checkIn: { availableMinutes: 30 },
    createdAt: "2026-11-01T00:00:00.000Z",
    deadline: "2026-12-15T18:00",
    deliverable: "",
    id: "assignment-1",
    requirements: "",
    schedule: subtasks.map((task, index) => ({
      date: index < 3 ? "2026-11-27" : `2026-11-${25 + index}`,
      id: `block-${index + 1}`,
      locked: false,
      order: index,
      subtaskId: task.id,
    })),
    scheduleNotice: "",
    scheduleVersion: 3,
    status: "scheduled",
    subtasks,
    title: "测试项目",
  };
}

describe("calendar month view", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-27T12:00:00+08:00"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("places month navigation around the month title and replaces today with drag guidance", () => {
    render(
      <CalendarMonthView
        assignments={[]}
        onMoveSubtask={vi.fn()}
        onSelectSubtask={vi.fn()}
      />,
    );

    const monthTitle = screen.getByRole("heading", { name: "2026年11月" });
    expect(monthTitle.previousElementSibling).toBe(
      screen.getByRole("button", { name: "上个月" }),
    );
    expect(monthTitle.nextElementSibling).toBe(
      screen.getByRole("button", { name: "下个月" }),
    );
    expect(
      screen.queryByRole("button", { name: /^今天$/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("拖动任务块以灵活调整任务安排")).toBeVisible();
  });

  it("lets the busiest day grow its week and reorders tasks within a day", () => {
    const onSelectSubtask = vi.fn();
    const onMoveSubtask = vi.fn();
    const { container } = render(
      <CalendarMonthView
        assignments={[assignment()]}
        onMoveSubtask={onMoveSubtask}
        onSelectSubtask={onSelectSubtask}
      />,
    );

    for (let index = 1; index <= 5; index += 1) {
      const task = screen.getByRole("button", {
        name: new RegExp(`任务 ${index}.*第${index}个子任务`),
      });
      expect(task).toBeInTheDocument();
      expect(
        task.querySelector(`[data-subtask-index="${index}"]`),
      ).toHaveTextContent(String(index));
    }
    expect(screen.queryByText(/还有 \d+ 项/)).not.toBeInTheDocument();

    const events = container.querySelector(
      '[data-calendar-events="2026-11-27"]',
    );
    expect(events).not.toHaveClass("overflow-y-auto");
    expect(container.querySelector('[data-date="2026-11-27"]')).not.toHaveClass(
      "h-[180px]",
    );
    expect(
      container.querySelector("[data-project-span]"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /任务 5/ }));
    expect(onSelectSubtask).toHaveBeenCalledWith("assignment-1", "task-5");

    const firstTask = screen.getByRole("button", { name: /任务 1/ });
    const destination = container.querySelector<HTMLElement>(
      '[data-date="2026-11-30"]',
    )!;
    vi.spyOn(document, "elementFromPoint").mockReturnValue(destination);
    fireEvent.pointerDown(firstTask, {
      button: 0,
      clientX: 10,
      clientY: 10,
      isPrimary: true,
      pointerId: 1,
      pointerType: "mouse",
    });
    fireEvent.pointerMove(firstTask, {
      buttons: 1,
      clientX: 30,
      clientY: 30,
      isPrimary: true,
      pointerId: 1,
      pointerType: "mouse",
    });
    fireEvent.pointerUp(firstTask, {
      button: 0,
      clientX: 30,
      clientY: 30,
      isPrimary: true,
      pointerId: 1,
      pointerType: "mouse",
    });
    expect(onMoveSubtask).toHaveBeenCalledWith(
      "assignment-1",
      "task-1",
      "2026-11-30",
      undefined,
    );

    const secondTask = screen.getByRole("button", { name: /任务 2/ });
    vi.spyOn(secondTask, "getBoundingClientRect").mockReturnValue({
      bottom: 100,
      height: 100,
      left: 0,
      right: 100,
      top: 0,
      width: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    vi.mocked(document.elementFromPoint).mockReturnValue(secondTask);
    fireEvent.pointerDown(firstTask, {
      button: 0,
      clientX: 10,
      clientY: 10,
      isPrimary: true,
      pointerId: 2,
      pointerType: "mouse",
    });
    fireEvent.pointerMove(firstTask, {
      buttons: 1,
      clientX: 30,
      clientY: 10,
      isPrimary: true,
      pointerId: 2,
      pointerType: "mouse",
    });
    expect(
      container.querySelector('[data-drop-placeholder="2026-11-27"]'),
    ).toBeInTheDocument();
    fireEvent.pointerUp(firstTask, {
      button: 0,
      clientX: 30,
      clientY: 10,
      isPrimary: true,
      pointerId: 2,
      pointerType: "mouse",
    });
    expect(onMoveSubtask).toHaveBeenLastCalledWith(
      "assignment-1",
      "task-1",
      "2026-11-27",
      { assignmentId: "assignment-1", subtaskId: "task-2" },
    );
  });

  it("pins project deadlines above tasks and warns after an allowed late drop", () => {
    const item = assignment();
    item.deadline = "2026-11-28T18:00";
    const onMoveSubtask = vi.fn();
    const { container } = render(
      <CalendarMonthView
        assignments={[item]}
        onMoveSubtask={onMoveSubtask}
        onSelectSubtask={vi.fn()}
      />,
    );

    const deadline = screen.getByRole("note", {
      name: "测试项目 DDL，不可拖动",
    });
    const deadlineDay = container.querySelector(
      '[data-calendar-events="2026-11-28"]',
    );
    expect(deadlineDay?.firstElementChild).toBe(deadline);
    expect(deadline).toHaveAttribute("draggable", "false");
    expect(deadline).toHaveClass("border-dashed", "min-h-[3.25rem]");
    expect(deadline).toHaveStyle({
      backgroundColor: assignmentColors(0).background,
      color: assignmentColors(0).text,
    });
    expect(deadline).toHaveTextContent("!测试项目 DDL");
    expect(
      screen.getByRole("button", { name: /任务 4，属于测试项目/ }),
    ).not.toHaveClass("border-dashed");

    const task = screen.getByRole("button", { name: /任务 1/ });
    const lateDestination = container.querySelector<HTMLElement>(
      '[data-date="2026-11-30"]',
    )!;
    vi.spyOn(document, "elementFromPoint").mockReturnValue(lateDestination);
    fireEvent.pointerDown(task, {
      button: 0,
      clientX: 10,
      clientY: 10,
      isPrimary: true,
      pointerId: 19,
      pointerType: "mouse",
    });
    fireEvent.pointerMove(task, {
      buttons: 1,
      clientX: 30,
      clientY: 30,
      isPrimary: true,
      pointerId: 19,
      pointerType: "mouse",
    });
    fireEvent.pointerUp(task, {
      button: 0,
      clientX: 30,
      clientY: 30,
      isPrimary: true,
      pointerId: 19,
      pointerType: "mouse",
    });

    expect(onMoveSubtask).toHaveBeenCalledWith(
      "assignment-1",
      "task-1",
      "2026-11-30",
      undefined,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "提醒：已将“任务 1”安排在“测试项目”的 DDL 之后。",
    );

    act(() => vi.advanceTimersByTime(4200));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it.each(["touch", "pen"])(
    "moves tasks with %s pointer input",
    (pointerType) => {
      const onMoveSubtask = vi.fn();
      const { container } = render(
        <CalendarMonthView
          assignments={[assignment()]}
          onMoveSubtask={onMoveSubtask}
          onSelectSubtask={vi.fn()}
        />,
      );
      const task = screen.getByRole("button", { name: /任务 1/ });
      const destination = container.querySelector<HTMLElement>(
        '[data-date="2026-11-30"]',
      )!;
      vi.spyOn(document, "elementFromPoint").mockReturnValue(destination);

      fireEvent.pointerDown(task, {
        button: 0,
        clientX: 10,
        clientY: 10,
        isPrimary: true,
        pointerId: 7,
        pointerType,
      });
      fireEvent.pointerMove(task, {
        buttons: 1,
        clientX: 30,
        clientY: 30,
        isPrimary: true,
        pointerId: 7,
        pointerType,
      });
      fireEvent.pointerUp(task, {
        button: 0,
        clientX: 30,
        clientY: 30,
        isPrimary: true,
        pointerId: 7,
        pointerType,
      });

      expect(onMoveSubtask).toHaveBeenCalledWith(
        "assignment-1",
        "task-1",
        "2026-11-30",
        undefined,
      );
    },
  );

  it("uses gray weekend backgrounds while keeping current-month dates dark", () => {
    const { container } = render(
      <CalendarMonthView
        assignments={[]}
        onMoveSubtask={vi.fn()}
        onSelectSubtask={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-date="2026-11-28"]')).toHaveClass(
      "bg-slate-100/90",
    );
    expect(container.querySelector('time[datetime="2026-11-28"]')).toHaveClass(
      "text-slate-700",
    );

    const outOfMonthWeekday = container.querySelector(
      '[data-date="2026-10-26"]',
    );
    expect(outOfMonthWeekday).toHaveClass("bg-white/90");
    expect(outOfMonthWeekday).not.toHaveClass("opacity-45");
    expect(
      outOfMonthWeekday?.querySelector('time[datetime="2026-10-26"]'),
    ).toHaveClass("text-slate-400");
  });

  it("uses a distinct color for each project", () => {
    const first = assignment();
    const second = {
      ...assignment(),
      id: "assignment-2",
      title: "第二项目",
    };
    render(
      <CalendarMonthView
        assignments={[first, second]}
        onMoveSubtask={vi.fn()}
        onSelectSubtask={vi.fn()}
      />,
    );

    const firstColor = screen.getByRole("button", {
      name: /任务 1，属于测试项目/,
    }).style.backgroundColor;
    const secondColor = screen.getByRole("button", {
      name: /任务 1，属于第二项目/,
    }).style.backgroundColor;
    expect(firstColor).not.toBe(secondColor);
  });

  it("keeps completed tasks clickable and retains their dimmed theme color", () => {
    const item = assignment();
    item.subtasks[0]!.status = "completed";
    const onSelectSubtask = vi.fn();
    render(
      <CalendarMonthView
        assignments={[item]}
        onMoveSubtask={vi.fn()}
        onSelectSubtask={onSelectSubtask}
      />,
    );

    const completedTask = screen.getByRole("button", {
      name: /任务 1，属于测试项目，第1个子任务，已完成/,
    });
    const colors = assignmentColors(0);
    expect(completedTask).toHaveStyle({
      backgroundColor: colors.background,
      color: colors.text,
    });
    expect(completedTask.querySelector(".line-through")).toHaveTextContent(
      "任务 1",
    );

    fireEvent.click(completedTask);
    expect(onSelectSubtask).toHaveBeenCalledWith("assignment-1", "task-1");
  });

  it("colors each stable subtask number with its project color", () => {
    const item = assignment();
    item.schedule = [item.schedule[2], item.schedule[0], item.schedule[1]];
    const { container } = render(
      <CalendarMonthView
        assignments={[item]}
        onMoveSubtask={vi.fn()}
        onSelectSubtask={vi.fn()}
      />,
    );

    const thirdTask = screen.getByRole("button", {
      name: /任务 3，属于测试项目，第3个子任务/,
    });
    const badge = thirdTask.querySelector<HTMLElement>(
      '[data-subtask-index="3"]',
    );
    const projectDot = thirdTask.querySelector<HTMLElement>(
      '[data-project-color-dot="true"]',
    );

    expect(badge).toHaveTextContent("3");
    expect(badge?.style.backgroundColor).toBe(
      projectDot?.style.backgroundColor,
    );
    expect(container.querySelectorAll('[data-subtask-index="3"]')).toHaveLength(
      1,
    );
  });
});
