import { createHash } from "node:crypto";

const API_BASE = "https://api.cursor.com/v1";

export const ACTIVE_RUN_STATUSES = new Set(["CREATING", "RUNNING", "WAITING_FOR_BACKGROUND_WORK"]);

export type Run = {
  id: string;
  agentId: string;
  status: string;
  result?: string;
  durationMs?: number;
  git?: { branches?: { repoUrl: string; branch?: string; prUrl?: string }[] };
};

export type Agent = {
  id: string;
  name?: string;
  status: string;
  url: string;
  latestRunId?: string;
};

export type Chat = {
  id: string;
  projectId: string;
  conversationKey?: string;
  status: string;
  url: string;
};

export class SquadApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// Read lazily: on Cursor hosting, secrets are not in process.env when modules load.
function config() {
  const apiKey = process.env.SQUAD_API_KEY;
  const projectId = process.env.SQUAD_PROJECT_ID;
  if (!apiKey || !projectId) {
    throw new Error(
      "SQUAD_API_KEY and SQUAD_PROJECT_ID must be set (service account API key and the team Project id).",
    );
  }
  return { apiKey, projectId };
}

async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const { apiKey } = config();
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      authorization: `Basic ${Buffer.from(`${apiKey}:`).toString("base64")}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    if (res.ok) throw new SquadApiError(res.status, "invalid_json", `Unexpected response: ${text.slice(0, 200)}`);
  }
  if (!res.ok) {
    const err = typeof json?.error === "string" ? { message: json.error } : (json?.error ?? json ?? {});
    const code = typeof err.code === "string" ? err.code : `http_${res.status}`;
    throw new SquadApiError(res.status, code, `${res.status} ${code}: ${err.message ?? text}`);
  }
  return json as T;
}

// Project chat conversation keys allow 1-128 of [A-Za-z0-9-_.:].
export function conversationKeyFor(sessionKey: string): string {
  const cleaned = `teams:${sessionKey}`.replace(/[^A-Za-z0-9\-_.:]/g, "_");
  if (cleaned.length <= 128) return cleaned;
  return `teams:${createHash("sha256").update(sessionKey).digest("hex")}`;
}

export function messageChat(conversationKey: string, text: string) {
  const { projectId } = config();
  return request<{ chat: Chat; run: Run }>("POST", `/projects/${projectId}/chats`, {
    prompt: { text },
    conversationKey,
  });
}

export function steerAgent(agentId: string, text: string) {
  return request<{ delivery: "steered" | "queued"; runId?: string }>("POST", `/agents/${agentId}/runs`, {
    prompt: { text },
    delivery: "steer",
  });
}

export function getChat(chatId: string) {
  const { projectId } = config();
  return request<Chat>("GET", `/projects/${projectId}/chats/${chatId}`);
}

export function getAgent(agentId: string) {
  return request<Agent>("GET", `/agents/${agentId}`);
}

export function getRun(agentId: string, runId: string) {
  return request<Run>("GET", `/agents/${agentId}/runs/${runId}`);
}

export function cancelRun(agentId: string, runId: string) {
  return request<Run>("POST", `/agents/${agentId}/runs/${runId}/cancel`);
}

export async function listChatWorkers(chatId: string, limit = 20) {
  const { projectId } = config();
  const page = await request<{ items: Agent[] }>(
    "GET",
    `/projects/${projectId}/chats/${chatId}/agents?limit=${limit}`,
  );
  return page.items;
}

export async function latestRun(agent: Agent): Promise<Run | undefined> {
  return agent.latestRunId ? getRun(agent.id, agent.latestRunId) : undefined;
}
