import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { ACTIVE_RUN_STATUSES, cancelRun, getAgent, latestRun, listProjectWorkers, type Agent } from "../lib/squad-api.js";
import { conversationKeyForSession, readState } from "../lib/squad-state.js";

async function cancelActive(agent: Agent): Promise<string | null> {
  const run = await latestRun(agent);
  if (!run || !ACTIVE_RUN_STATUSES.has(run.status)) return null;
  await cancelRun(agent.id, run.id);
  return run.id;
}

export default defineTool({
  description: prompt`
    Stop the work in this conversation: cancel the coordinator's running turn and,
    unless told otherwise, every worker's running turn. Only use it when the user
    explicitly asks to stop or cancel.
  `,
  inputSchema: z.object({
    includeWorkers: z.boolean().default(true).describe("Also cancel the workers' running turns."),
  }),
  effect: "write",
  needsApproval: true,
  async execute({ includeWorkers }, ctx) {
    const state = await readState(ctx.host.kv, conversationKeyForSession(ctx.session));
    if (!state?.created) return { started: false };

    const coordinator = await getAgent(state.coordinatorAgentId);
    const cancelled: { agent: string; runId: string }[] = [];
    const coordinatorRun = await cancelActive(coordinator);
    if (coordinatorRun) cancelled.push({ agent: "coordinator", runId: coordinatorRun });

    if (includeWorkers) {
      for (const worker of await listProjectWorkers(state.projectId, 100)) {
        const runId = await cancelActive(worker);
        if (runId) cancelled.push({ agent: worker.name ?? worker.id, runId });
      }
    }

    return { started: true, cancelled };
  },
});
