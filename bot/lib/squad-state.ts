import type { HostKvApi, SessionInfo } from "@grok/agent-sdk";
import { conversationKeyFor } from "./squad-api.js";

export type SquadState = {
  chatId: string;
  chatUrl: string;
  deliveredRunId?: string;
};

export function conversationKeyForSession(session: SessionInfo): string {
  return conversationKeyFor(session.continuationKey ?? session.id);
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
