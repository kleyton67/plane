/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
// plane imports
import { Button } from "@makeplane/propel/components/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@makeplane/propel/components/menu";
import { useTranslation } from "@plane/i18n";
import type { TWorkLogGroupBy, TWorkLogPeriod } from "@plane/types";
// components
import { MemberSelect } from "@/components/dropdowns/member/member-select";
import { ProjectSelect } from "@/components/dropdowns/project/project-select";
// local imports
import { GROUP_BY_OPTIONS, PERIOD_OPTIONS } from "./helpers";

const PERIOD_LABEL_KEYS: Record<TWorkLogPeriod, string> = {
  today: "common.today",
  week: "common.week",
  month: "common.month",
  quarter: "common.quarter",
  all: "common.all",
};

const GROUP_BY_LABEL_KEYS: Record<TWorkLogGroupBy, string> = {
  user: "common.members",
  project: "common.projects",
  date: "common.dates",
};

type Props = {
  selectedMembers: string[];
  onMembersChange: (memberIds: string[]) => void;
  selectedProjects: string[];
  onProjectsChange: (projectIds: string[]) => void;
  period: TWorkLogPeriod;
  onPeriodChange: (period: TWorkLogPeriod) => void;
  groupBy: TWorkLogGroupBy;
  onGroupByChange: (groupBy: TWorkLogGroupBy) => void;
};

export const WorkLogFilters = observer(function WorkLogFilters(props: Props) {
  const {
    selectedMembers,
    onMembersChange,
    selectedProjects,
    onProjectsChange,
    period,
    onPeriodChange,
    groupBy,
    onGroupByChange,
  } = props;
  // i18n
  const { t } = useTranslation();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <MemberSelect
        multiple
        variant="select-md"
        value={selectedMembers}
        onChange={onMembersChange}
        placeholder={t("common.members")}
      />
      <ProjectSelect
        multiple
        projectList="all"
        variant="select-md"
        value={selectedProjects}
        onChange={onProjectsChange}
        placeholder={t("common.projects")}
      />
      <Menu>
        <MenuTrigger
          render={<Button variant="secondary" size="md" stretch="auto" label={t(PERIOD_LABEL_KEYS[period])} />}
        />
        <MenuContent side="bottom" align="start">
          {PERIOD_OPTIONS.map((option) => (
            <MenuItem
              key={option}
              label={t(PERIOD_LABEL_KEYS[option])}
              selected={option === period}
              onClick={() => onPeriodChange(option)}
            />
          ))}
        </MenuContent>
      </Menu>

      <div className="ml-auto flex items-center gap-1">
        <span className="text-caption-sm-regular text-tertiary">{t("common.group_by")}</span>
        {GROUP_BY_OPTIONS.map((option) => (
          <Button
            key={option}
            variant={groupBy === option ? "secondary" : "ghost"}
            size="sm"
            stretch="auto"
            label={t(GROUP_BY_LABEL_KEYS[option])}
            onClick={() => onGroupByChange(option)}
          />
        ))}
      </div>
    </div>
  );
});
