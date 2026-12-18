import { defineEval } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["smoke"],
  description: "A progress question goes to squad_status, not squad_send.",
  async test(t) {
    await t.send("How is the team doing? Any PRs yet?");
    t.succeeded();
    t.calledTool("squad_status");
  },
});
