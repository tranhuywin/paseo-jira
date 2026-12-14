import type { PluginServerContext } from "@getpaseo/plugin/server";
import { estimateIssue } from "./server/estimate";
import { fetchCurrentUserName, fetchIssueStatus, searchIssues, transitionIssue } from "./server/jira-client";
import {
  type EstimateEntry,
  getIssueStatusRpc,
  listEstimatesRpc,
  searchIssuesRpc,
  startEstimateRpc,
  testConnectionRpc,
  transitionIssueRpc,
} from "./shared/jira";
import { jiraSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(jiraSettings);

  async function readSettings() {
    const state = await settings.read();
    if (state.status !== "ready") throw new Error(`Jira settings are invalid: ${state.error}`);
    return state.values;
  }

  server.handle(searchIssuesRpc, async ({ scope, query }) => ({
    issues: await searchIssues({ settings: await readSettings(), scope, query }),
  }));
  server.handle(getIssueStatusRpc, async ({ key }) => fetchIssueStatus({ settings: await readSettings(), key }));
  server.handle(transitionIssueRpc, async ({ key, transitionId }) => {
    await transitionIssue({ settings: await readSettings(), key, transitionId });
    return {};
  });
  const estimatesByKey = new Map<string, EstimateEntry>();
  server.handle(startEstimateRpc, async ({ key, cwd }, { paseo }) => {
    const settings = await readSettings();
    estimatesByKey.set(key, { status: "running" });
    estimateIssue({ paseo, settings, key, cwd })
      .then((estimate) => estimatesByKey.set(key, { status: "done", estimate }))
      .catch((error: unknown) =>
        estimatesByKey.set(key, { status: "failed", error: error instanceof Error ? error.message : String(error) }),
      );
    return {};
  });
  server.handle(listEstimatesRpc, () => ({ estimatesByKey: Object.fromEntries(estimatesByKey) }));
  server.handle(testConnectionRpc, async () => ({
    displayName: await fetchCurrentUserName(await readSettings()),
  }));
  return () => {};
}
