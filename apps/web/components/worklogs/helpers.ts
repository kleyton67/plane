/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { format, startOfMonth, startOfQuarter, startOfWeek, subDays } from "date-fns";
import type { TWorkLogGroupBy, TWorkLogPeriod } from "@plane/types";

/** First day covered by each preset window; `null` means "all time". */
export const getPeriodStart = (period: TWorkLogPeriod): Date | null => {
  const now = new Date();
  switch (period) {
    case "today":
      return now;
    case "week":
      return startOfWeek(now, { weekStartsOn: 1 });
    case "month":
      return startOfMonth(now);
    case "quarter":
      return startOfQuarter(now);
    default:
      return null;
  }
};

/**
 * Build the `created_at` filter understood by the API's date filter:
 * comma-separated `<date>;after` / `<date>;before` pairs.
 */
export const getCreatedAtFilter = (period: TWorkLogPeriod): string | undefined => {
  const start = getPeriodStart(period);
  if (!start) return undefined;
  return `${format(start, "yyyy-MM-dd")};after`;
};

export const getLastNDaysFilter = (days: number): string => `${format(subDays(new Date(), days), "yyyy-MM-dd")};after`;

export const PERIOD_OPTIONS: TWorkLogPeriod[] = ["today", "week", "month", "quarter", "all"];

export const GROUP_BY_OPTIONS: TWorkLogGroupBy[] = ["user", "project", "date"];
