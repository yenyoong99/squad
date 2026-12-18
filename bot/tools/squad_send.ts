import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  ACTIVE_RUN_STATUSES,
  SquadApiError,
  getAgent,
  latestRun,
  messageChat,
  steerAgent,
} from "../lib/squad-api.js";
import { conversationKeyForSession, readState, writeState } from "../lib/squad-state.js";
import squadWatch from "../reminders/squad_watch.js";

export default defineTool({
  description: prompt`
    Hand a task, follow-up, or correction to this conversation's coordinator agent.
    The coordinator plans the work and delegates it to worker agents in the team's
    Cursor Project. The first call in a conversation opens the coordinator; later
    calls continue it. While the coordinator is busy, the message is steered into
    its running turn. Write the message as a complete brief the coordinator can act
    on alone: goal, repository, constraints, and what "done" means.
  `,
  inputSchema: z.object({
    message: z.string().min(1).describe("The full brief or follow-up for the coordinator."),
  }),
  effect: "write",
  needsApproval: true,
  async execute({ message }, ctx) {
    const conversationKey = conversationKeyForSession(ctx.session);
    const state = await readState(ctx.host.kv, conversationKey);

    let delivery: "new_run" | "steered" | "queued" = "new_run";
    let runId: string | undefined;
    let chatId = state?.chatId;
    let chatUrl = state?.chatUrl;

    const coordinatorBusy = state
      ? ACTIVE_RUN_STATUSES.has((await latestRun(await getAgent(state.chatId)))?.status ?? "")
      : false;

    if (state && coordinatorBusy) {
      const steer = await steerAgent(state.chatId, message);
      delivery = steer.delivery;
      runId = steer.runId;
    } else {
      try {
        const res = await messageChat(conversationKey, message);
        chatId = res.chat.id;
        chatUrl = res.chat.url;
        runId = res.run.id;
      } catch (err) {
        if (!(err instanceof SquadApiError && err.code === "agent_busy" && state)) throw err;
        const steer = await steerAgent(state.chatId, message);
        delivery = steer.delivery;
        runId = steer.runId;
      }
    }

    await writeState(ctx.host.kv, conversationKey, {
      chatId: chatId!,
      chatUrl: chatUrl!,
      deliveredRunId: state?.deliveredRunId,
    });

    const continuationToken = ctx.session.continuationKey;
    const reminders = ctx.host.reminders;
    let watching = false;
    if (continuationToken && reminders) {
      const existing = await reminders.list({ purpose: "squad_watch", continuationToken });
      watching = existing.some((r) => r.status === "armed");
      if (!watching) {
        await reminders.create({
          purpose: "squad_watch",
          channelId: ctx.session.channelId,
          continuationToken,
          every: "2m",
          handler: squadWatch,
          args: { conversationKey, startedAt: new Date().toISOString() },
        });
        watching = true;
      }
    }

    return { chatUrl: chatUrl!, runId: runId ?? null, delivery, watching };
  },
});
