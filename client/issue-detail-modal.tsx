import type { PluginTheme } from "@getpaseo/plugin";
import { Modal } from "@getpaseo/plugin/client/react-native";
import { ExternalLink, SettingsCard, SettingsInput, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { EstimateEntry, EstimateGapRank, JiraIssue } from "../shared/jira";
import { renderAgentPrompt } from "../shared/naming";
import { formatRelativeTime } from "../shared/relative-time";
import { AssigneeAvatar, EstimateSummary, IssueTypeIcon, StatusBadge } from "./issue-visuals";
import type { TicketWorkspaceStarter, WorktreeDraft } from "./start-workspace";

type AgentModel = TicketWorkspaceStarter["agentModels"][number];

const GAP_RANK_ORDER: EstimateGapRank[] = ["Blocker", "High", "Medium", "Low"];

/** Keeps the chosen thinking level when the model offers it, else falls back to the model default. */
function pickThinking(model: AgentModel | undefined, preferred: string): string {
  const optionIds = model?.thinkingOptions?.map((option) => option.id) ?? [];
  return optionIds.includes(preferred) ? preferred : (model?.defaultThinkingOptionId ?? "");
}

interface IssueDetailModalProps {
  theme: PluginTheme;
  issue: JiraIssue | null;
  starter: TicketWorkspaceStarter;
  estimate: EstimateEntry | undefined;
  onEstimate(key: string): void;
  onClose(): void;
}

export function IssueDetailModal({ theme, issue, starter, estimate, onEstimate, onClose }: IssueDetailModalProps) {
  return (
    <Modal title={issue?.key ?? "Issue"} open={Boolean(issue)} onOpenChange={(open) => !open && onClose()}>
      <Modal.Content>
        {issue ? (
          <IssueDetail
            key={issue.key}
            theme={theme}
            issue={issue}
            starter={starter}
            estimate={estimate}
            onEstimate={onEstimate}
            onClose={onClose}
          />
        ) : null}
      </Modal.Content>
    </Modal>
  );
}

function MetaRow({ theme, label, children }: { theme: PluginTheme; label: string; children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 24 }}>
      <Text style={{ width: 80, color: theme.colors.foregroundMuted, fontSize: 12 }}>{label}</Text>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6 }}>{children}</View>
    </View>
  );
}

interface EstimateSectionProps {
  theme: PluginTheme;
  entry: EstimateEntry | undefined;
  onEstimate(): void;
}

function EstimateSection({ theme, entry, onEstimate }: EstimateSectionProps) {
  const mutedText = { color: theme.colors.foregroundMuted, fontSize: 12 };
  if (entry?.status === "running") return <Text style={mutedText}>Estimating… usually under a minute.</Text>;
  const estimateButton = (
    <Pressable accessibilityRole="button" onPress={onEstimate} style={{ alignSelf: "flex-start" }}>
      <Text style={{ color: theme.colors.accent, fontSize: 13, fontWeight: "600" }}>{entry ? "Re-estimate" : "Estimate"}</Text>
    </Pressable>
  );
  if (entry?.status !== "done") {
    return (
      <View style={{ gap: 6 }}>
        {entry?.status === "failed" ? (
          <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{entry.error}</Text>
        ) : (
          <Text style={mutedText}>A read-only agent maps the change in the default project and lists the open questions.</Text>
        )}
        {estimateButton}
      </View>
    );
  }
  const { estimate } = entry;
  const sortedGaps = [...estimate.gaps].sort((a, b) => GAP_RANK_ORDER.indexOf(a.rank) - GAP_RANK_ORDER.indexOf(b.rank));
  return (
    <View style={{ gap: 8 }}>
      <EstimateSummary theme={theme} estimate={estimate} />
      {sortedGaps.map((gap) => (
        <Text key={gap.question} style={{ color: theme.colors.foreground, fontSize: 13 }}>
          <Text style={{ fontWeight: "600" }}>{gap.rank}</Text> · {gap.question}
        </Text>
      ))}
      {estimate.outOfRepo.map((item) => (
        <Text key={item} style={mutedText}>
          Outside this repo · {item}
        </Text>
      ))}
      <Text style={mutedText}>{estimate.files.join("\n")}</Text>
      {estimateButton}
    </View>
  );
}

