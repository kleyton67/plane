/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useMemo, useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
// plane imports
import { EmptyStateCompact } from "@plane/blocks/empty-state";
import { useTranslation } from "@plane/i18n";
import type { TWorkLogGroupBy, TWorkLogPeriod } from "@plane/types";
// services
import { WorkLogService } from "@/services/worklog.service";
// local imports
import { WorkLogEntriesTable } from "./entries";
import { WorkLogFilters } from "./filters";
import { getStartedAtFilter } from "./helpers";
import { WorkLogSummarySection } from "./summary";

const workLogService = new WorkLogService();

type Props = {
  workspaceSlug: string;
};

export const WorkLogRoot = observer(function WorkLogRoot(props: Props) {
  const { workspaceSlug } = props;
  // i18n
  const { t } = useTranslation();
  // states
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
  const [period, setPeriod] = useState<TWorkLogPeriod>("month");
  const [groupBy, setGroupBy] = useState<TWorkLogGroupBy>("user");
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  // derived values
  const filters = useMemo(
    () => ({
      logged_by: selectedMembers.length > 0 ? selectedMembers.join(",") : undefined,
      project: selectedProjects.length > 0 ? selectedProjects.join(",") : undefined,
      started_at: getStartedAtFilter(period),
    }),
    [selectedMembers, selectedProjects, period]
  );
  const filterKey = `${filters.logged_by ?? ""}_${filters.project ?? ""}_${filters.started_at ?? ""}`;

  // Back to the first page whenever the slice changes, so the cursor always
  // belongs to the filters that produced it.
  useEffect(() => {
    setCursor(undefined);
  }, [filterKey]);

  const { data: summary, isLoading: isSummaryLoading } = useSWR(
    `WORKSPACE_WORKLOG_SUMMARY_${workspaceSlug}_${filterKey}`,
    () => workLogService.fetchWorkLogSummary(workspaceSlug, filters)
  );

  const { data: worklogs, isLoading: isWorkLogsLoading } = useSWR(
    `WORKSPACE_WORKLOGS_${workspaceSlug}_${filterKey}_${cursor ?? "0"}`,
    () => workLogService.fetchWorkLogs(workspaceSlug, { ...filters, cursor })
  );

  const isEmpty = !isSummaryLoading && (summary?.total_worklogs ?? 0) === 0;

  return (
    <div className="flex w-full flex-col gap-6">
      <WorkLogFilters
        selectedMembers={selectedMembers}
        onMembersChange={setSelectedMembers}
        selectedProjects={selectedProjects}
        onProjectsChange={setSelectedProjects}
        period={period}
        onPeriodChange={setPeriod}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
      />

      {isEmpty ? (
        <div className="flex w-full flex-col">
          <EmptyStateCompact
            assetKey="worklog"
            title={t("settings_empty_state.worklogs.title")}
            description={t("settings_empty_state.worklogs.description")}
            align="center"
            rootClassName="rounded-lg border border-subtle bg-surface-1 py-10"
          />
        </div>
      ) : (
        <>
          <WorkLogSummarySection summary={summary} groupBy={groupBy} isLoading={isSummaryLoading} />
          <WorkLogEntriesTable
            worklogs={worklogs}
            isLoading={isWorkLogsLoading}
            onNextPage={() => {
              if (worklogs?.next_cursor) setCursor(worklogs.next_cursor);
            }}
            onPrevPage={() => {
              if (worklogs?.prev_cursor) setCursor(worklogs.prev_cursor);
            }}
          />
        </>
      )}
    </div>
  );
});
