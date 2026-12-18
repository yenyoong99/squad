import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  ACTIVE_RUN_STATUSES,
  SquadApiError,
  createProject,
  followUp,
  getAgent,
  getProject,
  latestRun,
  newProjectId,
  steerAgent,
} from "../lib/squad-api.js";
import { conversationKeyForSession, deleteState, readState, writeState, type SquadState } from "../lib/squad-state.js";
import squadWatch from "../reminders/squad_watch.js";

function projectName(message: string) {
  const firstLine = message.split("\n")[0].trim();
  return `Teams: ${firstLine.length > 80 ? `${firstLine.slice(0, 79)}…` : firstLine}`;
}

type Delivery = "new_project" | "new_run" | "steered" | "queued";

async function sendToCoordinator(agentId: string, message: string): Promise<{ delivery: Delivery; runId?: string }> {
  const busy = ACTIVE_RUN_STATUSES.has((await latestRun(await getAgent(agentId)))?.status ?? "");
  if (!busy) {
    try {
      const res = await followUp(agentId, message);
      return { delivery: "new_run", runId: res.run.id };
    } catch (err) {
      if (!(err instanceof SquadApiError && err.code === "agent_busy")) throw err;
    }
  }
  const steer = await steerAgent(agentId, message);
  return { delivery: steer.delivery, runId: steer.runId };
}

export default defineTool({
  description: prompt`
    Hand a task, follow-up, or correction to this conversation's coordinator agent.
    The first call in a conversation creates a Cursor Project whose coordinator plans
    the work and delegates it to worker agents; later calls continue that coordinator.
    While the coordinator is busy, the message is steered into its running turn.
    Write the message as a complete brief the coordinator can act on alone: goal,
    repository, constraints, and what "done" means.
  `,
  inputSchema: z.object({
    message: z.string().min(1).describe("The full brief or follow-up for the coordinator."),
  }),
  effect: "write",
  needsApproval: true,
  async execute({ message }, ctx) {
    const kv = ctx.host.kv;
    const conversationKey = conversationKeyForSession(ctx.session);
    let state = await readState(kv, conversationKey);

    if (state?.created && (await getAgent(state.coordinatorAgentId)).status === "ARCHIVED") {
      state = undefined;
    }

    let result: { delivery: Delivery; runId?: string };
    if (!state || !state.created) {
      const projectId = state?.projectId ?? newProjectId();
      const pending: SquadState = { projectId, coordinatorAgentId: projectId, url: "", created: false };
      await writeState(kv, conversationKey, pending);
      try {
        const res = await createProject(projectId, projectName(message), message);
        state = { ...pending, coordinatorAgentId: res.project.coordinatorAgentId, url: res.project.url, created: true };
        result = { delivery: "new_project", runId: res.run.id };
      } catch (err) {
        if (!(err instanceof SquadApiError && err.code === "project_id_conflict")) {
          await deleteState(kv, conversationKey);
          throw err;
        }
        // An earlier attempt created the Project, and its prompt already carried this message.
        const project = await getProject(projectId);
        state = { ...pending, coordinatorAgentId: project.coordinatorAgentId, url: project.url, created: true };
        result = { delivery: "new_project" };
      }
      await writeState(kv, conversationKey, state);
    } else {
      result = await sendToCoordinator(state.coordinatorAgentId, message);
    }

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

    return { projectUrl: state.url, runId: result.runId ?? null, delivery: result.delivery, watching };
  },
});