function IssueDetail({ theme, issue, starter, estimate, onEstimate, onClose }: IssueDetailModalProps & { issue: JiraIssue }) {
  const [draftOverrides, setDraftOverrides] = useState<Partial<WorktreeDraft>>({});
  const agentNames = useQuery({ ...starter.buildNamesQuery(issue), enabled: starter.isAgentNamingEnabled });
  const defaultDraft = starter.buildDefaultDraft(issue, agentNames.data);
  const valueText = { color: theme.colors.foreground, fontSize: 13 };

  if (!defaultDraft) {
    return <Text style={{ color: theme.colors.foregroundMuted }}>Loading projects…</Text>;
  }
  if (starter.isAgentNamingEnabled && agentNames.isPending) {
    return <Text style={{ color: theme.colors.foregroundMuted }}>Suggesting names…</Text>;
  }

  const draft = { ...defaultDraft, ...draftOverrides };
  const updateDraft = (change: Partial<WorktreeDraft>) => setDraftOverrides({ ...draftOverrides, ...change });
  const isStarting = starter.startingIssueKey === issue.key;
  const canStart = Boolean(draft.branchName && draft.worktreeSlug) && !isStarting;
  const findModel = (agentProvider: string) =>
    starter.agentModels.find((model) => `${model.provider}/${model.id}` === agentProvider);
  const thinkingOptions = findModel(draft.agentProvider)?.thinkingOptions ?? [];

  return (
    <>
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <IssueTypeIcon theme={theme} issueType={issue.issueType} />
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{issue.issueType}</Text>
          <StatusBadge theme={theme} status={issue.status} category={issue.statusCategory} />
        </View>
        <Text style={{ color: theme.colors.foreground, fontSize: 17, fontWeight: "600" }}>{issue.summary}</Text>
        <ExternalLink href={issue.url}>Open in Jira</ExternalLink>
      </View>

      <View style={{ gap: 6 }}>
        <MetaRow theme={theme} label="Assignee">
          {issue.assigneeName ? (
            <>
              <AssigneeAvatar theme={theme} name={issue.assigneeName} avatarUrl={issue.assigneeAvatarUrl} />
              <Text style={valueText}>{issue.assigneeName}</Text>
            </>
          ) : (
            <Text style={valueText}>Unassigned</Text>
          )}
        </MetaRow>
        <MetaRow theme={theme} label="Priority">
          <Text style={valueText}>{issue.priority ?? "None"}</Text>
        </MetaRow>
        <MetaRow theme={theme} label="Context">
          <Text style={valueText} numberOfLines={1}>
            {issue.context}
          </Text>
        </MetaRow>
        <MetaRow theme={theme} label="Updated">
          <Text style={valueText}>{formatRelativeTime({ isoDate: issue.updatedAt, nowMs: Date.now() })}</Text>
        </MetaRow>
      </View>

      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, fontWeight: "600", letterSpacing: 0.5 }}>
        ESTIMATE
      </Text>
      <EstimateSection theme={theme} entry={estimate} onEstimate={() => onEstimate(issue.key)} />

      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, fontWeight: "600", letterSpacing: 0.5 }}>
        WORKTREE
      </Text>
      {agentNames.error ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          Naming agent failed, using the prefix rules: {agentNames.error.message}
        </Text>
      ) : null}
      <SettingsCard>
        <SettingsSelect
          label="Project"
          value={draft.projectId}
          options={starter.projects.map((project) => ({ label: project.projectDisplayName, value: project.projectId }))}
          onValueChange={(projectId) => updateDraft({ projectId })}
        />
        <SettingsInput label="Branch" initialValue={draft.branchName} onChangeText={(branchName) => updateDraft({ branchName })} />
        <SettingsInput label="Worktree" initialValue={draft.worktreeSlug} onChangeText={(worktreeSlug) => updateDraft({ worktreeSlug })} />
        <SettingsInput label="Title" initialValue={draft.title} onChangeText={(title) => updateDraft({ title })} />
        <SettingsInput label="Base ref" initialValue={draft.baseRef} onChangeText={(baseRef) => updateDraft({ baseRef })} />
        <SettingsSwitch
          label="Start agent"
          hint={renderAgentPrompt({ template: starter.agentPromptTemplate, key: issue.key, url: issue.url })}
          value={draft.shouldStartAgent}
          onValueChange={(shouldStartAgent) => updateDraft({ shouldStartAgent })}
        />
        {draft.shouldStartAgent && starter.agentModels.length > 0 ? (
          <SettingsSelect
            label="Model"
            value={draft.agentProvider}
            options={starter.agentModels.map((model) => ({ label: model.label, value: `${model.provider}/${model.id}` }))}
            onValueChange={(agentProvider) =>
              updateDraft({ agentProvider, agentThinking: pickThinking(findModel(agentProvider), draft.agentThinking) })
            }
          />
        ) : null}
        {draft.shouldStartAgent && thinkingOptions.length > 0 ? (
          <SettingsSelect
            label="Thinking"
            value={draft.agentThinking}
            options={thinkingOptions.map((option) => ({ label: option.label, value: option.id }))}
            onValueChange={(agentThinking) => updateDraft({ agentThinking })}
          />
        ) : null}
        {draft.shouldStartAgent && starter.agentModes.length > 0 ? (
          <SettingsSelect
            label="Mode"
            value={draft.agentMode}
            options={starter.agentModes.map((mode) => ({ label: mode.label, value: mode.id }))}
            onValueChange={(agentMode) => updateDraft({ agentMode })}
          />
        ) : null}
      </SettingsCard>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Start workspace for ${issue.key}`}
        disabled={!canStart}
        onPress={() => starter.start({ issue, draft }, { onSuccess: onClose })}
        style={{
          alignItems: "center",
          paddingVertical: 10,
          borderRadius: 8,
          backgroundColor: theme.colors.accent,
          opacity: canStart ? 1 : 0.5,
        }}
      >
        <Text style={{ color: theme.colors.accentForeground, fontWeight: "600" }}>
          {isStarting ? "Starting…" : "Start →"}
        </Text>
      </Pressable>
    </>
  );
}
