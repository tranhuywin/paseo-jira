import type { PluginTheme } from "@getpaseo/plugin";
import { type PluginButtonContentProps, useRpc } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/react-native";
import { ExternalLink } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { getIssueStatusRpc, type JiraTransition, transitionIssueRpc } from "../shared/jira";
import { getStatusColor, STATUS_CATEGORY_ICONS, StatusBadge } from "./issue-visuals";

const POPOVER_WIDTH_PX = 280;
const TRANSITION_LIST_MAX_HEIGHT_PX = 320;

type TicketStatusPopoverProps = PluginButtonContentProps & { issueKey: string; onMoved(status: string): void };

interface TransitionRowProps {
  theme: PluginTheme;
  issueKey: string;
  option: JiraTransition;
  disabled: boolean;
  onPress(option: JiraTransition): void;
}

function TransitionRow({ theme, issueKey, option, disabled, onPress }: TransitionRowProps) {
  const [isHovered, setIsHovered] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Move ${issueKey} to ${option.toStatus}`}
      disabled={disabled}
      onPress={() => onPress(option)}
      onHoverIn={() => setIsHovered(true)}
      onHoverOut={() => setIsHovered(false)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingVertical: 6,
        paddingHorizontal: 8,
        borderRadius: 6,
        backgroundColor: pressed || isHovered ? theme.colors.surface2 : "transparent",
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Icon
        name={STATUS_CATEGORY_ICONS[option.toStatusCategory]}
        size={14}
        color={getStatusColor({ theme, category: option.toStatusCategory })}
      />
      <Text style={{ flex: 1, color: theme.colors.foreground, fontSize: 13 }} numberOfLines={1}>
        {option.toStatus}
      </Text>
    </Pressable>
  );
}

export function TicketStatusPopover({ theme, issueKey, close, onMoved }: TicketStatusPopoverProps) {
  const getIssueStatus = useRpc(getIssueStatusRpc);
  const transitionIssue = useRpc(transitionIssueRpc);
  const queryClient = useQueryClient();
  const issueStatus = useQuery({
    queryKey: ["issue-status", issueKey],
    queryFn: () => getIssueStatus({ key: issueKey }),
  });
  const transition = useMutation({
    mutationFn: (option: JiraTransition) => transitionIssue({ key: issueKey, transitionId: option.id }),
    onSuccess: (_, option) => {
      onMoved(option.toStatus);
      void queryClient.invalidateQueries({ queryKey: ["issue-status", issueKey] });
      void queryClient.invalidateQueries({ queryKey: ["issues"] });
      close();
    },
  });
  const mutedText = { color: theme.colors.foregroundMuted, fontSize: 12 };
  const containerStyle = { width: POPOVER_WIDTH_PX, padding: 12, gap: 10 };

  if (issueStatus.isPending) {
    return (
      <View style={containerStyle}>
        <Text style={mutedText}>Loading {issueKey}…</Text>
      </View>
    );
  }
  if (issueStatus.error) {
    return (
      <View style={containerStyle}>
        <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{issueStatus.error.message}</Text>
      </View>
    );
  }

  const { url, status, statusCategory, transitions } = issueStatus.data;
  // Jira can offer several transitions into one status; one row per target status is enough.
  const targetTransitions = transitions.filter(
    (option, index) => transitions.findIndex(({ toStatus }) => toStatus === option.toStatus) === index,
  );
  return (
    <View style={containerStyle}>
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "600" }}>{issueKey}</Text>
          <ExternalLink href={url}>Open in Jira</ExternalLink>
        </View>
        <StatusBadge theme={theme} status={status} category={statusCategory} />
      </View>
      <View style={{ height: 1, backgroundColor: theme.colors.border }} />
      <View style={{ gap: 4 }}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, fontWeight: "600", letterSpacing: 0.5 }}>
          MOVE TO
        </Text>
        {targetTransitions.length === 0 ? <Text style={mutedText}>No transitions available.</Text> : null}
        <ScrollView style={{ maxHeight: TRANSITION_LIST_MAX_HEIGHT_PX }}>
          {targetTransitions.map((option) => (
            <TransitionRow
              key={option.id}
              theme={theme}
              issueKey={issueKey}
              option={option}
              disabled={transition.isPending}
              onPress={(selected) => transition.mutate(selected)}
            />
          ))}
        </ScrollView>
      </View>
      {transition.isPending ? <Text style={mutedText}>Moving…</Text> : null}
      {transition.error ? <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{transition.error.message}</Text> : null}
    </View>
  );
}
