import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import { type TicketEstimate, ticketEstimateSchema } from "../shared/jira";
import { stripJsonFence } from "../shared/naming";
import type { JiraSettings } from "../shared/settings";
import { fetchIssueBrief, type IssueBrief } from "./jira-client";

const ESTIMATE_TIMEOUT_MS = 5 * 60_000;
const DESCRIPTION_MAX_CHARS = 6000;
const READ_ONLY_MODE_ID = "plan";

const ESTIMATE_JSON_SCHEMA = z.toJSONSchema(ticketEstimateSchema);

interface EstimateIssueParams {
  paseo: PluginHandlerContext["paseo"];
  settings: JiraSettings;
  key: string;
  cwd: string;
}

function buildEstimatePrompt(issue: IssueBrief): string {
  const parentLine = issue.parentSummary ? `, parent: ${issue.parentSummary}` : "";
  return `Read-only. Map how big a change this Jira ticket needs in THIS repository. Change nothing.

Steps:
1. Trace the flow the ticket touches today, entry point to what it persists or sends, file:line per hop.
2. Check what already exists that the ticket re-asks for.
3. List files that will change (tests included) as bare repo-relative paths, one per item, no notes; then the seams touched, and any work that belongs to another repo or system.
4. List gaps: what the ticket leaves open. Rank each:
   Blocker = needed before the work can start or be sized (depends on unbuilt work, AC impossible as written);
   High = the answer changes scope or size (new entity/migration, which screens/roles/tenants, a second code path);
   Medium = changes implementation, not size (edge cases, error text, ordering);
   Low = polish (labels, copy).
   Close a gap yourself when the code answers it; do not list it.
5. Give a size range in changed lines (added+deleted, tests included). A range wider than 2x must come with a Blocker or High gap naming the unknown.

Do not write a plan file and do not call ExitPlanMode: your final message is the JSON reply itself, matching this JSON Schema:
${JSON.stringify(ESTIMATE_JSON_SCHEMA)}

Ticket ${issue.key} (${issue.issueType})${parentLine}
Summary: ${issue.summary}
Description:
${issue.description.slice(0, DESCRIPTION_MAX_CHARS)}`;
}

export async function estimateIssue({ paseo, settings, key, cwd }: EstimateIssueParams): Promise<TicketEstimate> {
  const issue = await fetchIssueBrief({ settings, key });
  const agent = await paseo.agents.create({
    cwd,
    title: `Estimate ${key}`,
    config: { provider: settings.estimateProvider, modeId: READ_ONLY_MODE_ID },
    prompt: buildEstimatePrompt(issue),
    outputSchema: ESTIMATE_JSON_SCHEMA,
  });
  try {
    const result = await agent.waitForFinish(ESTIMATE_TIMEOUT_MS);
    if (result.status !== "idle" || !result.lastMessage) {
      throw new Error(result.error ?? `Estimate agent stopped with status ${result.status}.`);
    }
    return ticketEstimateSchema.parse(JSON.parse(stripJsonFence(result.lastMessage)));
  } finally {
    await agent.archive();
  }
}
