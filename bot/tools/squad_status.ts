import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { ACTIVE_RUN_STATUSES, getAgent, latestRun, listProjectWorkers, type Run } from "../lib/squad-api.js";
import { conversationKeyForSession, readState, writeState } from "../lib/squad-state.js";

const MAX_RESULT_CHARS = 4000;

function prLinks(run: Run | undefined) {
  return (run?.git?.branches ?? []).map((b) => ({
    repo: b.repoUrl,
    branch: b.branch ?? null,
    prUrl: b.prUrl ?? null,
  }));
}

export default defineTool({
  description: prompt`
    Show this conversation's coordinator and its worker agents: status, the
    coordinator's latest reply, and pushed branches and pull requests. Use it when
    the user asks about progress, results, or what the team is doing.
  `,
  inputSchema: z.object({}),
  effect: "read",
  async execute(_input, ctx) {
    const conversationKey = conversationKeyForSession(ctx.session);
    const state = await readState(ctx.host.kv, conversationKey);
    if (!state?.created) return { started: false };

    const coordinator = await getAgent(state.coordinatorAgentId);
    const run = await latestRun(coordinator);
    const runDone = run !== undefined && !ACTIVE_RUN_STATUSES.has(run.status);
    if (runDone && run.result !== undefined && run.id !== state.deliveredRunId) {
      await writeState(ctx.host.kv, conversationKey, { ...state, deliveredRunId: run.id });
    }

    const workers = await listProjectWorkers(state.projectId);
    const workerRows = await Promise.all(
      workers.map(async (w) => {
        const wRun = await latestRun(w);
        return {
          name: w.name ?? w.id,
          status: w.status,
          runStatus: wRun?.status ?? null,
          url: w.url,
          prs: prLinks(wRun),
        };
      }),
    );

    return {
      started: true,
      coordinator: {
        status: coordinator.status,
        url: state.url,
        latestRunStatus: run?.status ?? null,
        latestReply: run?.result?.slice(0, MAX_RESULT_CHARS) ?? null,
        prs: prLinks(run),
      },
      workers: workerRows,
    };
  },
});
