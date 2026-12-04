/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CNCJob, CNCTool, Order } from '../types';
import { getJobRunningMinutes } from './cncHelpers';
import {
  getKolkataDateParts,
  getKolkataDateString,
  isDateInBounds,
  istDayEndMs,
  istDayStartMs,
  parseDateTimestampMs,
  shiftYMD,
} from './DateRangeFilter';

export type CNCDashboardDatePreset =
  | 'today'
  | 'yesterday'
  | '7days'
  | '30days'
  | 'currentmonth'
  | 'lastmonth'
  | 'all'
  | 'custom';

export const CNC_DATE_FILTER_OPTIONS: ReadonlyArray<{
  id: CNCDashboardDatePreset;
  label: string;
}> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7days', label: '7 Days' },
  { id: '30days', label: '30 Days' },
  { id: 'currentmonth', label: 'Current Month' },
  { id: 'lastmonth', label: 'Last Month' },
  { id: 'all', label: 'All Time' },
  { id: 'custom', label: 'Custom Range' },
];

export interface WorkshopCostParameters {
  loanEmi: number;
  worker1Salary: number;
  worker2Salary: number;
  toolsConsumables: number;
  electricityMisc: number;
  workingDays: number;
}

export interface CNCDateFilterBounds {
  preset: CNCDashboardDatePreset;
  startYMD: string | null;
  endYMD: string | null;
  startMs: number | null;
  endMs: number | null;
  isValid: boolean;
  displayLabel: string;
  compactBadgeLabel: string;
  periodDays: number | null;
}

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function isValidYMD(value?: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return false;
  const [y, m, d] = value.trim().split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function formatYMDShort(ymd: string, includeYear: boolean = false): string {
  if (!isValidYMD(ymd)) return ymd;
  const [y, m, d] = ymd.split('-').map(Number);
  const monthLabel = MONTH_SHORT_NAMES[m - 1] ?? '';
  return includeYear ? `${d} ${monthLabel} ${y}` : `${d} ${monthLabel}`;
}

export function countCalendarDaysInclusive(startYMD: string, endYMD: string): number {
  if (!isValidYMD(startYMD) || !isValidYMD(endYMD)) return 1;
  const [sy, sm, sd] = startYMD.split('-').map(Number);
  const [ey, em, ed] = endYMD.split('-').map(Number);
  const sUtc = Date.UTC(sy, sm - 1, sd);
  const eUtc = Date.UTC(ey, em - 1, ed);
  if (eUtc < sUtc) return 0;
  return Math.floor((eUtc - sUtc) / 86_400_000) + 1;
}

/**
 * Counts effective working days across a [startYMD, endYMD] span by capping each
 * calendar month's contribution at `workingDaysPerMonth` (and equating full calendar
 * months to exact `workingDaysPerMonth` so a full month equals 1x monthly overhead).
 */
export function countEffectiveWorkingDaysInSpan(
  startYMD: string,
  endYMD: string,
  workingDaysPerMonth: number
): number {
  const safeWorkingDays = Math.max(1, Math.round(workingDaysPerMonth || 26));
  if (!isValidYMD(startYMD) || !isValidYMD(endYMD) || endYMD < startYMD) {
    return 1;
  }
  if (startYMD === endYMD) return 1;

  const [sy, sm, sd] = startYMD.split('-').map(Number);
  const [ey, em, ed] = endYMD.split('-').map(Number);

  let total = 0;
  let y = sy;
  let m = sm;

  while (y < ey || (y === ey && m <= em)) {
    const daysInThisMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const spanStartDay = y === sy && m === sm ? sd : 1;
    const spanEndDay = y === ey && m === em ? ed : daysInThisMonth;
    const coveredDays = Math.max(0, spanEndDay - spanStartDay + 1);
    const isFullCalendarMonth = spanStartDay === 1 && spanEndDay === daysInThisMonth;

    total += isFullCalendarMonth
      ? safeWorkingDays
      : Math.min(coveredDays, safeWorkingDays);

    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }

  return Math.max(1, total);
}

/**
 * Resolves inclusive Asia/Kolkata epoch bounds and labels for all 8 CNC Dashboard presets.
 */
export function getCNCDateFilterBounds(
  preset: CNCDashboardDatePreset,
  customStart?: string,
  customEnd?: string,
  now: Date = new Date()
): CNCDateFilterBounds {
  const todayYMD = getKolkataDateString(now);
  const { year, month } = getKolkataDateParts(now);

  if (preset === 'today') {
    return {
      preset,
      startYMD: todayYMD,
      endYMD: todayYMD,
      startMs: istDayStartMs(todayYMD),
      endMs: istDayEndMs(todayYMD),
      isValid: true,
      displayLabel: `Today • ${formatYMDShort(todayYMD, true)}`,
      compactBadgeLabel: `Today • ${formatYMDShort(todayYMD, false)}`,
      periodDays: 1,
    };
  }

  if (preset === 'yesterday') {
    const yestYMD = shiftYMD(todayYMD, -1);
    return {
      preset,
      startYMD: yestYMD,
      endYMD: yestYMD,
      startMs: istDayStartMs(yestYMD),
      endMs: istDayEndMs(yestYMD),
      isValid: true,
      displayLabel: `Yesterday • ${formatYMDShort(yestYMD, true)}`,
      compactBadgeLabel: `Yesterday • ${formatYMDShort(yestYMD, false)}`,
      periodDays: 1,
    };
  }

  if (preset === '7days') {
    const startYMD = shiftYMD(todayYMD, -6);
    return {
      preset,
      startYMD,
      endYMD: todayYMD,
      startMs: istDayStartMs(startYMD),
      endMs: istDayEndMs(todayYMD),
      isValid: true,
      displayLabel: `Last 7 Days • ${formatYMDShort(startYMD)} – ${formatYMDShort(todayYMD, true)}`,
      compactBadgeLabel: `7 Days • ${formatYMDShort(startYMD)} – ${formatYMDShort(todayYMD)}`,
      periodDays: 7,
    };
  }

  if (preset === '30days') {
    const startYMD = shiftYMD(todayYMD, -29);
    return {
      preset,
      startYMD,
      endYMD: todayYMD,
      startMs: istDayStartMs(startYMD),
      endMs: istDayEndMs(todayYMD),
      isValid: true,
      displayLabel: `Last 30 Days • ${formatYMDShort(startYMD)} – ${formatYMDShort(todayYMD, true)}`,
      compactBadgeLabel: `30 Days • ${formatYMDShort(startYMD)} – ${formatYMDShort(todayYMD)}`,
      periodDays: 30,
    };
  }

  if (preset === 'currentmonth') {
    const startYMD = `${year}-${pad2(month)}-01`;
    const monthTitle = `${MONTH_SHORT_NAMES[month - 1]} ${year}`;
    return {
      preset,
      startYMD,
      endYMD: todayYMD,
      startMs: istDayStartMs(startYMD),
      endMs: istDayEndMs(todayYMD),
      isValid: true,
      displayLabel: `Current Month • ${monthTitle} (1 – ${formatYMDShort(todayYMD)})`,
      compactBadgeLabel: `${MONTH_SHORT_NAMES[month - 1]} ${year} MTD`,
      periodDays: countCalendarDaysInclusive(startYMD, todayYMD),
    };
  }

  if (preset === 'lastmonth') {
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
    const startYMD = `${prevYear}-${pad2(prevMonth)}-01`;
    const endYMD = `${prevYear}-${pad2(prevMonth)}-${pad2(lastDay)}`;
    const monthTitle = `${MONTH_SHORT_NAMES[prevMonth - 1]} ${prevYear}`;
    return {
      preset,
      startYMD,
      endYMD,
      startMs: istDayStartMs(startYMD),
      endMs: istDayEndMs(endYMD),
      isValid: true,
      displayLabel: `Last Month • ${monthTitle}`,
      compactBadgeLabel: `${monthTitle}`,
      periodDays: lastDay,
    };
  }

  if (preset === 'custom') {
    const s = customStart?.trim() || '';
    const e = customEnd?.trim() || '';
    const valid = isValidYMD(s) && isValidYMD(e) && e >= s;
    if (!valid) {
      return {
        preset,
        startYMD: isValidYMD(s) ? s : null,
        endYMD: isValidYMD(e) ? e : null,
        startMs: null,
        endMs: null,
        isValid: false,
        displayLabel: 'Custom Range',
        compactBadgeLabel: 'Custom Range',
        periodDays: null,
      };
    }
    const sameYear = s.slice(0, 4) === e.slice(0, 4);
    const sameDay = s === e;
    const labelRange = sameDay
      ? formatYMDShort(s, true)
      : `${formatYMDShort(s, !sameYear)} – ${formatYMDShort(e, true)}`;
    return {
      preset,
      startYMD: s,
      endYMD: e,
      startMs: istDayStartMs(s),
      endMs: istDayEndMs(e),
      isValid: true,
      displayLabel: `Custom • ${labelRange}`,
      compactBadgeLabel: sameDay
        ? formatYMDShort(s, false)
        : `${formatYMDShort(s, false)} – ${formatYMDShort(e, false)}`,
      periodDays: countCalendarDaysInclusive(s, e),
    };
  }

  // 'all'
  return {
    preset: 'all',
    startYMD: null,
    endYMD: null,
    startMs: null,
    endMs: null,
    isValid: true,
    displayLabel: 'All Time (Complete History)',
    compactBadgeLabel: 'All Time',
    periodDays: null,
  };
}

/**
 * Deduplicates CNCJob records by `id` (retaining the latest record by updated_at/completed_at/created_at)
 * to guarantee zero double-counting of revenue, jobs, or machining hours.
 */
export function deduplicateCNCJobs(jobs: ReadonlyArray<CNCJob>): CNCJob[] {
  const map = new Map<string, CNCJob>();
  for (const job of jobs || []) {
    if (!job || !job.id) continue;
    const existing = map.get(job.id);
    if (!existing) {
      map.set(job.id, job);
      continue;
    }
    const existingTs =
      parseDateTimestampMs(existing.updated_at || existing.completed_at || existing.created_at) ?? 0;
    const incomingTs =
      parseDateTimestampMs(job.updated_at || job.completed_at || job.created_at) ?? 0;
    if (incomingTs >= existingTs) {
      map.set(job.id, job);
    }
  }
  return Array.from(map.values());
}

/**
 * Completion / billing timestamp used for Completed Jobs & Revenue Earned.
 * Prefers explicit `completed_at`, falling back to `job_date`, `updated_at`, `created_at`.
 */
export function getJobCompletionBillingTimestamp(job: CNCJob): unknown {
  return job.completed_at || job.job_date || job.updated_at || job.created_at;
}

/**
 * Creation / scheduled workflow timestamp used for Active / Queued / Pending jobs.
 */
export function getJobActivityTimestamp(job: CNCJob): unknown {
  return job.job_date || job.created_at || job.updated_at;
}

/**
 * Machining-log timestamp used for cumulative spindle / machining hours.
 */
export function getJobMachiningTimestamp(job: CNCJob): unknown {
  return job.job_date || job.completed_at || job.updated_at || job.created_at;
}

export interface CNCDashboardComputedMetrics {
  bounds: CNCDateFilterBounds;
  completedJobsCount: number;
  inProgressJobsCount: number;
  queuedJobsCount: number;
  reworkJobsCount: number;
  activeQueueCount: number;
  revenueEarned: number;
  machiningMinutes: number;
  machiningHours: string;
  monthlyCostTarget: number;
  dailyBreakEven: number;
  recommendedDailyTarget: number;
  effectiveTargetDays: number;
  periodBreakEvenTarget: number;
  periodRecommendedTarget: number;
  netSurplus: number;
  isSurplus: boolean;
  targetAchievementPct: number;
  surplusPct: number;
  toBreakEvenAmount: number;
  toolsNeedingAttentionCount: number;
  qaPassRatePct: number;
}

export function computeCNCDashboardMetrics(params: {
  cncJobs: ReadonlyArray<CNCJob>;
  pendingQueueOrders: ReadonlyArray<Order>;
  cncTools: ReadonlyArray<CNCTool>;
  preset: CNCDashboardDatePreset;
  customStart?: string;
  customEnd?: string;
  costConfig: WorkshopCostParameters;
  now?: Date;
}): CNCDashboardComputedMetrics {
  const {
    cncJobs,
    pendingQueueOrders,
    cncTools,
    preset,
    customStart,
    customEnd,
    costConfig,
    now = new Date(),
  } = params;

  const bounds = getCNCDateFilterBounds(preset, customStart, customEnd, now);
  const { startMs, endMs } = bounds;

  const dedupedJobs = deduplicateCNCJobs(cncJobs);

  // Build set of order IDs already tracked by a CNCJob so pending orders are never double-counted
  const jobOrderIds = new Set<string>();
  for (const job of dedupedJobs) {
    if (job.order_id) jobOrderIds.add(job.order_id);
  }

  // 1. Completed Jobs & Revenue: strictly actual completion/billing records (status === 'Completed')
  const completedJobs = dedupedJobs.filter(
    (j) =>
      j.status === 'Completed' &&
      isDateInBounds(getJobCompletionBillingTimestamp(j), startMs, endMs)
  );
  const revenueEarned = completedJobs.reduce(
    (sum, j) => sum + (Number(j.amount) || 0),
    0
  );

  // 2. Active / Queued / Rework Jobs: scheduled/creation workflow timestamp
  const inProgressJobs = dedupedJobs.filter(
    (j) =>
      j.status === 'In Progress' &&
      isDateInBounds(getJobActivityTimestamp(j), startMs, endMs)
  );
  const queuedJobs = dedupedJobs.filter(
    (j) =>
      (j.status === 'Queued' || j.status === 'Pending') &&
      isDateInBounds(getJobActivityTimestamp(j), startMs, endMs)
  );
  const reworkJobs = dedupedJobs.filter(
    (j) =>
      j.status === 'Rework' &&
      isDateInBounds(getJobActivityTimestamp(j), startMs, endMs)
  );

  const pendingOrdersInRange = (pendingQueueOrders || []).filter((ord) => {
    if (!ord || jobOrderIds.has(ord.id)) return false;
    return isDateInBounds(ord.updated_at || ord.created_at, startMs, endMs);
  });

  // 3. Machining Hours: strictly actual machining logs via getJobRunningMinutes
  const machiningMinutes = dedupedJobs.reduce((sum, j) => {
    if (!isDateInBounds(getJobMachiningTimestamp(j), startMs, endMs)) return sum;
    return sum + getJobRunningMinutes(j);
  }, 0);
  const machiningHours = (machiningMinutes / 60).toFixed(1);

  // 4. Workshop Cost Structure Targets (preserving exact fixed overhead parameters & formulas)
  const monthlyCostTarget =
    (Number(costConfig.loanEmi) || 0) +
    (Number(costConfig.worker1Salary) || 0) +
    (Number(costConfig.worker2Salary) || 0) +
    (Number(costConfig.toolsConsumables) || 0) +
    (Number(costConfig.electricityMisc) || 0);

  const workingDays = Math.max(1, Number(costConfig.workingDays) || 26);
  const dailyBreakEven = monthlyCostTarget / workingDays;
  const recommendedDailyTarget = dailyBreakEven * 1.2;

  let effectiveTargetDays = 1;
  if (bounds.preset === 'today' || bounds.preset === 'yesterday') {
    effectiveTargetDays = 1;
  } else if (bounds.preset === 'lastmonth') {
    effectiveTargetDays = workingDays;
  } else if (bounds.preset === 'all') {
    const todayYMD = getKolkataDateString(now);
    let earliestMs: number | null = null;
    for (const j of dedupedJobs) {
      const candidates = [
        j.completed_at,
        j.job_date,
        j.created_at,
        j.updated_at,
      ];
      for (const c of candidates) {
        const ms = parseDateTimestampMs(c);
        if (ms !== null && (earliestMs === null || ms < earliestMs)) {
          earliestMs = ms;
        }
      }
    }
    const earliestYMD =
      earliestMs !== null ? getKolkataDateString(new Date(earliestMs)) : todayYMD;
    const spanStart = earliestYMD <= todayYMD ? earliestYMD : todayYMD;
    effectiveTargetDays = countEffectiveWorkingDaysInSpan(
      spanStart,
      todayYMD,
      workingDays
    );
  } else if (bounds.startYMD && bounds.endYMD && bounds.isValid) {
    effectiveTargetDays = countEffectiveWorkingDaysInSpan(
      bounds.startYMD,
      bounds.endYMD,
      workingDays
    );
  }

  const periodBreakEvenTarget =
    bounds.preset === 'lastmonth'
      ? monthlyCostTarget
      : dailyBreakEven * effectiveTargetDays;
  const periodRecommendedTarget = periodBreakEvenTarget * 1.2;

  const netSurplus = revenueEarned - periodBreakEvenTarget;
  const isSurplus = netSurplus >= 0;
  const targetAchievementPct =
    periodBreakEvenTarget > 0 ? (revenueEarned / periodBreakEvenTarget) * 100 : 0;
  const surplusPct =
    periodBreakEvenTarget > 0
      ? ((revenueEarned - periodBreakEvenTarget) / periodBreakEvenTarget) * 100
      : 0;
  const toBreakEvenAmount = Math.max(0, Math.round(periodBreakEvenTarget - revenueEarned));

  // Tool Health remains real-time workshop bit stock/condition alerts
  const toolsNeedingAttentionCount = (cncTools || []).filter(
    (t) =>
      t.condition === 'Needs Resharpening' ||
      t.condition === 'Worn Out' ||
      t.condition === 'Dull' ||
      t.quantity_in_stock <= (t.min_stock_level ?? t.reorder_level ?? 1)
  ).length;

  const totalQualitySample = completedJobs.length + reworkJobs.length;
  const qaPassRatePct =
    totalQualitySample > 0
      ? Math.round((completedJobs.length / totalQualitySample) * 100)
      : 100;

  return {
    bounds,
    completedJobsCount: completedJobs.length,
    inProgressJobsCount: inProgressJobs.length,
    queuedJobsCount: queuedJobs.length,
    reworkJobsCount: reworkJobs.length,
    activeQueueCount: queuedJobs.length + pendingOrdersInRange.length,
    revenueEarned,
    machiningMinutes,
    machiningHours,
    monthlyCostTarget,
    dailyBreakEven,
    recommendedDailyTarget,
    effectiveTargetDays,
    periodBreakEvenTarget,
    periodRecommendedTarget,
    netSurplus,
    isSurplus,
    targetAchievementPct,
    surplusPct,
    toBreakEvenAmount,
    toolsNeedingAttentionCount,
    qaPassRatePct,
  };
}
