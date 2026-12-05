/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CNCJob, Order } from '../types';
import { isValidYMD } from './cncDashboardDateFilter';
import {
  ASIA_KOLKATA_TZ,
  getKolkataDateParts,
  getKolkataDateString,
  isDateInBounds,
  istDayEndMs,
  istDayStartMs,
  parseDateTimestampMs,
  shiftYMD,
} from './DateRangeFilter';

export type CNCQueueDatePreset =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'thisweek'
  | 'thismonth'
  | 'thisyear'
  | 'custom';

export const CNC_QUEUE_DATE_OPTIONS: ReadonlyArray<{
  id: CNCQueueDatePreset;
  label: string;
}> = [
  { id: 'all', label: 'All Dates' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'thisweek', label: 'This Week' },
  { id: 'thismonth', label: 'This Month' },
  { id: 'thisyear', label: 'This Year' },
  { id: 'custom', label: 'Custom Date Range' },
];

export interface CNCQueueDateTimeFilterState {
  datePreset: CNCQueueDatePreset;
  customStartDate: string;
  customEndDate: string;
  startTime: string; // HH:MM (24h) or ''
  endTime: string; // HH:MM (24h) or ''
}

export interface QueueFilterableItem {
  job_date: string;
  start_time?: string;
  stop_time?: string;
  is_overnight?: boolean;
  rawJob?: CNCJob;
  rawOrder?: Order;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/**
 * Computes inclusive Asia/Kolkata epoch ms bounds for Job Queue date presets.
 */
export function getQueueDateFilterBounds(
  preset: CNCQueueDatePreset,
  customStart?: string,
  customEnd?: string,
  now: Date = new Date()
): {
  startYMD: string | null;
  endYMD: string | null;
  startMs: number | null;
  endMs: number | null;
} {
  if (preset === 'all') {
    return { startYMD: null, endYMD: null, startMs: null, endMs: null };
  }

  const todayYMD = getKolkataDateString(now);
  const { year, month } = getKolkataDateParts(now);

  if (preset === 'today') {
    return {
      startYMD: todayYMD,
      endYMD: todayYMD,
      startMs: istDayStartMs(todayYMD),
      endMs: istDayEndMs(todayYMD),
    };
  }

  if (preset === 'yesterday') {
    const yestYMD = shiftYMD(todayYMD, -1);
    return {
      startYMD: yestYMD,
      endYMD: yestYMD,
      startMs: istDayStartMs(yestYMD),
      endMs: istDayEndMs(yestYMD),
    };
  }

  if (preset === 'thisweek') {
    // ISO week in Asia/Kolkata: Monday..Sunday containing todayYMD
    const [y, m, d] = todayYMD.split('-').map(Number);
    const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
    const diffFromMonday = (dayOfWeek + 6) % 7;
    const weekStartYMD = shiftYMD(todayYMD, -diffFromMonday);
    const weekEndYMD = shiftYMD(weekStartYMD, 6);
    return {
      startYMD: weekStartYMD,
      endYMD: weekEndYMD,
      startMs: istDayStartMs(weekStartYMD),
      endMs: istDayEndMs(weekEndYMD),
    };
  }

  if (preset === 'thismonth') {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const startYMD = `${year}-${pad2(month)}-01`;
    const endYMD = `${year}-${pad2(month)}-${pad2(lastDay)}`;
    return {
      startYMD,
      endYMD,
      startMs: istDayStartMs(startYMD),
      endMs: istDayEndMs(endYMD),
    };
  }

  if (preset === 'thisyear') {
    const startYMD = `${year}-01-01`;
    const endYMD = `${year}-12-31`;
    return {
      startYMD,
      endYMD,
      startMs: istDayStartMs(startYMD),
      endMs: istDayEndMs(endYMD),
    };
  }

  // 'custom'
  const s = customStart?.trim() || '';
  const e = customEnd?.trim() || '';
  const validStart = isValidYMD(s) ? s : null;
  const validEnd = isValidYMD(e) ? e : null;

  if (validStart && validEnd && validEnd < validStart) {
    // Invalid inverted range matches nothing until corrected
    return {
      startYMD: validStart,
      endYMD: validEnd,
      startMs: Number.POSITIVE_INFINITY,
      endMs: Number.NEGATIVE_INFINITY,
    };
  }

  return {
    startYMD: validStart,
    endYMD: validEnd,
    startMs: validStart ? istDayStartMs(validStart) : null,
    endMs: validEnd ? istDayEndMs(validEnd) : null,
  };
}

/**
 * Parses 24-hour "HH:MM" into minutes since midnight [0..1439].
 */
export function parseHHMMToMinutes(hhmm?: string | null): number | null {
  if (!hhmm) return null;
  const match = hhmm.trim().match(/^(\d{1,2}):([0-5]\d)$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23) return null;
  return h * 60 + m;
}

/**
 * Extracts minutes since midnight in Asia/Kolkata from an ISO timestamp / Date / epoch ms.
 */
export function getKolkataMinutesOfDay(dateInput: unknown): number | null {
  if (!dateInput) return null;
  // Date-only strings carry no time-of-day
  if (
    typeof dateInput === 'string' &&
    (/^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim()) ||
      /^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}$/.test(dateInput.trim()))
  ) {
    return null;
  }
  const ms = parseDateTimestampMs(dateInput);
  if (ms === null) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: ASIA_KOLKATA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms));

  const hourStr = parts.find((p) => p.type === 'hour')?.value;
  const minStr = parts.find((p) => p.type === 'minute')?.value;
  if (!hourStr || !minStr) return null;
  const hour = Number(hourStr) % 24;
  const minute = Number(minStr);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return null;
  return hour * 60 + minute;
}

