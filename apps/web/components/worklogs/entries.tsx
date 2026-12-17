/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// plane imports
import { Button } from "@makeplane/propel/components/button";
import { useTranslation } from "@plane/i18n";
import type { TIssueWorkLogTimesheetEntry, TIssueWorkLogTimesheetResponse } from "@plane/types";
import { formatDuration, renderFormattedDate } from "@plane/utils";

type Props = {
  worklogs: TIssueWorkLogTimesheetResponse | undefined;
  isLoading: boolean;
  onNextPage: () => void;
  onPrevPage: () => void;
};

export const WorkLogEntriesTable = observer(function WorkLogEntriesTable(props: Props) {
  const { worklogs, isLoading, onNextPage, onPrevPage } = props;
  // i18n
  const { t } = useTranslation();
  const entries: TIssueWorkLogTimesheetEntry[] = worklogs?.results ?? [];
  const hasNextPage = !!worklogs?.next_page_results;
  const hasPrevPage = !!worklogs?.prev_page_results;

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-lg border border-subtle bg-surface-1">
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-b border-subtle text-left text-caption-sm-medium text-tertiary">
              <th className="w-[12%] px-4 py-2 font-medium">{t("common.members")}</th>
              <th className="w-[19%] px-4 py-2 font-medium">{t("common.work_item")}</th>
              <th className="w-[13%] px-4 py-2 font-medium">{t("common.project")}</th>
              <th className="w-[17%] px-4 py-2 font-medium">{t("common.description")}</th>
              <th className="w-[14%] px-4 py-2 font-medium">{t("common.start_time")}</th>
              <th className="w-[14%] px-4 py-2 font-medium">{t("common.end_time")}</th>
              <th className="px-4 py-2 text-right font-medium">{t("common.duration")}</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-caption-sm-regular text-tertiary">
                  {t("common.loading")}
                </td>
              </tr>
            ) : entries.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-caption-sm-regular text-tertiary">
                  {t("common.no_data_available")}
                </td>
              </tr>
            ) : (
              entries.map((entry) => (
                <tr key={entry.id} className="border-b border-subtle last:border-b-0">
                  <td className="truncate px-4 py-2 text-body-xs-medium text-primary">
                    {entry.logged_by_detail?.display_name ?? t("common.unknown_user")}
                  </td>
                  <td className="truncate px-4 py-2 text-body-xs-regular text-secondary">
                    {entry.issue_detail
                      ? `${entry.project_detail?.identifier ?? ""}-${entry.issue_detail.sequence_id} ${entry.issue_detail.name}`.trim()
                      : entry.issue}
                  </td>
                  <td className="truncate px-4 py-2 text-body-xs-regular text-secondary">
                    {entry.project_detail?.name ?? entry.project}
                  </td>
                  <td className="truncate px-4 py-2 text-body-xs-regular text-tertiary">
                    {entry.description || t("common.none")}
                  </td>
                  <td className="truncate px-4 py-2 text-caption-sm-regular text-tertiary">
                    {renderFormattedDate(entry.started_at, "MMM d, HH:mm")}
                  </td>
                  <td className="truncate px-4 py-2 text-caption-sm-regular text-tertiary">
                    {renderFormattedDate(entry.ended_at, "MMM d, HH:mm")}
                  </td>
                  <td className="px-4 py-2 text-right text-body-xs-medium text-primary">
                    {formatDuration(entry.duration * 60)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {(hasPrevPage || hasNextPage) && (
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="secondary"
            size="sm"
            stretch="auto"
            label={t("common.back")}
            disabled={!hasPrevPage || isLoading}
            onClick={onPrevPage}
          />
          <Button
            variant="secondary"
            size="sm"
            stretch="auto"
            label={t("common.next")}
            disabled={!hasNextPage || isLoading}
            onClick={onNextPage}
          />
        </div>
      )}
    </div>
  );
});
