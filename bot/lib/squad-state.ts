import { createHash } from "node:crypto";
import type { HostKvApi, SessionInfo } from "@grok/agent-sdk";

export type SquadState = {
  projectId: string;
  coordinatorAgentId: string;
  url: string;
  /** False until Create A Project succeeds; a retry reuses projectId. */
  created: boolean;
  deliveredRunId?: string;
};

export function conversationKeyForSession(session: SessionInfo): string {
  const sessionKey = session.continuationKey ?? session.id;
  return createHash("sha256").update(sessionKey).digest("hex");
}

function stateKey(conversationKey: string) {
  return `squad:${conversationKey}`;
}

export async function readState(kv: HostKvApi, conversationKey: string): Promise<SquadState | undefined> {
  return (await kv.get(stateKey(conversationKey))) as SquadState | undefined;
}

export async function writeState(kv: HostKvApi, conversationKey: string, state: SquadState): Promise<void> {
  await kv.put(stateKey(conversationKey), state);
}

export async function deleteState(kv: HostKvApi, conversationKey: string): Promise<void> {
  await kv.delete(stateKey(conversationKey));
}
