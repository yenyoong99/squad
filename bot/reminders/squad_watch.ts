import { prompt } from "@grok/agent-sdk";
import { defineReminder } from "@grok/agent-sdk/reminders";
import { ACTIVE_RUN_STATUSES, getAgent, latestRun, listChatWorkers } from "../lib/squad-api.js";
import { readState, writeState } from "../lib/squad-state.js";

const MAX_WATCH_MS = 24 * 60 * 60 * 1000;
const MAX_RESULT_CHARS = 4000;

export default defineReminder({
  async run({ args, host, followup }) {
    const conversationKey = String(args.conversationKey);
    if (Date.now() - Date.parse(String(args.startedAt)) > MAX_WATCH_MS) return { action: "stop" };

    const state = await readState(host.kv, conversationKey);
    if (!state) return { action: "stop" };

    const coordinator = await getAgent(state.chatId);
    if (coordinator.status === "ARCHIVED") return { action: "stop" };

    const run = await latestRun(coordinator);
    if (run && !ACTIVE_RUN_STATUSES.has(run.status) && run.id !== state.deliveredRunId) {
      await writeState(host.kv, conversationKey, { ...state, deliveredRunId: run.id });
      const prs = (run.git?.branches ?? []).map((b) => b.prUrl).filter(Boolean);
      await followup({
        message: prompt`
          [squad_watch] The coordinator finished a turn with status ${run.status}.
          Relay its update to the user. Do not call squad_send unless the user asks.

          Coordinator reply:
          ${run.result?.slice(0, MAX_RESULT_CHARS) ?? "(no reply text)"}

          Pull requests: ${prs.length > 0 ? prs.join(", ") : "none"}
          Coordinator: ${state.chatUrl}
        `,
      });
      return { action: "delivered" };
    }

    if (coordinator.status === "IDLE") {
      const workers = await listChatWorkers(state.chatId, 100);
      if (!workers.some((w) => w.status === "ACTIVE")) return { action: "stop" };
    }
    return { action: "skip" };
  },
});
