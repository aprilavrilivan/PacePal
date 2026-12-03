import { expect, type Locator, type Page, test } from "@playwright/test";

async function dragCalendarTask(
  page: Page,
  source: Locator,
  target: Locator,
  targetPosition?: { x: number; y: number },
) {
  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();
  if (!sourceBox || !targetBox)
    throw new Error("Calendar drag target is hidden");

  const startX = sourceBox.x + sourceBox.width / 2;
  const startY = sourceBox.y + sourceBox.height / 2;
  const endX = targetBox.x + (targetPosition?.x ?? targetBox.width / 2);
  const endY = targetBox.y + (targetPosition?.y ?? targetBox.height / 2);

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 12, startY + 12, { steps: 2 });
  await page.mouse.move(endX, endY, { steps: 12 });
  await page.mouse.up();
}

function fixtureTasks() {
  const titles = [
    "理解任务要求",
    "确定完成思路",
    "收集并筛选必要资料",
    "整理要点与证据",
    "完成详细大纲",
    "完成成果初稿",
    "修订内容与格式",
    "提交前最终检查",
  ];
  return titles.map((title, index) => ({
    id: `fixture-task-${index + 1}`,
    title,
    description: `完成“${title}”。`,
    completionCriteria: `“${title}”已完成。`,
    dependencies: index === 0 ? [] : [`fixture-task-${index}`],
    status: "todo",
    actualMinutes: 0,
    activeSince: null,
    postponedUntil: null,
    phase: index < 2 ? "理解与定向" : index < 5 ? "资料与结构" : "产出与提交",
  }));
}

async function mockPlanningApi(page: Page) {
  await page.route("**/api/plan", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        model: "deepseek/deepseek-v4.1-flash-1017",
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          reasoningTokens: 0,
          cacheReadTokens: 0,
          totalTokens: 0,
        },
        needsClarification: false,
        language: "zh",
        assistantMessage: "我已理解任务要求，并按依赖关系生成计划。",
        assumptions: [],
        planVersion: 1,
        planHistory: [
          {
            version: 1,
            createdAt: "2026-11-26T00:00:00.000Z",
            source: "initial",
            summary: "生成初始计划",
            operationTypes: ["create_plan"],
          },
        ],
        subtasks: fixtureTasks(),
      }),
      status: 200,
    });
  });

  await page.route("**/api/refine", async (route) => {
    const request = route.request().postDataJSON() as {
      assignment: {
        title: string;
        requirements: string;
        deliverable: string;
        deadline: string;
        subtasks: ReturnType<typeof fixtureTasks>;
        language?: "zh" | "en";
        planVersion?: number;
        planHistory?: Array<{
          version: number;
          createdAt: string;
          source: "initial" | "assistant";
          summary: string;
          operationTypes: string[];
        }>;
      };
    };
    const assignment = request.assignment;
    const target = assignment.subtasks.find(
      (task) => task.title === "理解任务要求",
    );
    const nextVersion = (assignment.planVersion ?? 1) + 1;
    const operations = target
      ? [
          {
            type: "set_status" as const,
            taskId: target.id,
            status: "completed" as const,
          },
          { type: "reschedule" as const },
        ]
      : [];

    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        model: "deepseek/deepseek-v4.1-flash-1017",
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          reasoningTokens: 0,
          cacheReadTokens: 0,
          totalTokens: 0,
        },
        assistantMessage:
          "我理解为“理解任务要求”已经完成。我已将“理解任务要求”标记为完成，并重新计算后续安排。",
        changed: operations.length > 0,
        confirmationRequired: false,
        appliedOperations: operations,
        plan: {
          title: assignment.title,
          requirements: assignment.requirements,
          deliverable: assignment.deliverable,
          deadline: assignment.deadline,
          subtasks: assignment.subtasks.map((task) =>
            task.id === target?.id ? { ...task, status: "completed" } : task,
          ),
          language: assignment.language ?? "zh",
          planVersion: nextVersion,
          planHistory: [
            ...(assignment.planHistory ?? []),
            {
              version: nextVersion,
              createdAt: "2026-11-26T00:01:00.000Z",
              source: "assistant",
              summary: "更新任务进度",
              operationTypes: operations.map((operation) => operation.type),
            },
          ],
        },
      }),
      status: 200,
    });
  });
}

