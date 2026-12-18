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

export type Project = {
  id: string;
  name?: string;
  status: string;
  coordinatorAgentId: string;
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
function apiKey() {
  const key = process.env.SQUAD_API_KEY;
  if (!key) throw new Error("SQUAD_API_KEY must be set (your Cursor user API key).");
  return key;
}

async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      authorization: `Basic ${Buffer.from(`${apiKey()}:`).toString("base64")}`,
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

export function newProjectId(): string {
  return `bc-${crypto.randomUUID()}`;
}

// A retry with the same projectId returns 409 project_id_conflict instead of a second Project.
export function createProject(projectId: string, name: string, text: string) {
  return request<{ project: Project; run: Run }>("POST", "/projects", {
    projectId,
    name,
    prompt: { text },
  });
}

export function getProject(projectId: string) {
  return request<Project>("GET", `/projects/${projectId}`);
}

export function followUp(agentId: string, text: string) {
  return request<{ run: Run }>("POST", `/agents/${agentId}/runs`, { prompt: { text } });
}

export function steerAgent(agentId: string, text: string) {
  return request<{ delivery: "steered" | "queued"; runId?: string }>("POST", `/agents/${agentId}/runs`, {
    prompt: { text },
    delivery: "steer",
  });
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

export async function listProjectWorkers(projectId: string, limit = 20) {
  const page = await request<{ items: Agent[] }>("GET", `/projects/${projectId}/agents?limit=${limit}`);
  return page.items;
}

export async function latestRun(agent: Agent): Promise<Run | undefined> {
  return agent.latestRunId ? getRun(agent.id, agent.latestRunId) : undefined;
}
