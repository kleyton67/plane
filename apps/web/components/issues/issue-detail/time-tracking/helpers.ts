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