test("creates a project shell, generates its first breakdown in chat, and persists it", async ({
  page,
}) => {
  await mockPlanningApi(page);
  await page.goto("/");
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  await expect(
    page.getByRole("heading", { name: "开始新的任务计划" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { exact: true, name: "任务" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "创建第一个项目" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "创建项目" }).click();
  await expect(page.getByLabel("项目名称")).toBeVisible();
  await expect(
    page.getByText(
      "先保存项目名称和截止时间。详细要求与任务拆解将在 AI 对话中逐步生成和更新。",
    ),
  ).toHaveCount(0);
  await expect(page.getByLabel("任务要求")).toHaveCount(0);
  await expect(page.getByLabel("成果形式")).toHaveCount(0);
  await expect(page.getByLabel("优先级")).toHaveCount(0);
  await page.getByLabel("项目名称").fill("尚未保存的项目");
  await page.getByRole("button", { name: "返回任务页" }).click();
  await expect(
    page.getByRole("heading", { name: "开始新的任务计划" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "创建项目" }).click();
  await page.getByLabel("项目名称").fill("媒介研究课程论文");

  const deadline = new Date();
  deadline.setDate(deadline.getDate() + 10);
  deadline.setHours(18, 0, 0, 0);
  const localDeadline = `${deadline.getFullYear()}-${String(
    deadline.getMonth() + 1,
  ).padStart(2, "0")}-${String(deadline.getDate()).padStart(2, "0")}T18:00`;

  await page.getByLabel("截止时间").fill(localDeadline);
  await page.getByRole("button", { name: "创建项目" }).click();

  await expect(
    page.getByRole("heading", { exact: true, name: "任务" }),
  ).toBeVisible();
  await expect(page.getByText("还没有任务拆解")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "任务拆解将在对话后生成" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "确认任务计划" })).toHaveCount(
    0,
  );
  await page
    .getByLabel("给 AI 助手的消息")
    .fill("完成一篇 2500 字课程论文，分析一个媒介现象并使用至少五个学术来源。");
  await page.getByRole("button", { name: "发送" }).click();
  const initialAssistantPanel = page.getByRole("complementary", {
    name: "AI 对话调整",
  });
  await expect(
    initialAssistantPanel.getByText("我已理解任务要求，并按依赖关系生成计划。"),
  ).toBeVisible();
  await expect(page.getByText("还没有任务拆解")).toHaveCount(0);
  await expect(page.getByText("理解任务要求", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { exact: true, name: "打开 理解任务要求 手帐" })
    .click();

  await expect(page.getByRole("heading", { name: "手帐" })).toBeVisible();
  await expect(
    page.getByText("媒介研究课程论文", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("“理解任务要求”已完成。", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "此刻可用时间 / 精力状态" }),
  ).toHaveCount(0);
  await expect(page.getByText("接下来最值得推进", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByText("当前可推进", { exact: true })).toHaveCount(0);
  await expect(page.getByText("匹配当前精力", { exact: true })).toHaveCount(0);
  await expect(page.getByText("适合可用时间", { exact: true })).toHaveCount(0);
  await expect(
    page.getByText("在下方调整可用时间，再开始本轮专注。", {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(page.getByLabel("本轮专注时间")).toHaveCount(0);
  await expect(page.getByLabel("精力")).toHaveCount(0);
  await expect(page.getByRole("timer")).toHaveAttribute(
    "aria-label",
    "已计时 0小时0分0秒",
  );
  await expect(page.getByText("本轮专注倒计时", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByText("小时", { exact: true })).toHaveCount(0);
  await expect(page.getByText("分钟", { exact: true })).toHaveCount(0);
  await expect(page.getByText("秒", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", { exact: true, name: "延期" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { exact: true, name: "卡住了" }),
  ).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "待完成任务" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "展开今日计划" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "今日计划" })).toHaveCount(0);
  const todayPlanTrigger = page.getByRole("button", {
    name: "展开今日计划",
  });
  const beforeDrag = await todayPlanTrigger.boundingBox();
  if (!beforeDrag) throw new Error("今日计划悬浮窗不可见");
  await page.mouse.move(
    beforeDrag.x + beforeDrag.width / 2,
    beforeDrag.y + beforeDrag.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(beforeDrag.x - 70, beforeDrag.y - 50, { steps: 8 });
  await page.mouse.up();
  const afterDrag = await todayPlanTrigger.boundingBox();
  if (!afterDrag) throw new Error("拖动后的今日计划悬浮窗不可见");
  expect(afterDrag.x).toBeLessThan(beforeDrag.x - 30);
  expect(afterDrag.y).toBeLessThan(beforeDrag.y - 20);
  await expect(page.getByRole("heading", { name: "今日计划" })).toHaveCount(0);
  await page.waitForTimeout(180);
  await todayPlanTrigger.click();
  await expect(page.getByRole("heading", { name: "今日计划" })).toBeVisible();
  await expect(page.getByLabel("开始时间")).toHaveCount(0);

  await page.getByRole("button", { name: "手动调整今日计划" }).click();
  await page.getByRole("button", { name: "保存今日计划" }).click();
  await expect(
    page.getByRole("progressbar", { name: "今日任务进度" }),
  ).toBeVisible();
  await page.getByRole("heading", { name: "手帐" }).click();
  await expect(
    page.getByRole("button", { name: "展开今日计划" }),
  ).toBeVisible();

  await page.getByRole("button", { exact: true, name: "开始" }).click();
  await expect(page.getByRole("timer")).toHaveAttribute(
    "aria-label",
    /已计时 0小时0分[1-9]\d*秒/,
    { timeout: 5_000 },
  );
  const focusMode = page.getByTestId("focus-mode");
  await expect(focusMode).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement))
    .toBe(null);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    focusMode.getByRole("button", { exact: true, name: "暂停" }),
  ).toBeVisible();
  await expect(page.getByLabel("本轮专注时间")).toHaveCount(0);
  await expect(
    page.getByRole("button", { exact: true, name: "完成" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "手动选择" })).toHaveCount(0);
  await page.getByRole("button", { exact: true, name: "暂停" }).click();
  await expect(
    page.getByRole("button", { exact: true, name: "继续" }),
  ).toBeVisible();
  await page.getByRole("button", { exact: true, name: "继续" }).click();
  await expect(focusMode).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement))
    .toBe(null);
  await page.getByRole("button", { exact: true, name: "暂停" }).click();

  await page.getByRole("button", { exact: true, name: "任务" }).click();
  await expect(
    page.getByRole("progressbar", { name: "媒介研究课程论文完成进度" }),
  ).toBeVisible();
  await expect(
    page.getByRole("progressbar", { name: "媒介研究课程论文截止倒计时" }),
  ).toBeVisible();
  const deadlineProgress = page.getByRole("progressbar", {
    name: "媒介研究课程论文截止倒计时",
  });
  await expect(deadlineProgress).toHaveClass(/justify-end/);
  await expect(
    page.getByText(`${deadline.getMonth() + 1}.${deadline.getDate()}`, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText(/总共已专注 \d+ 分钟/)).toBeVisible();
  await expect(page.getByLabel(/优先级/)).toHaveCount(0);
  const assistantPanel = page.getByRole("complementary", {
    name: "AI 对话调整",
  });
  await expect(assistantPanel).toBeVisible();
  const breakdownPanel = assistantPanel.locator(
    "xpath=preceding-sibling::ul[1]",
  );
  await page.mouse.wheel(0, 300);
  const assistantBounds = await assistantPanel.boundingBox();
  const breakdownBounds = await breakdownPanel.boundingBox();
  expect(assistantBounds).not.toBeNull();
  expect(breakdownBounds).not.toBeNull();
  expect(Math.abs(assistantBounds!.y - breakdownBounds!.y)).toBeLessThanOrEqual(
    1,
  );
  expect(
    Math.abs(assistantBounds!.height - breakdownBounds!.height),
  ).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "AI任务调整" }).click();
  await expect(assistantPanel).toBeHidden();
  await page.getByRole("button", { name: "AI任务调整" }).click();
  await expect(assistantPanel).toBeVisible();

  await page.getByRole("button", { name: "手动任务调整" }).click();
  await expect(assistantPanel).toBeHidden();
  await page.getByLabel("任务名称 2").fill("资料检索与核实");
  await page.getByLabel("任务名称 2").press("Tab");
  const manualRows = page.locator('[data-testid^="manual-subtask-"]');
  await manualRows.nth(2).scrollIntoViewIfNeeded();
  await page
    .getByRole("button", { name: "拖动 理解任务要求" })
    .dragTo(manualRows.nth(2));
  await expect(page.getByLabel("任务名称 3")).toHaveValue("理解任务要求");
  await page.getByRole("button", { name: "添加子任务" }).click();
  await expect(page.getByLabel("任务名称 9")).toHaveValue("新子任务");

  await page.getByRole("button", { name: "AI任务调整" }).click();
  await expect(assistantPanel).toBeVisible();
  await expect(page.getByText("资料检索与核实")).toBeVisible();
  await expect(page.getByRole("heading", { name: "PacePal" })).toBeVisible();
  await page.getByLabel("给 AI 助手的消息").fill("我已经完成了理解任务要求");
  await page.getByRole("button", { name: "发送" }).click();
  await expect(
    page.getByText(/我理解为.*“理解任务要求”.*已经完成/),
  ).toBeVisible();
  await expect(
    page.getByText(/我已将.*“理解任务要求”.*标记为完成.*重新计算后续安排/),
  ).toBeVisible();

  const retryPrompt = "请把下一步缩短为 20 分钟";
  let retryRequestCount = 0;
  await page.route("**/api/refine", async (route) => {
    const request = route.request().postDataJSON() as {
      assignment: { chatMessages: Array<{ content: string }> };
      message: string;
    };
    if (request.message !== retryPrompt) {
      await route.fallback();
      return;
    }

    retryRequestCount += 1;
    expect(
      request.assignment.chatMessages.some(
        (message) => message.content === retryPrompt,
      ),
    ).toBe(false);
    if (retryRequestCount === 1) {
      await route.fulfill({
        body: JSON.stringify({
          code: "provider_unavailable",
          error: "AI 服务暂时不可用，请稍后重试。",
          reason: "unavailable",
          retryable: true,
        }),
        contentType: "application/json",
        status: 503,
      });
      return;
    }
    await route.fallback();
  });

  await page.getByLabel("给 AI 助手的消息").fill(retryPrompt);
  await page.getByRole("button", { name: "发送" }).click();
  await expect(
    page.getByText("AI 服务暂时不可用，请稍后重试。 你的计划没有变化。"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "重试" })).toBeVisible();
  await expect(page.getByText(retryPrompt, { exact: true })).toHaveCount(1);

  await page.getByRole("button", { name: "重试" }).click();
  await expect.poll(() => retryRequestCount, { timeout: 3_000 }).toBe(2);
  await expect(page.getByRole("button", { name: "重试" })).toHaveCount(0);
  await expect(
    page.getByText("AI 服务暂时不可用，请稍后重试。 你的计划没有变化。"),
  ).toHaveCount(0);
  await expect(page.getByText(retryPrompt, { exact: true })).toHaveCount(1);
  await expect(page.getByText("正在分析进度与依赖…")).toHaveCount(0);

  await page.getByRole("button", { name: "日历" }).click();
  await expect(page.getByRole("heading", { name: "日历" })).toBeVisible();
  await expect(page.getByRole("button", { name: "上个月" })).toBeVisible();
  await expect(page.getByRole("button", { name: "下个月" })).toBeVisible();
  await expect(page.getByText("资料检索与核实").first()).toBeVisible();

  await page.reload();
  await expect(
    page.getByRole("heading", { exact: true, name: "任务" }),
  ).toBeVisible();
  await page.getByRole("button", { exact: true, name: "手帐" }).click();
  await expect(
    page.getByRole("button", { name: "展开今日计划" }),
  ).toBeVisible();
});

