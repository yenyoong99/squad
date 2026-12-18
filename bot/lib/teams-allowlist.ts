import {
  defaultTeamsDispatch,
  type TeamsAccessPolicy,
  type TeamsMessageHandler,
} from "@grok/agent-sdk/channels/teams";

const REFUSAL_COOLDOWN_MS = 24 * 60 * 60 * 1000;

// Comma-separated Entra object ids. Read per message: hosted secrets are not in process.env at load time.
function allowedUsers(): Set<string> {
  return new Set(
    (process.env.SQUAD_ALLOWED_TEAMS_USERS ?? "")
      .split(",")
      .map((id) => id.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function ownerOnly(engagement: "mention" | "directMessage", policy: TeamsAccessPolicy): TeamsMessageHandler {
  return async ({ thread, host }, message) => {
    const objectId = message.author.aadObjectId?.toLowerCase();
    if (objectId && allowedUsers().has(objectId)) {
      return defaultTeamsDispatch(message, engagement, { policy });
    }

    const refusalKey = `refused:${message.author.id}`;
    const last = (await host.kv.get(refusalKey)) as number | undefined;
    if (last === undefined || Date.now() - last > REFUSAL_COOLDOWN_MS) {
      await host.kv.put(refusalKey, Date.now());
      await thread.post(
        `This bot only takes requests from its owner. Your Entra object id is \`${message.author.aadObjectId ?? "unknown"}\`; the owner can add it to SQUAD_ALLOWED_TEAMS_USERS.`,
      );
    }
    return null;
  };
}
