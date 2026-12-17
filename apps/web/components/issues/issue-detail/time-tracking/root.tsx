/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { observer } from "mobx-react";
import { useRouter } from "next/navigation";
// plane imports
import { Icon } from "@makeplane/propel/components/icon";
import { IconButton } from "@makeplane/propel/components/icon-button";
import { Tooltip } from "@makeplane/propel/components/tooltip";
import { PlayFilled, SettingsOutline, StopFilled } from "@makeplane/propel/icons";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import type { TIssueWorkLogPayload } from "@plane/types";
import { formatDuration } from "@plane/utils";
// hooks
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useProject } from "@/hooks/store/use-project";
// local imports
import {
  clearActiveWorklogTimer,
  getActiveWorklogTimer,
  getWorklogIssueLink,
  isSameWorklogTimer,
  saveActiveWorklogTimer,
  type TActiveWorklogTimer,
} from "./helpers";
import { WorkLogFormModal } from "./worklog-form-modal";
import { WorkLogItem } from "./worklog-item";

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  disabled?: boolean;
};

export const IssueWorkLogs = observer(function IssueWorkLogs(props: Props) {
  const { workspaceSlug, projectId, issueId, disabled = false } = props;
  // i18n
  const { t } = useTranslation();
  // router
  const router = useRouter();
  // hooks
  const { getProjectById } = useProject();
  const {
    issue: { getIssueById },
    worklog: { fetchWorkLogs, getWorkLogsByIssueId, getWorkLogById, createWorkLog, updateWorkLog },
  } = useIssueDetail();
  // states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingWorkLogId, setEditingWorkLogId] = useState<string | null>(null);
  const [initialStartedAt, setInitialStartedAt] = useState<string | undefined>(undefined);
  const [initialEndedAt, setInitialEndedAt] = useState<string | undefined>(undefined);
  const [initialDescription, setInitialDescription] = useState("");
  const [timerStartedAt, setTimerStartedAt] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  // derived values
  const projectDetails = getProjectById(projectId);
  const issueDetails = getIssueById(issueId);
  const isTimeTrackingEnabled = !!projectDetails?.is_time_tracking_enabled;
  const worklogIds = getWorkLogsByIssueId(issueId) ?? [];
  const totalMinutes = worklogIds.reduce((total, id) => total + (getWorkLogById(id)?.duration ?? 0), 0);

  const getActiveWorkItemLabel = (timer: TActiveWorklogTimer) => {
    const activeIssue = getIssueById(timer.issueId);
    const projectIdentifier = timer.projectIdentifier ?? getProjectById(timer.projectId)?.identifier;
    const sequenceId = timer.sequenceId ?? activeIssue?.sequence_id;
    const issueName = activeIssue?.name ?? timer.issueName;
    const code = projectIdentifier && sequenceId != null ? `${projectIdentifier}-${sequenceId}` : undefined;
    return [code, issueName].filter(Boolean).join(" · ") || timer.issueId;
  };

  useEffect(() => {
    if (!isTimeTrackingEnabled) return;
    void fetchWorkLogs(workspaceSlug, projectId, issueId);
  }, [fetchWorkLogs, isTimeTrackingEnabled, issueId, projectId, workspaceSlug]);

  // Restore a timer that was running before a reload. It lives in the browser only;
  // the server receives the resulting start/end interval when the member stops it.
  useEffect(() => {
    const activeTimer = getActiveWorklogTimer();
    if (activeTimer && isSameWorklogTimer(activeTimer, workspaceSlug, projectId, issueId)) {
      setTimerStartedAt(activeTimer.startedAt);
    }
  }, [workspaceSlug, projectId, issueId]);

  useEffect(() => {
    if (!timerStartedAt) {
      setElapsedSeconds(0);
      return;
    }
    const tick = () => setElapsedSeconds(Math.max(0, Math.floor((Date.now() - timerStartedAt) / 1000)));
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [timerStartedAt]);

  const openCreateModal = () => {
    const endedAt = new Date();
    const startedAt = new Date(endedAt.getTime() - 60 * 60 * 1000);
    setEditingWorkLogId(null);
    setInitialStartedAt(startedAt.toISOString());
    setInitialEndedAt(endedAt.toISOString());
    setInitialDescription("");
    setIsModalOpen(true);
  };

  const openEditModal = (worklogId: string) => {
    const worklog = getWorkLogById(worklogId);
    if (!worklog) return;
    setEditingWorkLogId(worklogId);
    setInitialStartedAt(worklog.started_at);
    setInitialEndedAt(worklog.ended_at);
    setInitialDescription(worklog.description);
    setIsModalOpen(true);
  };

  const handleStartTimer = () => {
    const activeTimer = getActiveWorklogTimer();
    if (activeTimer) {
      if (isSameWorklogTimer(activeTimer, workspaceSlug, projectId, issueId)) {
        setTimerStartedAt(activeTimer.startedAt);
        return;
      }
      setToast({
        type: "warning",
        title: t("common.warning"),
        message: t("common.active_time_tracking_warning", {
          work_item: getActiveWorkItemLabel(activeTimer),
        }),
        actionItems: [
          {
            label: t("common.open_work_item"),
            onClick: () => router.push(getWorklogIssueLink(activeTimer)),
          },
        ],
      });
      return;
    }

    const startedAt = Date.now();
    saveActiveWorklogTimer({
      workspaceSlug,
      projectId,
      issueId,
      startedAt,
      projectIdentifier: projectDetails?.identifier,
      sequenceId: issueDetails?.sequence_id,
      issueName: issueDetails?.name,
    });
    setTimerStartedAt(startedAt);
  };

  // Play/stop and the counter live entirely in the browser. Stopping keeps the
  // captured interval and opens the modal prefilled; the server only receives the
  // worklog when the modal is submitted.
  const handleStopTimer = () => {
    if (!timerStartedAt) return;
    const endedAt = Math.max(Date.now(), timerStartedAt + 1000);
    clearActiveWorklogTimer();
    setTimerStartedAt(null);
    setEditingWorkLogId(null);
    setInitialStartedAt(new Date(timerStartedAt).toISOString());
    setInitialEndedAt(new Date(endedAt).toISOString());
    setInitialDescription("");
    setIsModalOpen(true);
  };

  const handleSubmit = async (data: TIssueWorkLogPayload & { description: string }) => {
    try {
      if (editingWorkLogId) await updateWorkLog(workspaceSlug, projectId, issueId, editingWorkLogId, data);
      else await createWorkLog(workspaceSlug, projectId, issueId, data);
      setToast({
        type: "success",
        title: t("common.success"),
        message: editingWorkLogId
          ? t("entity.update.success", { entity: t("common.worklogs") })
          : t("entity.add.success", { entity: t("common.worklogs") }),
      });
    } catch {
      setToast({
        type: "error",
        title: t("common.error"),
        message: t("common.errors.default.message"),
      });
      throw new Error("Failed to save worklog");
    }
  };

  if (!isTimeTrackingEnabled) return null;

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h5 className="text-body-sm-semibold text-primary">{t("time_tracking")}</h5>
        <span className="text-caption-sm-regular text-tertiary">
          {totalMinutes > 0 ? formatDuration(totalMinutes * 60) : ""}
        </span>
      </div>

      {!disabled && (
        <div className="flex items-center gap-2">
          <Tooltip label={t("time_tracking")}>
            <IconButton
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t("time_tracking")}
              icon={
                <Icon
                  icon={
                    timerStartedAt ? (
                      <StopFilled className="text-danger-primary" />
                    ) : (
                      <PlayFilled className="text-success-primary" />
                    )
                  }
                />
              }
              onClick={() => {
                if (timerStartedAt) handleStopTimer();
                else handleStartTimer();
              }}
            />
          </Tooltip>
          {timerStartedAt && (
            <span className="text-caption-sm-medium text-danger-primary">{formatDuration(elapsedSeconds)}</span>
          )}
          <Tooltip label={t("common.add")}>
            <IconButton
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t("common.add")}
              icon={<Icon icon={SettingsOutline} />}
              onClick={openCreateModal}
            />
          </Tooltip>
        </div>
      )}

      {worklogIds.length > 0 ? (
        <div className="flex flex-col divide-y divide-subtle">
          {worklogIds.map((worklogId) => (
            <WorkLogItem
              key={worklogId}
              workspaceSlug={workspaceSlug}
              projectId={projectId}
              issueId={issueId}
              worklogId={worklogId}
              disabled={disabled}
              onEdit={openEditModal}
            />
          ))}
        </div>
      ) : (
        <p className="text-caption-sm-regular text-tertiary">{t("activity_empty_state.no_worklogs")}</p>
      )}

      <WorkLogFormModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingWorkLogId(null);
        }}
        onSubmit={handleSubmit}
        initialStartedAt={initialStartedAt}
        initialEndedAt={initialEndedAt}
        initialDescription={initialDescription}
        isEditing={!!editingWorkLogId}
      />
    </div>
  );
});
