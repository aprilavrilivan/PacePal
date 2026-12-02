import { z } from "zod";

import {
  assignmentInputSchema,
  assignmentSchema,
  focusSuggestionSchema,
  planChangeSchema,
  subtaskSchema,
  subtaskStatusSchema,
} from "@/features/pacepal/model";

export const planningLanguageSchema = z.enum(["zh", "en"]);

export const draftTaskSchema = z.object({
  tempId: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(1200),
  completionCriteria: z.string().trim().min(1).max(600),
  dependencies: z.array(z.string().trim().min(1)).max(12),
});

export const draftPhaseSchema = z.object({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(120),
  tasks: z.array(draftTaskSchema).min(1).max(12),
});

export const initialPlanDecisionSchema = z.object({
  language: planningLanguageSchema,
  needsClarification: z.boolean(),
  clarifyingQuestion: z.string().trim().min(1).max(600).nullable(),
  taskUnderstanding: z.string().trim().min(1).max(1200),
  assumptions: z.array(z.string().trim().min(1).max(300)).max(6),
  phases: z.array(draftPhaseSchema).max(8),
});

const taskPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().min(1).max(1200).optional(),
    completionCriteria: z.string().trim().min(1).max(600).optional(),
    phase: z.string().trim().min(1).max(120).optional(),
    dependencies: z.array(z.string().trim().min(1)).max(12).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "A task update must contain at least one change.",
  });

export const planOperationSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("set_status"),
    taskId: z.string().trim().min(1),
    status: subtaskStatusSchema,
  }),
  z.object({
    type: z.literal("reopen_task"),
    taskId: z.string().trim().min(1),
    status: z.enum(["todo", "in_progress", "paused", "postponed", "blocked"]),
  }),
  z.object({
    type: z.literal("update_task"),
    taskId: z.string().trim().min(1),
    changes: taskPatchSchema,
  }),
  z.object({
    type: z.literal("add_task"),
    afterTaskId: z.string().trim().min(1).nullable(),
    task: draftTaskSchema.extend({ phase: z.string().trim().min(1).max(120) }),
  }),
  z.object({
    type: z.literal("delete_task"),
    taskId: z.string().trim().min(1),
  }),
  z.object({
    type: z.literal("split_task"),
    taskId: z.string().trim().min(1),
    tasks: z
      .array(
        draftTaskSchema.extend({ phase: z.string().trim().min(1).max(120) }),
      )
      .min(2)
      .max(8),
  }),
  z.object({
    type: z.literal("merge_tasks"),
    taskIds: z.array(z.string().trim().min(1)).min(2).max(50),
    task: draftTaskSchema.extend({ phase: z.string().trim().min(1).max(120) }),
  }),
  z.object({
    type: z.literal("reorder_tasks"),
    taskIds: z.array(z.string().trim().min(1)).min(1).max(64),
  }),
  z.object({
    type: z.literal("rename_phase"),
    from: z.string().trim().min(1).max(120),
    to: z.string().trim().min(1).max(120),
  }),
  z.object({
    type: z.literal("update_assignment"),
    changes: assignmentInputSchema.partial(),
  }),
  z.object({ type: z.literal("reschedule") }),
]);

export const refinementIntentSchema = z.enum([
  "progress_update",
  "plan_modification",
  "task_breakdown",
  "circumstance_change",
  "question",
  "difficulty",
  "unrelated",
  "confirmation",
]);

export const refinementDecisionSchema = z.object({
  language: planningLanguageSchema,
  intent: refinementIntentSchema,
  assistantMessage: z.string().trim().min(1).max(4000),
  confirmation: z.enum(["not_required", "requested", "confirmed"]),
  operations: z.array(planOperationSchema).max(64),
});

export const taskGroupingProposalSchema = z.object({
  language: planningLanguageSchema,
  groups: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        sourceTaskIds: z.array(z.string().trim().min(1)).min(1).max(50),
      }),
    )
    .min(1)
    .max(50),
});

export const taskSplitProposalSchema = z.object({
  titles: z.array(z.string().trim().min(1).max(160)).min(2).max(8),
});

export const refinementRequestSchema = z.object({
  assignment: assignmentSchema,
  message: z.string().trim().min(1).max(6000),
});

export const focusSupportDecisionSchema = z.object({
  language: planningLanguageSchema,
  assistantMessage: z.string().trim().min(1).max(4000),
  suggestion: focusSuggestionSchema.nullable(),
});

export const focusSupportRequestSchema = z.object({
  assignment: assignmentSchema,
  subtaskId: z.string().trim().min(1),
  message: z.string().trim().min(1).max(6000),
});

export const planSnapshotSchema = z.object({
  title: z.string().trim().min(1),
  requirements: z.string().trim().max(12000),
  deliverable: z.string().trim().max(1200),
  deadline: z.string().min(1),
  subtasks: z.array(subtaskSchema).min(1),
  language: planningLanguageSchema,
  planVersion: z.number().int().positive(),
  planHistory: z.array(planChangeSchema).max(30),
});

export const modelUsageSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  reasoningTokens: z.number().int().nonnegative(),
  cacheReadTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
});

export const planApiResponseSchema = z
  .object({
    model: z.string().min(1),
    usage: modelUsageSchema,
    needsClarification: z.boolean(),
    language: planningLanguageSchema,
    assistantMessage: z.string().trim().min(1),
    assumptions: z.array(z.string()),
    planVersion: z.number().int().positive(),
    planHistory: z.array(planChangeSchema),
    subtasks: z.array(subtaskSchema),
  })
  .superRefine((value, context) => {
    if (value.needsClarification && value.subtasks.length > 0) {
      context.addIssue({
        code: "custom",
        message: "A clarification response must not include tasks.",
        path: ["subtasks"],
      });
    }
    if (!value.needsClarification && value.subtasks.length === 0) {
      context.addIssue({
        code: "custom",
        message: "A plan response must include tasks.",
        path: ["subtasks"],
      });
    }
  });

export const refinementApiResponseSchema = z.object({
  model: z.string().min(1),
  usage: modelUsageSchema,
  assistantMessage: z.string().trim().min(1),
  changed: z.boolean(),
  confirmationRequired: z.boolean(),
  appliedOperations: z.array(planOperationSchema),
  plan: planSnapshotSchema,
});

export const focusSupportApiResponseSchema = z.object({
  model: z.string().min(1),
  usage: modelUsageSchema,
  assistantMessage: z.string().trim().min(1),
  suggestion: focusSuggestionSchema.nullable(),
});

export type DraftTask = z.infer<typeof draftTaskSchema>;
export type DraftPhase = z.infer<typeof draftPhaseSchema>;
export type InitialPlanDecision = z.infer<typeof initialPlanDecisionSchema>;
export type PlanOperation = z.infer<typeof planOperationSchema>;
export type RefinementDecision = z.infer<typeof refinementDecisionSchema>;
export type FocusSupportDecision = z.infer<typeof focusSupportDecisionSchema>;
export type TaskGroupingProposal = z.infer<typeof taskGroupingProposalSchema>;
export type TaskSplitProposal = z.infer<typeof taskSplitProposalSchema>;
export type PlanSnapshot = z.infer<typeof planSnapshotSchema>;
export type ModelUsage = z.infer<typeof modelUsageSchema>;
export type PlanApiResponse = z.infer<typeof planApiResponseSchema>;
export type RefinementApiResponse = z.infer<typeof refinementApiResponseSchema>;
export type FocusSupportApiResponse = z.infer<
  typeof focusSupportApiResponseSchema
>;
