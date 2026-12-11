/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { set } from "lodash-es";
import { action, computed, makeObservable, observable, runInAction } from "mobx";
// services
import type { TIssueServiceType, TIssueWorkLog, TIssueWorkLogIdsMap, TIssueWorkLogMap } from "@plane/types";
import { IssueService } from "@/services/issue";
// types
import type { IIssueDetail } from "./root.store";

export interface IIssueWorkLogStoreActions {
  addWorkLogs: (issueId: string, worklogs: TIssueWorkLog[]) => void;
  fetchWorkLogs: (workspaceSlug: string, projectId: string, issueId: string) => Promise<TIssueWorkLog[]>;
  createWorkLog: (
    workspaceSlug: string,
    projectId: string,
    issueId: string,
    data: { duration: number; description?: string }
  ) => Promise<TIssueWorkLog>;
  updateWorkLog: (
    workspaceSlug: string,
    projectId: string,
    issueId: string,
    worklogId: string,
    data: { duration?: number; description?: string }
  ) => Promise<TIssueWorkLog>;
  removeWorkLog: (workspaceSlug: string, projectId: string, issueId: string, worklogId: string) => Promise<void>;
}

export interface IIssueWorkLogStore extends IIssueWorkLogStoreActions {
  // observables
  worklogs: TIssueWorkLogIdsMap;
  worklogMap: TIssueWorkLogMap;
  // computed
  issueWorkLogs: string[] | undefined;
  // helper methods
  getWorkLogsByIssueId: (issueId: string) => string[] | undefined;
  getWorkLogById: (worklogId: string) => TIssueWorkLog | undefined;
}

export class IssueWorkLogStore implements IIssueWorkLogStore {
  // observables
  worklogs: TIssueWorkLogIdsMap = {};
  worklogMap: TIssueWorkLogMap = {};
  // root store
  rootIssueDetailStore: IIssueDetail;
  // services
  issueService;
  serviceType;

  constructor(rootStore: IIssueDetail, serviceType: TIssueServiceType) {
    makeObservable(this, {
      // observables
      worklogs: observable,
      worklogMap: observable,
      // computed
      issueWorkLogs: computed,
      // actions
      addWorkLogs: action.bound,
      fetchWorkLogs: action,
      createWorkLog: action,
      updateWorkLog: action,
      removeWorkLog: action,
    });
    this.serviceType = serviceType;
    this.rootIssueDetailStore = rootStore;
    this.issueService = new IssueService(serviceType);
  }

  // computed
  get issueWorkLogs() {
    const issueId = this.rootIssueDetailStore.peekIssue?.issueId;
    if (!issueId) return undefined;
    return this.worklogs[issueId] ?? undefined;
  }

  // helper methods
  getWorkLogsByIssueId = (issueId: string) => {
    if (!issueId) return undefined;
    return this.worklogs[issueId] ?? undefined;
  };

  getWorkLogById = (worklogId: string) => {
    if (!worklogId) return undefined;
    return this.worklogMap[worklogId] ?? undefined;
  };

  // actions
  addWorkLogs = (issueId: string, worklogs: TIssueWorkLog[]) => {
    runInAction(() => {
      this.worklogs[issueId] = worklogs.map((worklog) => worklog.id);
      worklogs.forEach((worklog) => set(this.worklogMap, worklog.id, worklog));
    });
  };

  fetchWorkLogs = async (workspaceSlug: string, projectId: string, issueId: string) => {
    const response = await this.issueService.fetchIssueWorkLogs(workspaceSlug, projectId, issueId);
    this.addWorkLogs(issueId, response);
    return response;
  };

  createWorkLog = async (
    workspaceSlug: string,
    projectId: string,
    issueId: string,
    data: { duration: number; description?: string }
  ) => {
    const response = await this.issueService.createIssueWorkLog(workspaceSlug, projectId, issueId, data);
    runInAction(() => {
      if (!this.worklogs[issueId]) this.worklogs[issueId] = [];
      this.worklogs[issueId].unshift(response.id);
      set(this.worklogMap, response.id, response);
    });
    return response;
  };

  updateWorkLog = async (
    workspaceSlug: string,
    projectId: string,
    issueId: string,
    worklogId: string,
    data: { duration?: number; description?: string }
  ) => {
    const initialData = { ...this.worklogMap[worklogId] };
    const patch = data as Partial<TIssueWorkLog>;
    try {
      runInAction(() => {
        Object.keys(patch).forEach((key) => {
          set(this.worklogMap, [worklogId, key], patch[key as keyof TIssueWorkLog]);
        });
      });
      const response = await this.issueService.updateIssueWorkLog(workspaceSlug, projectId, issueId, worklogId, data);
      runInAction(() => {
        set(this.worklogMap, worklogId, response);
      });
      return response;
    } catch (error) {
      runInAction(() => {
        Object.keys(initialData).forEach((key) => {
          set(this.worklogMap, [worklogId, key], initialData[key as keyof TIssueWorkLog]);
        });
      });
      throw error;
    }
  };

  removeWorkLog = async (workspaceSlug: string, projectId: string, issueId: string, worklogId: string) => {
    await this.issueService.deleteIssueWorkLog(workspaceSlug, projectId, issueId, worklogId);
    runInAction(() => {
      const index = this.worklogs[issueId]?.findIndex((id) => id === worklogId) ?? -1;
      if (index >= 0) this.worklogs[issueId].splice(index, 1);
      delete this.worklogMap[worklogId];
    });
  };
}
