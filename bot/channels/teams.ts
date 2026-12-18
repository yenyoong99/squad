import { teamsChannel, type TeamsAccessPolicy } from "@grok/agent-sdk/channels/teams";
import { ownerOnly } from "../lib/teams-allowlist.js";

const policy: TeamsAccessPolicy = { respondTo: "author" };

export default teamsChannel({
  reply: { mode: "stream" },
  toolApprovals: true,
  policy,
  onAppMention: ownerOnly("mention", policy),
  onDirectMessage: ownerOnly("directMessage", policy),
  toolLabels: {
    squad_send: "Briefing the coordinator",
    squad_status: "Checking the agent team",
    squad_stop: "Stopping the agent team",
  },
  welcome:
    "Hi, I'm agent-squad. Message me (or @mention me in a channel) with a coding task and I'll hand it to a coordinator agent that runs a team of Cursor cloud agents. Ask me for progress anytime.",
});
