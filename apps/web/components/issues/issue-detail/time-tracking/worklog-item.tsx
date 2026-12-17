/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// plane imports
import { Icon } from "@makeplane/propel/components/icon";
import { IconButton } from "@makeplane/propel/components/icon-button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@makeplane/propel/components/menu";
import { DeleteOutline, EditOutline, MoreHorizontalOutline } from "@makeplane/propel/icons";
import { setToast } from "@plane/blocks/toast";
import { EUserPermissions, EUserPermissionsLevel } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { formatDuration } from "@plane/utils";
// hooks
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useMember } from "@/hooks/store/use-member";
import { useUser, useUserPermissions } from "@/hooks/store/user";
// local imports
import { formatWorklogRange } from "./helpers";

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  worklogId: string;
  disabled?: boolean;
  onEdit: (worklogId: string) => void;
};

export const WorkLogItem = observer(function WorkLogItem(props: Props) {
  const { workspaceSlug, projectId, issueId, worklogId, disabled = false, onEdit } = props;
  // i18n
  const { t } = useTranslation();
  // hooks
  const { data: currentUser } = useUser();
  const { getUserDetails } = useMember();
  const { allowPermissions } = useUserPermissions();
  const {
    worklog: { getWorkLogById, removeWorkLog },
  } = useIssueDetail();
  // derived values
  const worklog = getWorkLogById(worklogId);
  if (!worklog) return null;
  const author = worklog.logged_by_detail ?? getUserDetails(worklog.logged_by);
  // Mirrors the API rule: the author or a project admin may change an entry.
  const isProjectAdmin = allowPermissions([EUserPermissions.ADMIN], EUserPermissionsLevel.PROJECT);
  const canModify = (worklog.logged_by === currentUser?.id || isProjectAdmin) && !disabled;

  const handleDelete = async () => {
    try {
      await removeWorkLog(workspaceSlug, projectId, issueId, worklogId);
      setToast({
        type: "success",
        title: t("common.success"),
        message: t("entity.delete.success", { entity: t("common.worklogs") }),
      });
    } catch {
      setToast({
        type: "error",
        title: t("common.error"),
        message: t("common.errors.default.message"),
      });
    }
  };

  return (
    <div className="group flex items-start justify-between gap-2 rounded-sm py-1.5">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="truncate text-body-xs-medium text-primary">{worklog.description || t("common.none")}</p>
        <p className="truncate text-caption-sm-regular text-tertiary">
          {formatWorklogRange(worklog.started_at, worklog.ended_at)}
        </p>
        <p className="truncate text-caption-sm-regular text-tertiary">
          {formatDuration(worklog.duration * 60)}
          {author?.display_name ? ` · ${author.display_name}` : ""}
        </p>
      </div>
      {canModify && (
        <Menu>
          <MenuTrigger
            render={
              <IconButton
                variant="ghost"
                size="sm"
                aria-label={t("aria_labels.common.more_actions")}
                icon={<Icon icon={MoreHorizontalOutline} />}
              />
            }
          />
          <MenuContent side="bottom" align="end">
            <MenuItem
              icon={<Icon icon={EditOutline} />}
              label={t("common.actions.edit")}
              onClick={() => onEdit(worklogId)}
            />
            <MenuItem
              icon={<Icon icon={DeleteOutline} />}
              label={t("common.actions.delete")}
              onClick={() => {
                void handleDelete();
              }}
            />
          </MenuContent>
        </Menu>
      )}
    </div>
  );
});
