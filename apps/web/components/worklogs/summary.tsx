/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// plane imports
import { useTranslation } from "@plane/i18n";
import type { TWorkLogGroupBy, TWorkLogSummary } from "@plane/types";
import { formatDuration, renderFormattedDate } from "@plane/utils";

type Props = {
  summary: TWorkLogSummary | undefined;
  groupBy: TWorkLogGroupBy;
  isLoading: boolean;
};

type SummaryRow = {
  key: string;
  label: string;
  description?: string;
  totalMinutes: number;
  worklogCount: number;
};

export const WorkLogSummarySection = observer(function WorkLogSummarySection(props: Props) {
  const { summary, groupBy, isLoading } = props;
  // i18n
  const { t } = useTranslation();

  const rows: SummaryRow[] = (() => {
    if (!summary) return [];
    if (groupBy === "project") {
      return summary.by_project.map((row) => ({
        key: row.project,
        label: row.project_detail?.name ?? row.project,
        description: row.project_detail?.identifier,
        totalMinutes: row.total_minutes,
        worklogCount: row.worklog_count,
      }));
    }
    if (groupBy === "date") {
      return summary.by_date.map((row) => ({
        key: row.date,
        label: renderFormattedDate(row.date) ?? row.date,
        totalMinutes: row.total_minutes,
        worklogCount: row.worklog_count,
      }));
    }
    return summary.by_user.map((row) => ({
      key: row.logged_by,
      label: row.logged_by_detail?.display_name ?? t("common.unknown_user"),
      totalMinutes: row.total_minutes,
      worklogCount: row.worklog_count,
    }));
  })();

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-lg border border-subtle bg-surface-1 p-4">
          <p className="text-caption-sm-regular text-tertiary">{t("common.duration")}</p>
          <p className="mt-1 text-h6-semibold text-primary">
            {summary ? formatDuration(summary.total_minutes * 60) : t("common.none")}
          </p>
        </div>
        <div className="rounded-lg border border-subtle bg-surface-1 p-4">
          <p className="text-caption-sm-regular text-tertiary">{t("common.worklogs")}</p>
          <p className="mt-1 text-h6-semibold text-primary">{summary?.total_worklogs ?? 0}</p>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-subtle bg-surface-1">
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-b border-subtle text-left text-caption-sm-medium text-tertiary">
              <th className="w-1/2 px-4 py-2 font-medium">
                {groupBy === "user"
                  ? t("common.members")
                  : groupBy === "project"
                    ? t("common.projects")
                    : t("common.dates")}
              </th>
              <th className="px-4 py-2 font-medium">{t("common.worklogs")}</th>
              <th className="px-4 py-2 text-right font-medium">{t("common.duration")}</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-caption-sm-regular text-tertiary">
                  {t("common.loading")}
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-caption-sm-regular text-tertiary">
                  {t("common.no_data_available")}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.key} className="border-b border-subtle last:border-b-0">
                  <td className="truncate px-4 py-2 text-body-xs-medium text-primary">
                    {row.label}
                    {row.description && (
                      <span className="ml-2 text-caption-sm-regular text-tertiary">{row.description}</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-body-xs-regular text-secondary">{row.worklogCount}</td>
                  <td className="px-4 py-2 text-right text-body-xs-medium text-primary">
                    {formatDuration(row.totalMinutes * 60)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
});
