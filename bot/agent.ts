import { defineAgent } from "@grok/agent-sdk";

export default defineAgent({
  model: {
    id: "grok-4.7",
    params: [
      { id: "reasoning_effort", value: "high" },
      { id: "fast", value: "true" },
    ],
  },
  hosting: {
    secretNames: [
      "SQUAD_API_KEY",
      "SQUAD_ALLOWED_TEAMS_USERS",
      "TEAMS_APP_ID",
      "TEAMS_APP_PASSWORD",
      "TEAMS_TENANT_ID",
    ],
  },
});
