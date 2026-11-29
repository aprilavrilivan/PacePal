import type { Assignment, CheckIn, Subtask } from "@/features/pacepal/model";

export type TaskRecommendation = {
  suggestedMinutes: number;
  task: Subtask;
};

export type GlobalTaskRecommendation = TaskRecommendation & {
  assignment: Assignment;
  reasons: string[];
  score: number;
};

const statusRank: Record<Subtask["status"], number> = {
  in_progress: 50,
  paused: 40,
  todo: 30,
  postponed: 20,
  blocked: 0,
  completed: 0,
};

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function recommendNextTask(
  subtasks: Subtask[],
  checkIn: CheckIn,
  now = new Date(),
): TaskRecommendation | null {
  const completed = new Set(
    subtasks
      .filter((task) => task.status === "completed")
      .map((task) => task.id),
  );
  const today = dateKey(now);

  const candidates = subtasks
    .filter(
      (task) =>
        task.status !== "completed" &&
        task.status !== "blocked" &&
        (!task.postponedUntil || task.postponedUntil <= today) &&
        task.dependencies.every((dependency) => completed.has(dependency)),
    )
    .map((task, index) => ({
      index,
      score: statusRank[task.status],
      task,
    }))
    .sort(
      (left, right) => right.score - left.score || left.index - right.index,
    );

  const task = candidates[0]?.task;
  if (!task) return null;

  return {
    suggestedMinutes: checkIn.availableMinutes,
    task,
  };
}

export function recommendAcrossAssignments(
  assignments: Assignment[],
  checkIn: CheckIn,
  now = new Date(),
  allowedTaskKeys?: ReadonlySet<string>,
): GlobalTaskRecommendation | null {
  const today = dateKey(now);
  const candidates: GlobalTaskRecommendation[] = [];

  for (const assignment of assignments) {
    const completed = new Set(
      assignment.subtasks
        .filter((task) => task.status === "completed")
        .map((task) => task.id),
    );
    const daysRemaining = Math.max(
      0,
      (new Date(assignment.deadline).getTime() - now.getTime()) / 86_400_000,
    );
    const urgency = Math.max(0, 35 - Math.min(35, daysRemaining * 2.5));
    for (const task of assignment.subtasks) {
      if (
        (allowedTaskKeys &&
          !allowedTaskKeys.has(`${assignment.id}::${task.id}`)) ||
        task.status === "completed" ||
        task.status === "blocked" ||
        (task.postponedUntil && task.postponedUntil > today) ||
        !task.dependencies.every((dependency) => completed.has(dependency))
      ) {
        continue;
      }

      const continuity =
        task.status === "in_progress" ? 16 : task.status === "paused" ? 8 : 0;
      const score = urgency + continuity;
      const reasons = daysRemaining < 3 ? ["临近截止"] : [];

      candidates.push({
        assignment,
        reasons,
        score,
        suggestedMinutes: checkIn.availableMinutes,
        task,
      });
    }
  }

  return candidates.sort((left, right) => right.score - left.score)[0] ?? null;
}

export function recommendDailyTask(
  assignment: Assignment,
  checkIn: CheckIn,
  allowedTaskKeys: ReadonlySet<string>,
): GlobalTaskRecommendation | null {
  const task = assignment.subtasks.find(
    (item) =>
      allowedTaskKeys.has(`${assignment.id}::${item.id}`) &&
      item.status !== "completed" &&
      item.status !== "blocked",
  );
  if (!task) return null;

  return {
    assignment,
    reasons: [],
    score: 0,
    suggestedMinutes: checkIn.availableMinutes,
    task,
  };
}