function intervalMatchesTimeBounds(
  intervalStart: number,
  intervalEnd: number,
  filterStart: number | null,
  filterEnd: number | null
): boolean {
  if (filterStart !== null && filterEnd !== null) {
    if (filterEnd < filterStart) return false;
    return intervalStart <= filterEnd && intervalEnd >= filterStart;
  }
  if (filterStart !== null) {
    return intervalEnd >= filterStart;
  }
  if (filterEnd !== null) {
    return intervalStart <= filterEnd;
  }
  return true;
}

function pushSessionIntervals(
  intervals: Array<{ start: number; end: number }>,
  startMin: number | null,
  stopMin: number | null,
  isOvernight?: boolean
): void {
  if (startMin !== null && stopMin !== null) {
    if (isOvernight || stopMin < startMin) {
      intervals.push({ start: startMin, end: 1439 });
      intervals.push({ start: 0, end: stopMin });
    } else {
      intervals.push({ start: startMin, end: stopMin });
    }
    return;
  }
  if (startMin !== null) {
    intervals.push({ start: startMin, end: startMin });
  } else if (stopMin !== null) {
    intervals.push({ start: stopMin, end: stopMin });
  }
}

function matchesItemTimeBounds(
  item: QueueFilterableItem,
  filterStartMin: number | null,
  filterEndMin: number | null
): boolean {
  if (filterStartMin === null && filterEndMin === null) return true;
  if (
    filterStartMin !== null &&
    filterEndMin !== null &&
    filterEndMin < filterStartMin
  ) {
    return false;
  }

  // 1. Check recorded multi-session machine times
  const sessions = item.rawJob?.time_sessions;
  if (Array.isArray(sessions) && sessions.length > 0) {
    const validIntervals: Array<{ start: number; end: number }> = [];
    for (const s of sessions) {
      pushSessionIntervals(
        validIntervals,
        parseHHMMToMinutes(s?.start_time),
        parseHHMMToMinutes(s?.stop_time),
        s?.is_overnight
      );
    }
    if (validIntervals.length > 0) {
      return validIntervals.some((iv) =>
        intervalMatchesTimeBounds(iv.start, iv.end, filterStartMin, filterEndMin)
      );
    }
  }

  // 2. Check legacy single start_time / stop_time
  const startMin = parseHHMMToMinutes(item.start_time ?? item.rawJob?.start_time);
  const stopMin = parseHHMMToMinutes(item.stop_time ?? item.rawJob?.stop_time);
  if (startMin !== null || stopMin !== null) {
    const legacyIntervals: Array<{ start: number; end: number }> = [];
    pushSessionIntervals(
      legacyIntervals,
      startMin,
      stopMin,
      item.is_overnight || item.rawJob?.is_overnight
    );
    return legacyIntervals.some((iv) =>
      intervalMatchesTimeBounds(iv.start, iv.end, filterStartMin, filterEndMin)
    );
  }

  // 3. Fallback to Asia/Kolkata creation / completion time if no spindle run times logged yet
  const fallbackMins =
    getKolkataMinutesOfDay(item.rawJob?.created_at) ??
    getKolkataMinutesOfDay(item.rawOrder?.created_at);
  if (fallbackMins !== null) {
    return intervalMatchesTimeBounds(
      fallbackMins,
      fallbackMins,
      filterStartMin,
      filterEndMin
    );
  }

  return false;
}

/**
 * Evaluates whether a CNC Job Queue item matches the active Date & Time filter.
 */
export function matchesQueueDateAndTimeFilter(
  item: QueueFilterableItem,
  filter: CNCQueueDateTimeFilterState,
  now: Date = new Date()
): boolean {
  const { startMs, endMs } = getQueueDateFilterBounds(
    filter.datePreset,
    filter.customStartDate,
    filter.customEndDate,
    now
  );

  if (startMs !== null || endMs !== null) {
    if (startMs !== null && endMs !== null && endMs < startMs) {
      return false;
    }
    const dateValue =
      item.job_date || item.rawJob?.created_at || item.rawOrder?.created_at;
    if (!isDateInBounds(dateValue, startMs, endMs)) {
      return false;
    }
  }

  const filterStartMin = parseHHMMToMinutes(filter.startTime);
  const filterEndMin = parseHHMMToMinutes(filter.endTime);

  return matchesItemTimeBounds(item, filterStartMin, filterEndMin);
}
