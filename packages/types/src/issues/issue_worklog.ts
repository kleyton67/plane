/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { IProjectLite } from "../project";
import type { IUserLite } from "../users";

export type TIssueWorkLog = {
  id: string;
  issue: string;
  project: string;
  workspace: string;
  logged_by: string;
  logged_by_detail?: IUserLite;
  description: string;
  /** Start of the tracked interval (ISO datetime). */
  started_at: string;
  /** End of the tracked interval (ISO datetime). */
  ended_at: string;
  /** Duration in minutes, derived by the API from `started_at`/`ended_at`. */
  duration: number;
  created_at: string;
  updated_at: string;
};

/** Writable fields of a worklog: time is always stored as a start/end interval. */
export type TIssueWorkLogPayload = {
  started_at: string;
  ended_at: string;
  description?: string;
};

export type TIssueWorkLogMap = {
  [worklog_id: string]: TIssueWorkLog;
};

export type TIssueWorkLogIdsMap = {
  [issue_id: string]: string[];
};

/** Just enough of a work item to identify a timesheet row. */
export type TIssueWorkLogTimesheetIssue = {
  id: string;
  name: string;
  sequence_id: number;
  project_id: string;
};

/** A worklog as returned by the workspace timesheet endpoints. */
export type TIssueWorkLogTimesheetEntry = TIssueWorkLog & {
  issue_detail: TIssueWorkLogTimesheetIssue;
  project_detail: IProjectLite;
};

/** Cursor-paginated response of the workspace timesheet list. */
export type TIssueWorkLogTimesheetResponse = {
  results: TIssueWorkLogTimesheetEntry[];
  count: number;
  total_count: number;
  total_results: number;
  total_pages: number;
  next_cursor: string;
  prev_cursor: string;
  next_page_results: boolean;
  prev_page_results: boolean;
};

type TWorkLogSummaryTotals = {
  total_minutes: number;
  worklog_count: number;
};

export type TWorkLogSummaryByUser = TWorkLogSummaryTotals & {
  logged_by: string;
  logged_by_detail: IUserLite | null;
};

export type TWorkLogSummaryByProject = TWorkLogSummaryTotals & {
  project: string;
  project_detail: IProjectLite | null;
};

export type TWorkLogSummaryByDate = TWorkLogSummaryTotals & {
  /** ISO date (`YYYY-MM-DD`). */
  date: string;
};

/** Aggregated timesheet returned by `/worklogs/summary/`. */
export type TWorkLogSummary = {
  total_minutes: number;
  total_worklogs: number;
  by_user: TWorkLogSummaryByUser[];
  by_project: TWorkLogSummaryByProject[];
  by_date: TWorkLogSummaryByDate[];
};

/** Preset windows offered by the timesheet period picker. */
export type TWorkLogPeriod = "today" | "week" | "month" | "quarter" | "all";

/** How the summary table groups the filtered worklogs. */
export type TWorkLogGroupBy = "user" | "project" | "date";
