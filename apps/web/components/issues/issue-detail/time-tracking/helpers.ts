/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { format, isValid } from "date-fns";

/** Convert an ISO datetime into the `datetime-local` input value in local time. */
export const toDateTimeLocalInput = (value: string | number | Date): string => {
  const date = new Date(value);
  if (!isValid(date)) return "";
  return format(date, "yyyy-MM-dd'T'HH:mm");
};

/** Convert a `datetime-local` input value into an ISO datetime understood by the API. */
export const fromDateTimeLocalInput = (value: string): string | undefined => {
  if (!value) return undefined;
  const date = new Date(value);
  if (!isValid(date)) return undefined;
  return date.toISOString();
};

/** Minutes between two timestamps, rounded up so short intervals never become zero. */
export const getWorklogMinutes = (startedAt: string | Date, endedAt: string | Date): number => {
  const start = new Date(startedAt).getTime();
  const end = new Date(endedAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.max(1, Math.ceil((end - start) / 60000));
};

export const formatWorklogDateTime = (value: string | Date, formatToken = "MMM d, HH:mm"): string => {
  const date = new Date(value);
  if (!isValid(date)) return "";
  return format(date, formatToken);
};

/** Render the tracked interval, showing the date once when both ends share a day. */
export const formatWorklogRange = (startedAt: string | Date, endedAt: string | Date): string => {
  const start = new Date(startedAt);
  const end = new Date(endedAt);
  if (!isValid(start) || !isValid(end)) return "";
  if (format(start, "yyyy-MM-dd") === format(end, "yyyy-MM-dd")) {
    return `${format(start, "MMM d, HH:mm")} – ${format(end, "HH:mm")}`;
  }
  return `${format(start, "MMM d, HH:mm")} – ${format(end, "MMM d, HH:mm")}`;
};

export const ACTIVE_WORKLOG_TIMER_KEY = "plane-worklog-active-timer";
const LEGACY_WORKLOG_TIMER_PREFIX = "plane-worklog-timer-";
const UUID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const LEGACY_TIMER_KEY_REGEX = new RegExp(
  `^${LEGACY_WORKLOG_TIMER_PREFIX}(.*)-(${UUID_PATTERN})-(${UUID_PATTERN})$`,
  "i"
);

export type TActiveWorklogTimer = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  startedAt: number;
  projectIdentifier?: string;
  sequenceId?: number | null;
  issueName?: string;
};

const clearLegacyWorklogTimers = () => {
  const keys: string[] = [];
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (key?.startsWith(LEGACY_WORKLOG_TIMER_PREFIX)) keys.push(key);
  }
  keys.forEach((key) => window.localStorage.removeItem(key));
};

/**
 * Read the single active timer from localStorage. Also understands the legacy
 * per-issue keys (`plane-worklog-timer-<slug>-<projectId>-<issueId>` storing a
 * bare timestamp) so a timer started before this format change is not lost.
 */
export const getActiveWorklogTimer = (): TActiveWorklogTimer | null => {
  if (typeof window === "undefined") return null;
  const stored = window.localStorage.getItem(ACTIVE_WORKLOG_TIMER_KEY);
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as Partial<TActiveWorklogTimer>;
      if (
        parsed &&
        typeof parsed.workspaceSlug === "string" &&
        typeof parsed.projectId === "string" &&
        typeof parsed.issueId === "string" &&
        typeof parsed.startedAt === "number" &&
        Number.isFinite(parsed.startedAt)
      ) {
        return parsed as TActiveWorklogTimer;
      }
    } catch {
      // fall through to legacy keys
    }
  }

  let legacyTimer: TActiveWorklogTimer | null = null;
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (!key?.startsWith(LEGACY_WORKLOG_TIMER_PREFIX)) continue;
    const match = key.match(LEGACY_TIMER_KEY_REGEX);
    const startedAt = Number(window.localStorage.getItem(key));
    if (!match || !Number.isFinite(startedAt) || startedAt <= 0) continue;
    const candidate: TActiveWorklogTimer = {
      workspaceSlug: match[1],
      projectId: match[2],
      issueId: match[3],
      startedAt,
    };
    if (!legacyTimer || candidate.startedAt > legacyTimer.startedAt) legacyTimer = candidate;
  }
  return legacyTimer;
};

export const saveActiveWorklogTimer = (timer: TActiveWorklogTimer) => {
  if (typeof window === "undefined") return;
  clearLegacyWorklogTimers();
  window.localStorage.setItem(ACTIVE_WORKLOG_TIMER_KEY, JSON.stringify(timer));
};

export const clearActiveWorklogTimer = () => {
  if (typeof window === "undefined") return;
  clearLegacyWorklogTimers();
  window.localStorage.removeItem(ACTIVE_WORKLOG_TIMER_KEY);
};

export const isSameWorklogTimer = (
  timer: TActiveWorklogTimer,
  workspaceSlug: string,
  projectId: string,
  issueId: string
) => timer.workspaceSlug === workspaceSlug && timer.projectId === projectId && timer.issueId === issueId;

export const getWorklogIssueLink = (timer: TActiveWorklogTimer) =>
  `/${timer.workspaceSlug}/projects/${timer.projectId}/issues/${timer.issueId}`;
