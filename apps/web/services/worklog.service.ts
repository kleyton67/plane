/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import type { TIssueWorkLogTimesheetResponse, TWorkLogSummary } from "@plane/types";
// services
import { APIService } from "@/services/api.service";

export type TWorkLogTimesheetQuery = {
  /** Comma-separated member ids. */
  logged_by?: string;
  /** Comma-separated project ids. */
  project?: string;
  /** `date;after` / `date;before` pairs, comma separated, applied to the worklog start. */
  started_at?: string;
  cursor?: string;
  per_page?: number;
};

export class WorkLogService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async fetchWorkLogs(
    workspaceSlug: string,
    query: TWorkLogTimesheetQuery = {}
  ): Promise<TIssueWorkLogTimesheetResponse> {
    return this.get(`/api/workspaces/${workspaceSlug}/worklogs/`, { params: query })
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async fetchWorkLogSummary(workspaceSlug: string, query: TWorkLogTimesheetQuery = {}): Promise<TWorkLogSummary> {
    return this.get(`/api/workspaces/${workspaceSlug}/worklogs/summary/`, {
      params: {
        logged_by: query.logged_by,
        project: query.project,
        started_at: query.started_at,
      },
    })
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }
}
