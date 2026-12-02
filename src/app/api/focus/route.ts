import { ZodError } from "zod";

import { focusSupportRequestSchema } from "@/features/pacepal/planning/contracts";
import {
  planningFailure,
  PlanningRequestError,
} from "@/features/pacepal/planning/provider-error";
import { supportFocusedTask } from "@/features/pacepal/planning/service";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

export async function POST(request: Request) {
  try {
    const { assignment, subtaskId, message } = focusSupportRequestSchema.parse(
      await request.json(),
    );
    if (!assignment.subtasks.some((task) => task.id === subtaskId)) {
      return Response.json(
        { error: "Focused task not found." },
        { status: 404 },
      );
    }
    return Response.json(
      await supportFocusedTask(assignment, subtaskId, message),
    );
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError) {
      return Response.json(
        { error: "Invalid focus request." },
        { status: 400 },
      );
    }
    if (error instanceof PlanningRequestError) {
      const failure = planningFailure(error.reason);
      return Response.json(failure.body, { status: failure.status });
    }
    console.error("Unexpected focus API failure", error);
    return Response.json({ error: "Focus support failed." }, { status: 500 });
  }
}