test("keeps multiple assignments and lets the user switch between them", async ({
  page,
}) => {
  await mockPlanningApi(page);
  await page.goto("/");
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  async function createAssignment(title: string, daysFromNow: number) {
    await page
      .getByRole("button", { name: /创建项目|新建项目/ })
      .first()
      .click();
    await page.getByLabel("项目名称").fill(title);
    const deadline = new Date();
    deadline.setDate(deadline.getDate() + daysFromNow);
    const value = `${deadline.getFullYear()}-${String(deadline.getMonth() + 1).padStart(2, "0")}-${String(deadline.getDate()).padStart(2, "0")}T18:00`;
    await page.getByLabel("截止时间").fill(value);
    await page.getByRole("button", { name: "创建项目" }).click();
  }

  await createAssignment("课程论文", 10);
  await createAssignment("项目汇报", 5);

  await expect(
    page.getByRole("heading", { exact: true, name: "任务" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /课程论文/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /项目汇报/ })).toBeVisible();
  await page.getByRole("button", { name: /课程论文/ }).click();
  await expect(page.getByText("课程论文").first()).toBeVisible();

  await expect(page.getByText("还没有任务拆解")).toBeVisible();
});

test("opens a calendar task in focus without automatic task selection or advancement", async ({
  page,
}) => {
  const focusRequests: Array<{
    assignment: {
      chatMessages: Array<{
        content: string;
        context?: string;
        subtaskId?: string;
      }>;
    };
    message: string;
    subtaskId: string;
  }> = [];
  await page.route("**/api/focus", async (route) => {
    const request = route
      .request()
      .postDataJSON() as (typeof focusRequests)[number];
    focusRequests.push(request);
    await route.fulfill({
      body: JSON.stringify({
        assistantMessage:
          request.subtaskId === "fin-1"
            ? "先把资料按来源分组，再提炼可以直接使用的结论。"
            : "可以沿用前一页的资料分组，先搭草稿骨架。",
        model: "deepseek/deepseek-v4.1-flash-1017",
        suggestion:
          request.subtaskId === "fin-1"
            ? {
                actionSteps: ["按来源整理资料", "提炼三条核心结论"],
                notesAppend: "AI 建议：先分组，再提炼结论。",
              }
            : null,
        usage: {
          cacheReadTokens: 0,
          inputTokens: 0,
          outputTokens: 0,
          reasoningTokens: 0,
          totalTokens: 0,
        },
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "开始新的任务计划" }),
  ).toBeVisible();
  await page.evaluate(() => {
    const now = new Date();
    const dateKey = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const today = dateKey(now);
    const tomorrowDate = new Date(now);
    tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const tomorrow = dateKey(tomorrowDate);
    const deadlineDate = new Date(now);
    deadlineDate.setDate(deadlineDate.getDate() + 7);
    const deadline = `${dateKey(deadlineDate)}T18:00`;
    const task = (id: string, title: string, dependencies: string[] = []) => ({
      actualMinutes: 0,
      activeSince: null,
      completionCriteria: `${title}已完成`,
      dependencies,
      description: title,
      id,
      postponedUntil: null,
      status: "todo",
      title,
    });
    const assignment = (
      id: string,
      title: string,
      tasks: ReturnType<typeof task>[],
      dates: string[],
    ) => ({
      chatMessages: [],
      checkIn: { availableMinutes: 30 },
      createdAt: now.toISOString(),
      deadline,
      deliverable: "",
      id,
      requirements: "",
      schedule: tasks.map((item, index) => ({
        date: dates[index]!,
        id: `block-${item.id}`,
        locked: true,
        order: index,
        subtaskId: item.id,
      })),
      scheduleNotice: "",
      scheduleVersion: 3,
      status: "scheduled",
      subtasks: tasks,
      title,
    });
    const actTasks = [
      task("act-1", "完成 ACT 今日练习"),
      task("act-2", "复盘 ACT 今日错题", ["act-1"]),
    ];
    const finTasks = [
      task("fin-prerequisite", "FIN 未排入今日的前置项"),
      task("fin-1", "整理 FIN 今日资料", ["fin-prerequisite"]),
      task("fin-2", "完成 FIN 今日草稿", ["fin-prerequisite", "fin-1"]),
      task("fin-3", "校对 FIN 明日内容", ["fin-2"]),
    ];
    window.localStorage.clear();
    window.localStorage.setItem(
      "pacepal:app-state:v1",
      JSON.stringify({
        assignments: [
          assignment("act", "ACT", actTasks, [today, today]),
          assignment("fin", "FIN", finTasks, [
            tomorrow,
            today,
            today,
            tomorrow,
          ]),
        ],
        focusSelection: null,
        selectedAssignmentId: "act",
        version: 2,
      }),
    );
  });
  await page.reload();
  await page.getByRole("button", { exact: true, name: "手帐" }).click();
  await expect(
    page.getByRole("heading", { name: "请从日历选择一个子任务" }),
  ).toBeVisible();
  await expect(page.getByLabel("今日专注项目")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "手动选择" })).toHaveCount(0);

  await page.getByRole("button", { exact: true, name: "日历" }).click();
  await page
    .getByRole("button", { name: /整理 FIN 今日资料，属于FIN/ })
    .click();
  await expect(
    page.getByRole("heading", { exact: true, name: "整理 FIN 今日资料" }),
  ).toBeVisible();
  await expect(page.getByText("FIN", { exact: true })).toBeVisible();
  const projectSwitcher = page.getByRole("button", {
    exact: true,
    name: "切换大项目：FIN",
  });
  await expect(projectSwitcher).toBeVisible();
  await projectSwitcher.click();
  const projectMenu = page.getByRole("menu", { name: "选择大项目" });
  await expect(
    projectMenu.getByRole("menuitem", { name: "ACT" }),
  ).toBeVisible();
  await expect(
    projectMenu.getByRole("menuitem", { name: "FIN" }),
  ).toBeVisible();
  await projectMenu.getByRole("menuitem", { name: "ACT" }).click();
  await expect(
    page.getByRole("heading", { exact: true, name: "完成 ACT 今日练习" }),
  ).toBeVisible();
  await page
    .getByRole("button", { exact: true, name: "切换大项目：ACT" })
    .click();
  await page
    .getByRole("menu", { name: "选择大项目" })
    .getByRole("menuitem", { name: "FIN" })
    .click();
  await expect(
    page.getByRole("heading", { exact: true, name: "整理 FIN 今日资料" }),
  ).toBeVisible();
  const taskSwitcher = page.getByRole("button", {
    exact: true,
    name: "切换子任务：整理 FIN 今日资料",
  });
  await taskSwitcher.click();
  const taskMenu = page.getByRole("menu", { name: "选择子任务" });
  await expect(
    taskMenu.getByRole("menuitem", { name: "完成 FIN 今日草稿" }),
  ).toBeVisible();
  await taskMenu.getByRole("menuitem", { name: "完成 FIN 今日草稿" }).click();
  await expect(
    page.getByRole("heading", { exact: true, name: "完成 FIN 今日草稿" }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      exact: true,
      name: "切换子任务：完成 FIN 今日草稿",
    })
    .click();
  await page
    .getByRole("menu", { name: "选择子任务" })
    .getByRole("menuitem", { name: "整理 FIN 今日资料" })
    .click();
  await expect(
    page.getByRole("heading", { exact: true, name: "整理 FIN 今日资料" }),
  ).toBeVisible();
  await expect(page.getByRole("timer")).toHaveAttribute(
    "aria-label",
    "已计时 0小时0分0秒",
  );
  await expect(page.getByRole("button", { name: "开始" })).toBeVisible();
  await expect(page.getByText("2 / 4", { exact: true })).toBeVisible();
  const notesBounds = await page.getByLabel("随手记").boundingBox();
  const actionBounds = await page
    .getByRole("heading", { exact: true, name: "行动步骤" })
    .boundingBox();
  expect(notesBounds).not.toBeNull();
  expect(actionBounds).not.toBeNull();
  expect(notesBounds!.x).toBeLessThan(actionBounds!.x);
  expect(notesBounds!.height).toBeGreaterThan(300);
  await expect(page.getByText("本页子任务", { exact: true })).toHaveCount(0);
  await expect(
    page.getByText("把下一步写得足够小，开始会更轻松。", {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(page.getByText("准备开始", { exact: true })).toHaveCount(0);
  await expect(
    page.getByText("记录想法、进展，或请 AI 帮你整理润色", {
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "下一页子任务" }).click();
  await expect(
    page.getByRole("heading", { exact: true, name: "完成 FIN 今日草稿" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "上一页子任务" }).click();
  await expect(
    page.getByRole("heading", { exact: true, name: "整理 FIN 今日资料" }),
  ).toBeVisible();
  await page.getByLabel("随手记").fill("先核对资料出处，再整理结论。");

  await page.getByRole("button", { name: "打开手帐 AI" }).click();
  const focusAssistant = page.getByRole("complementary", {
    name: "手帐 AI 助手",
  });
  await expect(focusAssistant).toBeVisible();
  const initialAssistantBounds = await focusAssistant.boundingBox();
  const resizeHandle = focusAssistant.getByRole("button", {
    name: "调整 AI 窗口大小",
  });
  const resizeBounds = await resizeHandle.boundingBox();
  expect(initialAssistantBounds).not.toBeNull();
  expect(resizeBounds).not.toBeNull();
  await page.mouse.move(
    resizeBounds!.x + resizeBounds!.width / 2,
    resizeBounds!.y + resizeBounds!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(resizeBounds!.x - 40, resizeBounds!.y - 50, {
    steps: 5,
  });
  await page.mouse.up();
  await expect
    .poll(async () => (await focusAssistant.boundingBox())?.width)
    .toBeLessThan(initialAssistantBounds!.width);

  const assistantBeforeDrag = await focusAssistant.boundingBox();
  const dragHandle = focusAssistant.getByTitle("拖动 AI 窗口");
  const dragBounds = await dragHandle.boundingBox();
  expect(assistantBeforeDrag).not.toBeNull();
  expect(dragBounds).not.toBeNull();
  await page.mouse.move(dragBounds!.x + 120, dragBounds!.y + 20);
  await page.mouse.down();
  await page.mouse.move(dragBounds!.x + 150, dragBounds!.y + 45, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => (await focusAssistant.boundingBox())?.x)
    .toBeGreaterThan(assistantBeforeDrag!.x);

  await focusAssistant
    .getByLabel("给手帐 AI 的消息")
    .fill("帮我把资料整理拆成行动步骤");
  await focusAssistant.getByRole("button", { name: "发送给手帐 AI" }).click();
  await expect(
    focusAssistant.getByText("先把资料按来源分组，再提炼可以直接使用的结论。"),
  ).toBeVisible();
  await expect(page.getByText("按来源整理资料", { exact: true })).toHaveCount(
    0,
  );
  await focusAssistant.getByRole("button", { name: "应用到手帐" }).click();
  await expect(page.getByText("按来源整理资料", { exact: true })).toBeVisible();
  await expect(page.getByLabel("随手记")).toHaveValue(
    /AI 建议：先分组，再提炼结论。/,
  );
  await focusAssistant.getByRole("button", { name: "折叠手帐 AI" }).click();
  await expect(focusAssistant).toBeHidden();

  await page.getByRole("button", { name: "下一页子任务" }).click();
  await expect(
    page.getByRole("heading", { exact: true, name: "完成 FIN 今日草稿" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "打开手帐 AI" }).click();
  const nextTaskAssistant = page.getByRole("complementary", {
    name: "手帐 AI 助手",
  });
  await expect(
    nextTaskAssistant.getByText(
      "先把资料按来源分组，再提炼可以直接使用的结论。",
    ),
  ).toBeVisible();
  await nextTaskAssistant
    .getByLabel("给手帐 AI 的消息")
    .fill("沿用刚才的思路，下一步怎么做？");
  await nextTaskAssistant
    .getByRole("button", { name: "发送给手帐 AI" })
    .click();
  await expect(
    nextTaskAssistant.getByText("可以沿用前一页的资料分组，先搭草稿骨架。"),
  ).toBeVisible();
  await expect.poll(() => focusRequests.length).toBe(2);
  expect(
    focusRequests[1]!.assignment.chatMessages.some(
      (message) =>
        message.subtaskId === "fin-1" &&
        message.content === "先把资料按来源分组，再提炼可以直接使用的结论。",
    ),
  ).toBe(true);
  await nextTaskAssistant.getByRole("button", { name: "折叠手帐 AI" }).click();
  await page.getByRole("button", { name: "上一页子任务" }).click();

  await page.getByRole("button", { name: "展开今日计划" }).click();
  const todayPlanProjectColors = await page
    .locator("[data-today-project-color]")
    .evaluateAll((items) =>
      items.reduce<Record<string, string>>((colors, item) => {
        const projectId = item.getAttribute("data-today-project-color");
        if (projectId)
          colors[projectId] = getComputedStyle(item).backgroundColor;
        return colors;
      }, {}),
    );
  expect(todayPlanProjectColors.act).toBeTruthy();
  expect(todayPlanProjectColors.fin).toBeTruthy();
  expect(todayPlanProjectColors.act).not.toBe(todayPlanProjectColors.fin);
  await page.getByRole("button", { name: "收起今日计划" }).click();

  await page.getByRole("button", { exact: true, name: "开始" }).click();
  await expect(page.getByRole("timer")).toHaveAttribute(
    "aria-label",
    /已计时 0小时0分[1-9]\d*秒/,
    { timeout: 5_000 },
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { exact: true, name: "暂停" }).click();
  await expect(page.getByRole("button", { name: "继续" })).toBeVisible();
  await page.getByRole("button", { exact: true, name: "完成" }).click();
  await expect(
    page.getByRole("button", { exact: true, name: "恢复未完成" }),
  ).toBeVisible();
  const completedTimerLabel = await page
    .getByRole("timer")
    .getAttribute("aria-label");
  expect(completedTimerLabel).toMatch(/已计时 0小时0分[1-9]\d*秒/);
  await expect(page.getByText("倒计时", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { exact: true, name: "← 日历" }).click();
  await expect(
    page.getByRole("heading", { exact: true, name: "日历" }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const state = JSON.parse(
          window.localStorage.getItem("pacepal:app-state:v1") ?? "{}",
        ) as {
          assignments?: Array<{
            id: string;
            subtasks: Array<{ id: string; status: string }>;
          }>;
        };
        return state.assignments
          ?.find((assignment) => assignment.id === "fin")
          ?.subtasks.find((task) => task.id === "fin-1")?.status;
      }),
    )
    .toBe("completed");

  const completedCalendarTask = page.getByRole("button", {
    name: /整理 FIN 今日资料，属于FIN.*已完成/,
  });
  await expect(completedCalendarTask).toBeVisible();
  await expect(completedCalendarTask.locator(".line-through")).toBeVisible();
  await completedCalendarTask.click();
  await expect(
    page.getByRole("heading", { exact: true, name: "整理 FIN 今日资料" }),
  ).toBeVisible();
  await expect(page.getByLabel("随手记")).toHaveValue(
    /先核对资料出处，再整理结论。[\s\S]*AI 建议：先分组，再提炼结论。/,
  );
  await expect(page.getByRole("timer")).toHaveAttribute(
    "aria-label",
    completedTimerLabel!,
  );
  await page
    .getByLabel("随手记")
    .fill("资料结论已经整理完成，图表版权仍需确认。");
  await page.getByRole("button", { exact: true, name: "恢复未完成" }).click();
  await expect(
    page.getByRole("button", { exact: true, name: "继续" }),
  ).toBeVisible();
  await page.getByRole("button", { exact: true, name: "← 日历" }).click();
  await expect(
    page.getByRole("button", { name: /整理 FIN 今日资料，属于FIN/ }),
  ).not.toHaveAccessibleName(/已完成/);
});

test("grows busy calendar weeks, supports drag scheduling and ordering, and distinguishes weekends", async ({
  page,
}) => {
  const subtasks = fixtureTasks().slice(0, 5);
  await page.goto("/");
  const { todayKey, tomorrowKey } = await page.evaluate((tasks) => {
    const today = new Date();
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const nextKey = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
    window.localStorage.setItem(
      "pacepal:app-state:v1",
      JSON.stringify({
        assignments: [
          {
            chatMessages: [],
            checkIn: { availableMinutes: 30 },
            createdAt: new Date().toISOString(),
            deadline: `${key}T18:00`,
            deliverable: "",
            id: "calendar-scroll-assignment",
            requirements: "",
            schedule: tasks.map((task, index) => ({
              date: key,
              id: `calendar-block-${index + 1}`,
              locked: false,
              order: index,
              subtaskId: task.id,
            })),
            scheduleNotice: "",
            scheduleVersion: 3,
            status: "scheduled",
            subtasks: tasks,
            title: "日历滚动测试",
          },
        ],
        selectedAssignmentId: "calendar-scroll-assignment",
        version: 2,
      }),
    );
    return { todayKey: key, tomorrowKey: nextKey };
  }, subtasks);
  await page.reload();
  await page.getByRole("button", { exact: true, name: "日历" }).click();

  const events = page.locator(`[data-calendar-events="${todayKey}"]`);
  const deadlineCard = events.locator(
    '[data-assignment-deadline="calendar-scroll-assignment"]',
  );
  await expect(deadlineCard).toHaveAccessibleName("日历滚动测试 DDL，不可拖动");
  await expect(deadlineCard).toHaveAttribute("draggable", "false");
  await expect
    .poll(() =>
      events.evaluate(
        (element) =>
          element.firstElementChild?.getAttribute("data-assignment-deadline") ??
          null,
      ),
    )
    .toBe("calendar-scroll-assignment");
  await expect(events.locator("button")).toHaveCount(5);
  await expect(events.locator("button").first()).not.toHaveAccessibleName(
    /^\d{2}:\d{2}/,
  );
  await expect(page.getByText(/还有 \d+ 项/)).toHaveCount(0);
  await expect(events).not.toHaveClass(/overflow-y-auto/);
  await expect
    .poll(() =>
      events.evaluate(
        (element) => element.scrollHeight === element.clientHeight,
      ),
    )
    .toBe(true);

  await page.evaluate(() => window.scrollTo(0, 0));
  await events.hover();
  await page.mouse.wheel(0, 180);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(0);

  await dragCalendarTask(
    page,
    page.getByRole("button", { name: /理解任务要求/ }),
    page.locator(`[data-date="${tomorrowKey}"]`),
  );
  await expect(
    page
      .locator(`[data-calendar-events="${tomorrowKey}"]`)
      .getByRole("button", {
        name: /理解任务要求/,
      }),
  ).toBeVisible();
  await expect(page.locator('[data-deadline-warning="true"]')).toContainText(
    "安排在“日历滚动测试”的 DDL 之后",
  );

  const secondTask = events.getByRole("button", { name: /确定完成思路/ });
  await dragCalendarTask(
    page,
    events.getByRole("button", { name: /完成详细大纲/ }),
    secondTask,
    { x: 12, y: 4 },
  );
  await expect
    .poll(() =>
      events
        .locator("button")
        .evaluateAll((buttons) =>
          buttons.map((button) => button.getAttribute("aria-label")),
        ),
    )
    .toEqual([
      expect.stringContaining("完成详细大纲"),
      expect.stringContaining("确定完成思路"),
      expect.stringContaining("收集并筛选必要资料"),
      expect.stringContaining("整理要点与证据"),
    ]);
  await expect(page.locator("[data-project-span]")).toHaveCount(0);

  const cellStyles = await page.locator("[data-date]").evaluateAll((cells) => {
    const currentMonth = new Date().getMonth();
    const values = cells.map((cell) => {
      const date = new Date(`${cell.getAttribute("data-date")}T12:00:00`);
      return {
        cellClass: cell.className,
        currentMonth: date.getMonth() === currentMonth,
        numberClass: cell.querySelector("time")?.className ?? "",
        weekend: date.getDay() === 0 || date.getDay() === 6,
      };
    });
    return {
      adjacentWeekday: values.find(
        (value) => !value.currentMonth && !value.weekend,
      ),
      weekend: values.find((value) => value.currentMonth && value.weekend),
    };
  });

  expect(cellStyles.weekend?.cellClass).toContain("bg-slate-100/90");
  expect(cellStyles.weekend?.numberClass).toContain("text-slate-700");
  expect(cellStyles.weekend?.numberClass).not.toContain("text-slate-400");
  expect(cellStyles.adjacentWeekday?.cellClass).toContain("bg-white/90");
  expect(cellStyles.adjacentWeekday?.cellClass).not.toContain("opacity-45");
  expect(cellStyles.adjacentWeekday?.numberClass).toContain("text-slate-400");
});

test("lets the user manually create detailed tasks before chatting with AI", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  await page.getByRole("button", { name: "创建项目" }).click();
  await page.getByLabel("项目名称").fill("手动规划项目");
  const deadline = new Date();
  deadline.setDate(deadline.getDate() + 7);
  await page
    .getByLabel("截止时间")
    .fill(
      `${deadline.getFullYear()}-${String(deadline.getMonth() + 1).padStart(2, "0")}-${String(deadline.getDate()).padStart(2, "0")}T18:00`,
    );
  await page.getByRole("button", { name: "创建项目" }).click();

  await expect(
    page.getByRole("button", { name: "手动任务调整" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "手动任务调整" }).click();
  await expect(
    page.getByRole("heading", { name: "手动添加详细任务" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "从第一个可执行步骤开始，之后可以继续添加、调整顺序，或再让 AI 补充计划。",
    ),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "添加第一个详细任务" }).click();
  await expect(page.getByLabel("任务名称 1")).toHaveValue("新子任务");
  await expect(page.getByLabel("具体行动 1")).toHaveCount(0);
  await expect(page.getByLabel("完成标准 1")).toHaveCount(0);
  await expect(page.getByText("写下完成这一步需要做什么")).toHaveCount(0);
  await expect(page.getByText("完成这一步的目标")).toHaveCount(0);
  await page.getByLabel("任务名称 1").fill("明确项目范围");
  await page.getByRole("button", { name: "添加子任务" }).click();
  await expect(page.getByLabel("任务名称 1")).toHaveValue("明确项目范围");
  await expect(page.getByLabel("任务名称 2")).toHaveValue("新子任务");
});

test("reports the configured production model", async ({ request }) => {
  const response = await request.get("/api/health");

  expect(response.ok()).toBe(true);
  await expect(response.json()).resolves.toEqual({
    app: "PacePal",
    commitSha: null,
    planningModel: "deepseek/deepseek-v4.1-flash-1017",
    provider: "vercel-ai-gateway",
    status: "ok",
  });
});

test("shows model unavailable without creating a fallback plan", async ({
  page,
}) => {
  await page.route("**/api/plan", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        code: "provider_unavailable",
        error: "AI 服务暂时不可用，请稍后重试。",
        reason: "unavailable",
        retryable: true,
      }),
      contentType: "application/json",
      status: 503,
    });
  });
  await page.goto("/");
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  await page.getByRole("button", { name: "创建项目" }).click();
  await page.getByLabel("项目名称").fill("课程论文");
  const deadline = new Date();
  deadline.setDate(deadline.getDate() + 7);
  await page
    .getByLabel("截止时间")
    .fill(
      `${deadline.getFullYear()}-${String(deadline.getMonth() + 1).padStart(2, "0")}-${String(deadline.getDate()).padStart(2, "0")}T18:00`,
    );
  await page.getByRole("button", { name: "创建项目" }).click();
  await page
    .getByLabel("给 AI 助手的消息")
    .fill("完成一篇课程报告，需要资料整理、初稿和复核。");
  await page.getByRole("button", { name: "发送" }).click();

  await expect(
    page.getByText("AI 服务暂时不可用，请稍后重试。 你的计划没有变化。"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "重试" })).toBeVisible();
  await expect(page.getByText("还没有任务拆解")).toBeVisible();
  await expect(page.getByText("等待与 AI 对话后生成任务拆解")).toHaveCount(0);
});

test("asks one clarification without creating a fabricated plan", async ({
  page,
}) => {
  await page.route("**/api/plan", async (route) => {
    await route.fulfill({
      body: JSON.stringify({
        model: "deepseek/deepseek-v4.1-flash-1017",
        usage: {
          inputTokens: 100,
          outputTokens: 40,
          reasoningTokens: 10,
          cacheReadTokens: 0,
          totalTokens: 140,
        },
        needsClarification: true,
        language: "zh",
        assistantMessage:
          "这个课程项目最终需要提交什么成果，例如论文、展示还是软件？",
        assumptions: [],
        planVersion: 1,
        planHistory: [],
        subtasks: [],
      }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.goto("/");
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  await page.getByRole("button", { name: "创建项目" }).click();
  await page.getByLabel("项目名称").fill("课程项目");
  const deadline = new Date();
  deadline.setDate(deadline.getDate() + 7);
  await page
    .getByLabel("截止时间")
    .fill(
      `${deadline.getFullYear()}-${String(deadline.getMonth() + 1).padStart(2, "0")}-${String(deadline.getDate()).padStart(2, "0")}T18:00`,
    );
  await page.getByRole("button", { name: "创建项目" }).click();
  await page
    .getByLabel("给 AI 助手的消息")
    .fill("下周前要完成，但目前还不知道具体成果形式。");
  await page.getByRole("button", { name: "发送" }).click();

  await expect(
    page.getByText(
      "这个课程项目最终需要提交什么成果，例如论文、展示还是软件？",
    ),
  ).toBeVisible();
  await expect(page.getByText("还没有任务拆解")).toBeVisible();
  await expect(page.getByRole("heading", { name: "理解任务要求" })).toHaveCount(
    0,
  );
});

test("shows the local storage account state when cloud is not configured", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "本机保存" }).click();

  await expect(page.getByRole("heading", { name: "本机保存" })).toBeVisible();
});
