  /**
   * @license
   * SPDX-License-Identifier: Apache-2.0
   */

  import { CNCJob, CNCMachineTimeSession, User, UserRole } from '../types';
  import { getKolkataDateString, parseDateTimestampMs, shiftYMD } from './DateRangeFilter';

  export const CNC_MACHINES = ['Small', 'Big'] as const;
  export type CNCMachineOption = (typeof CNC_MACHINES)[number];
  export type NormalizedCNCMachineType = CNCMachineOption | 'Unknown';

  /**
   * Classifies a job's assigned machine strictly into 'Small', 'Big', or 'Unknown'.
   * Missing, blank, or unrecognized values return 'Unknown' and are never silently
   * mapped to 'Small' or 'Big'.
   */
  export function resolveNormalizedCNCMachine(
    machineName?: string | null
  ): NormalizedCNCMachineType {
    if (typeof machineName !== 'string') return 'Unknown';
    const normalized = machineName.trim().toLowerCase();
    if (normalized === 'small') return 'Small';
    if (normalized === 'big') return 'Big';
    return 'Unknown';
  }

  export const CNC_STANDARD_MATERIALS = ['Teak Wood', 'Akashi', 'Shivan'] as const;
  export const CNC_MATERIAL_OPTIONS = ['Teak Wood', 'Akashi', 'Shivan', 'Other'] as const;
  export type CNCMaterialOption = (typeof CNC_MATERIAL_OPTIONS)[number];

  export const CNC_TOOL_OPTIONS: readonly string[] = [
    '60° V-Groove Carving Bit (1/2" Shank)',
    '6mm Solid Carbide Ball Nose',
    '90° V-Carve Chamfer Bit (1/2" Shank)',
    'Ball nose 1.5 mm',
    'Ball nose 2 mm',
    'Ball nose 4 mm',
    'Ball nose 5 mm',
    'Ball nose 6 mm',
    'Ball nose 8 mm',
    'Ball nose 12 mm',
    'Flat end mill 6 mm',
    'Flat end mill 12 mm',
    'Straight router 6 mm',
    'Straight router 12 mm',
    'Surfacing bit 25 mm',
    'Taper Ball nose 1 mm',
    'Taper Ball nose 3 mm',
    'Taper Ball nose 4 mm',
    'Tapper Ballnose 1.5 mm',
    'Tapper Ballnose 2 mm',
    'Turning Bit',
    'V-bit 60° (carving)',
    'V-bit 90°',
  ] as const;

  export function parseMaterialSelection(savedMaterial?: string | null): {
    materialOption: CNCMaterialOption;
    customMaterial: string;
  } {
    const trimmed = (savedMaterial || '').trim();
    if (!trimmed) {
      return { materialOption: 'Teak Wood', customMaterial: '' };
    }
    const matchedPreset = CNC_STANDARD_MATERIALS.find(
      (opt) => opt.toLowerCase() === trimmed.toLowerCase()
    );
    if (matchedPreset) {
      return { materialOption: matchedPreset, customMaterial: '' };
    }
    if (trimmed.toLowerCase() === 'other') {
      return { materialOption: 'Other', customMaterial: '' };
    }
    return { materialOption: 'Other', customMaterial: trimmed };
  }

  export function resolveMaterialForSave(
    materialOption: CNCMaterialOption,
    customMaterial: string
  ): { isValid: boolean; value: string; error?: string } {
    if (materialOption === 'Other') {
      const trimmedCustom = (customMaterial || '').trim();
      if (!trimmedCustom) {
        return {
          isValid: false,
          value: '',
          error: 'Please enter a custom Wood / Material name.',
        };
      }
      if (trimmedCustom.toLowerCase() === 'other') {
        return {
          isValid: false,
          value: '',
          error: 'Please enter the actual material name instead of "Other".',
        };
      }
      return { isValid: true, value: trimmedCustom };
    }
    return { isValid: true, value: materialOption };
  }

  export function getJobDisplayName(job?: Partial<CNCJob> | null): string {
    if (!job) return '';
    return (job.jobName || '').trim() || (job.customer_name || '').trim() || '';
  }

  /**
   * Returns Asia/Kolkata (IST) calendar date in YYYY-MM-DD without OS-timezone drift.
   */
  export function getLocalDateYYYYMMDD(date: Date = new Date()): string {
    return getKolkataDateString(date);
  }

  /**
   * Returns current time in Asia/Kolkata (IST) in strict 24-hour HH:MM format.
   */
  export function getKolkataTimeHHMM(date: Date = new Date()): string {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const rawHour = parts.find((p) => p.type === 'hour')?.value ?? '00';
    const hour = rawHour === '24' ? '00' : rawHour.padStart(2, '0');
    const minute = (parts.find((p) => p.type === 'minute')?.value ?? '00').padStart(2, '0');
    return `${hour}:${minute}`;
  }

  /**
   * Returns current workshop time (Asia/Kolkata IST) in 24-hour HH:MM format.
   */
  export function getLocalTimeHHMM(date: Date = new Date()): string {
    return getKolkataTimeHHMM(date);
  }

  /**
   * Formats a YYYY-MM-DD string, ISO timestamp, or Date into DD/MM/YYYY.
   */
  export function formatDateDDMMYYYY(dateInput?: string | Date | null): string {
    if (!dateInput) return '—';
    if (dateInput instanceof Date) {
      if (isNaN(dateInput.getTime())) return '—';
      const [yyyy, mm, dd] = getKolkataDateString(dateInput).split('-');
      return `${dd}/${mm}/${yyyy}`;
    }
    const str = String(dateInput).trim();
    if (!str) return '—';
    const ymdMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymdMatch) {
      return `${ymdMatch[3]}/${ymdMatch[2]}/${ymdMatch[1]}`;
    }
    const dmyMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (dmyMatch) {
      return str;
    }
    const parsedMs = parseDateTimestampMs(str);
    if (parsedMs !== null) {
      const [yyyy, mm, dd] = getKolkataDateString(new Date(parsedMs)).split('-');
      return `${dd}/${mm}/${yyyy}`;
    }
    return str;
  }

  /**
   * Validates strict 24-hour HH:MM format (00:00 to 23:59).
   */
  export function isValid24HourTime(value?: string | null): boolean {
    if (!value) return false;
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
  }

  /**
   * Normalizes single-digit hours like "9:30" -> "09:30" on blur if valid.
   */
  export function normalize24HourTimeInput(value: string): string {
    const trimmed = value.trim();
    const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return trimmed;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    return trimmed;
  }

  export function parse24HourTimeToMinutes(hhmm?: string | null): number | null {
    if (!hhmm || !isValid24HourTime(hhmm)) return null;
    const [hStr, mStr] = hhmm.trim().split(':');
    return Number(hStr) * 60 + Number(mStr);
  }

  export type TimePeriod = 'AM' | 'PM';

  export interface Time12HourParts {
    hour: number; // 1..12
    minute: number; // 0..59
    period: TimePeriod;
  }

  /**
   * Converts a 24-hour HH:MM string (e.g. "00:15", "09:30", "13:45") into 12-hour parts.
   * Returns null if the input is empty or invalid.
   */
  export function parse24HourTo12Hour(hhmm?: string | null): Time12HourParts | null {
    if (!hhmm) return null;
    const normalized = normalize24HourTimeInput(hhmm);
    if (!isValid24HourTime(normalized)) return null;
    const [hStr, mStr] = normalized.split(':');
    const h24 = Number(hStr);
    const minute = Number(mStr);
    const period: TimePeriod = h24 >= 12 ? 'PM' : 'AM';
    const hour = h24 % 12 === 0 ? 12 : h24 % 12;
    return { hour, minute, period };
  }

  /**
   * Converts 12-hour parts (hour 1..12, minute 0..59, AM/PM) into strict 24-hour HH:MM.
   */
  export function format12HourTo24Hour(hour: number, minute: number, period: TimePeriod): string {
    const safeHour = Math.max(1, Math.min(12, Math.round(hour)));
    const safeMinute = Math.max(0, Math.min(59, Math.round(minute)));
    let h24 = safeHour % 12;
    if (period === 'PM') {
      h24 += 12;
    }
    return `${String(h24).padStart(2, '0')}:${String(safeMinute).padStart(2, '0')}`;
  }

  /**
   * Formats 12-hour parts as "hh:mm AM/PM" (e.g. "09:30 AM").
   */
  export function format12HourPartsDisplay(parts: Time12HourParts): string {
    return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')} ${parts.period}`;
  }

  /**
   * Formats a 24-hour HH:MM string as "hh:mm AM/PM" (e.g. "13:45" -> "01:45 PM").
   * Returns empty string if input is empty or invalid.
   */
  export function format24HourTo12HourDisplay(hhmm?: string | null): string {
    const parts = parse24HourTo12Hour(hhmm);
    if (!parts) return '';
    return format12HourPartsDisplay(parts);
  }

  /**
   * Formats integer minutes into 24-hour duration HH:MM (e.g. 150 -> "02:30").
   */
  export function formatMinutesToHHMM(totalMinutes: number): string {
    const safe = Math.max(0, Math.round(Number(totalMinutes) || 0));
    const hrs = Math.floor(safe / 60);
    const mins = safe % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }

  export interface RunningTimeResult {
    isValid: boolean;
    formatted: string;
    minutes: number;
    isOvernight: boolean;
    error?: string;
  }

  /**
   * Calculates CNC Machine Running Time in HH:MM from 24-hour Start Time and Stop Time.
   * Supports same-day (Stop > Start) and overnight shifts (Stop < Start when isOvernight=true).
   */
  export function calculateMachineRunningTime(
    startTime?: string | null,
    stopTime?: string | null,
    isOvernight = false
  ): RunningTimeResult {
    const start = (startTime || '').trim();
    const stop = (stopTime || '').trim();

    if (!start || !stop) {
      return {
        isValid: false,
        formatted: '',
        minutes: 0,
        isOvernight,
        error: 'Start Time and Stop Time are required.',
      };
    }

    if (!isValid24HourTime(start) || !isValid24HourTime(stop)) {
      return {
        isValid: false,
        formatted: '',
        minutes: 0,
        isOvernight,
        error: 'Select valid Start Time and Stop Time values.',
      };
    }

    const startMins = parse24HourTimeToMinutes(start)!;
    const stopMins = parse24HourTimeToMinutes(stop)!;

    if (startMins === stopMins) {
      return {
        isValid: false,
        formatted: '',
        minutes: 0,
        isOvernight,
        error: 'Stop Time cannot be the same as Start Time.',
      };
    }

    let diffMinutes = 0;
    if (stopMins > startMins) {
      diffMinutes = stopMins - startMins;
    } else {
      if (!isOvernight) {
        const startDisplay = format24HourTo12HourDisplay(start) || start;
        const stopDisplay = format24HourTo12HourDisplay(stop) || stop;
        return {
          isValid: false,
          formatted: '',
          minutes: 0,
          isOvernight: false,
          error: `Stop Time (${stopDisplay}) is earlier than Start Time (${startDisplay}). Enable "Overnight shift" if the job ran past midnight.`,
        };
      }
      diffMinutes = 24 * 60 - startMins + stopMins;
    }

    return {
      isValid: true,
      formatted: formatMinutesToHHMM(diffMinutes),
      minutes: diffMinutes,
      isOvernight: stopMins < startMins ? true : isOvernight,
    };
  }

  export interface TimeSessionDraft {
    id: string;
    session_date?: string;
    start_time: string;
    stop_time: string;
    is_overnight: boolean;
  }

  export interface EvaluatedTimeSession extends TimeSessionDraft {
    index: number;
    result: RunningTimeResult;
  }

  export interface MultiSessionEvaluation {
    sessions: EvaluatedTimeSession[];
    validSessions: CNCMachineTimeSession[];
    totalMinutes: number;
    totalFormatted: string;
    allValid: boolean;
    hasAnyInput: boolean;
    error?: string;
  }

  export function createEmptyTimeSession(id?: string): TimeSessionDraft {
    return {
      id: id || `session_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      start_time: '',
      stop_time: '',
      is_overnight: false,
    };
  }

  export function normalizeJobTimeSessions(job?: Partial<CNCJob> | null): TimeSessionDraft[] {
    if (Array.isArray(job?.time_sessions) && job.time_sessions.length > 0) {
      return job.time_sessions.map((s, idx) => ({
        id: (s?.id || '').trim() || `session_${idx + 1}`,
        session_date: s?.session_date ? s.session_date.trim() : undefined,
        start_time: (s?.start_time || '').trim(),
        stop_time: (s?.stop_time || '').trim(),
        is_overnight: Boolean(s?.is_overnight),
      }));
    }
    if ((job?.start_time || '').trim() || (job?.stop_time || '').trim()) {
      return [
        {
          id: 'session_1',
          session_date: job?.job_date ? job.job_date.trim() : undefined,
          start_time: (job?.start_time || '').trim(),
          stop_time: (job?.stop_time || '').trim(),
          is_overnight: Boolean(job?.is_overnight),
        },
      ];
    }
    return [createEmptyTimeSession('session_1')];
  }

  export function evaluateTimeSessions(sessions: TimeSessionDraft[]): MultiSessionEvaluation {
    const safeSessions = sessions.length > 0 ? sessions : [createEmptyTimeSession('session_1')];
    const evaluated: EvaluatedTimeSession[] = safeSessions.map((session, index) => ({
      ...session,
      index,
      result: calculateMachineRunningTime(
        session.start_time,
        session.stop_time,
        Boolean(session.is_overnight)
      ),
    }));

    const hasAnyInput = evaluated.some(
      (s) => Boolean(s.start_time.trim()) || Boolean(s.stop_time.trim())
    );

    const validSessions: CNCMachineTimeSession[] = [];
    let totalMinutes = 0;
    let firstError: string | undefined;

    evaluated.forEach((item) => {
      if (item.result.isValid) {
        totalMinutes += item.result.minutes;
        validSessions.push({
          id: item.id,
          ...(item.session_date && /^\d{4}-\d{2}-\d{2}$/.test(item.session_date.trim())
            ? { session_date: item.session_date.trim() }
            : {}),
          start_time: normalize24HourTimeInput(item.start_time),
          stop_time: normalize24HourTimeInput(item.stop_time),
          running_time: item.result.formatted,
          duration_minutes: item.result.minutes,
          is_overnight: item.result.isOvernight,
        });
      } else if (!firstError) {
        const prefix = evaluated.length > 1 ? `Session ${item.index + 1}: ` : '';
        firstError = `${prefix}${item.result.error || 'Select valid Start Time and Stop Time values.'}`;
      }
    });

    const allValid = evaluated.every((s) => s.result.isValid);

    return {
      sessions: evaluated,
      validSessions,
      totalMinutes,
      totalFormatted: formatMinutesToHHMM(totalMinutes),
      allValid,
      hasAnyInput,
      error: allValid ? undefined : firstError,
    };
  }

  export function normalizeUserRole(role?: UserRole | string | null): string {
    if (!role) return '';
    return String(role).trim().toLowerCase().replace(/[\s-]+/g, '_');
  }

  export function isSuperAdminRole(role?: UserRole | string | null): boolean {
    return normalizeUserRole(role) === 'super_admin';
  }

  export function isAdminRole(role?: UserRole | string | null): boolean {
    const norm = normalizeUserRole(role);
    return norm === 'admin' || norm === 'super_admin';
  }

  export function isOperatorRole(role?: UserRole | string | null): boolean {
    const norm = normalizeUserRole(role);
    return norm === 'cnc_operator' || norm === 'operator';
  }

  export function isCNCManagerRole(role?: UserRole | string | null): boolean {
    const norm = normalizeUserRole(role);
    return norm === 'cnc_workshop' || norm === 'cnc_manager';
  }

  export function isUserActiveStatus(user?: { status?: string; is_active?: boolean } | null): boolean {
    if (!user) return false;
    const status = (user.status || (user.is_active ? 'ACTIVE' : 'INACTIVE')).toUpperCase();
    return status === 'ACTIVE';
  }

  /**
   * Returns all CNC operators (active + inactive) from the central user directory.
   */
  export function getAllCNCOperators(users: User[]): User[] {
    const seen = new Set<string>();
    return (users || []).filter((u) => {
      if (!u || !u.id || seen.has(u.id)) return false;
      if (!isOperatorRole(u.role)) return false;
      seen.add(u.id);
      return true;
    });
  }

  /**
   * Returns only ACTIVE CNC operators for dropdowns & job assignments.
   */
  export function getActiveCNCOperators(users: User[]): User[] {
    return getAllCNCOperators(users).filter((u) => isUserActiveStatus(u));
  }

  /**
   * Checks whether a CNCJob belongs to the given operator (by operator_id or legacy operator_name fallback).
   */
  export function jobBelongsToOperator(job: CNCJob, user: User): boolean {
    if (!job || !user) return false;
    if (job.operator_id && job.operator_id.trim()) {
      return job.operator_id.trim() === user.id;
    }
    const jobOpName = (job.operator_name || '').trim().toLowerCase();
    const userName = (user.name || '').trim().toLowerCase();
    return Boolean(jobOpName && userName && jobOpName === userName);
  }

  /**
   * Filters active (non-deleted), deduplicated CNC jobs according to role permissions:
   * - Operators see ONLY their own assigned jobs.
   * - Admins / Super Admins / CNC Managers see all active jobs.
   */
  export function filterJobsForUser(jobs: CNCJob[], currentUser: User): CNCJob[] {
    if (!currentUser) return [];
    const seen = new Set<string>();
    const activeUnique = (jobs || []).filter((j) => {
      if (!j || !j.id || j.is_deleted || Boolean(j.deleted_at)) return false;
      if (seen.has(j.id)) return false;
      seen.add(j.id);
      return true;
    });
    if (isOperatorRole(currentUser.role)) {
      return activeUnique.filter((j) => jobBelongsToOperator(j, currentUser));
    }
    return activeUnique;
  }

  function isCancelledCNCStatus(status?: string | null): boolean {
    return String(status || '').trim().toLowerCase() === 'cancelled';
  }

  function isInvalidOrCancelledSession(session?: CNCMachineTimeSession | null): boolean {
    if (!session) return true;
    const raw = session as CNCMachineTimeSession & {
      is_cancelled?: boolean;
      cancelled?: boolean;
      is_deleted?: boolean;
      deleted_at?: unknown;
    };
    if (raw.is_cancelled || raw.cancelled || raw.is_deleted || Boolean(raw.deleted_at)) {
      return true;
    }
    const hasStartInput = Boolean(raw.start_time && String(raw.start_time).trim());
    const hasStopInput = Boolean(raw.stop_time && String(raw.stop_time).trim());
    if (hasStartInput || hasStopInput) {
      const startNorm = raw.start_time ? normalize24HourTimeInput(raw.start_time) : '';
      const stopNorm = raw.stop_time ? normalize24HourTimeInput(raw.stop_time) : '';
      const startM = parse24HourTimeToMinutes(startNorm);
      const stopM = parse24HourTimeToMinutes(stopNorm);
      if (hasStartInput && hasStopInput) {
        if (startM === null || stopM === null || startM === stopM) {
          return true;
        }
      } else if (hasStartInput && startM === null) {
        return true;
      } else if (hasStopInput && stopM === null) {
        return true;
      }
    }
    return false;
  }

  /**
   * Resolves numeric machine running minutes from time_sessions, machine_running_time, or legacy run_time_minutes.
   */
  export function getJobRunningMinutes(job: CNCJob): number {
    if (!job || job.is_deleted || Boolean(job.deleted_at) || isCancelledCNCStatus(job.status)) {
      return 0;
    }
    if (Array.isArray(job.time_sessions) && job.time_sessions.length > 0) {
      const seenSessionIds = new Set<string>();
      let sum = 0;
      for (const s of job.time_sessions) {
        if (isInvalidOrCancelledSession(s)) continue;
        const sessionId = typeof s.id === 'string' ? s.id.trim() : '';
        if (sessionId) {
          if (seenSessionIds.has(sessionId)) continue;
          seenSessionIds.add(sessionId);
        }
        const startNorm = s.start_time ? normalize24HourTimeInput(s.start_time) : '';
        const stopNorm = s.stop_time ? normalize24HourTimeInput(s.stop_time) : '';
        const startM = parse24HourTimeToMinutes(startNorm);
        const stopM = parse24HourTimeToMinutes(stopNorm);
        if (startM !== null && stopM !== null && startM !== stopM) {
          const span = s.is_overnight || stopM < startM ? 1440 - startM + stopM : stopM - startM;
          sum += Math.max(0, Math.round(span));
        } else if (!s.start_time && !s.stop_time) {
          sum += Math.max(0, Math.round(Number(s.duration_minutes) || 0));
        }
      }
      return sum;
    }
    if (job.machine_running_time) {
      const match = job.machine_running_time.trim().match(/^(\d+):([0-5]\d)$/);
      if (match) {
        return Number(match[1]) * 60 + Number(match[2]);
      }
    }
    return Math.max(0, Math.round(Number(job.run_time_minutes ?? job.completion_time_minutes ?? 0) || 0));
  }

  function normalizeISTCalendarYMD(input?: unknown): string | null {
    if (input === null || input === undefined || input === '') return null;
    if (typeof input === 'string') {
      const trimmed = input.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const [y, m, d] = trimmed.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d));
        if (
          dt.getUTCFullYear() === y &&
          dt.getUTCMonth() === m - 1 &&
          dt.getUTCDate() === d
        ) {
          return trimmed;
        }
        return null;
      }
      const dmy = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (dmy) {
        const d = Number(dmy[1]);
        const m = Number(dmy[2]);
        const y = Number(dmy[3]);
        const dt = new Date(Date.UTC(y, m - 1, d));
        if (
          dt.getUTCFullYear() === y &&
          dt.getUTCMonth() === m - 1 &&
          dt.getUTCDate() === d
        ) {
          return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        }
        return null;
      }
    }
    const ms = parseDateTimestampMs(input);
    if (ms === null) return null;
    return getKolkataDateString(new Date(ms));
  }

  function addMinutesSlice(
    map: Record<string, number>,
    ymd: string,
    minutes: number
  ): void {
    const safeMins = Math.max(0, Math.round(minutes));
    if (safeMins <= 0) return;
    map[ymd] = (map[ymd] || 0) + safeMins;
  }

  function allocateIntervalMinutesByISTDate(
    map: Record<string, number>,
    baseYMD: string,
    startTime?: string | null,
    stopTime?: string | null,
    isOvernight?: boolean,
    fallbackDurationMinutes?: number
  ): boolean {
    const hasStartInput = Boolean(startTime && String(startTime).trim());
    const hasStopInput = Boolean(stopTime && String(stopTime).trim());
    const startNorm = startTime ? normalize24HourTimeInput(startTime) : '';
    const stopNorm = stopTime ? normalize24HourTimeInput(stopTime) : '';
    const startM = parse24HourTimeToMinutes(startNorm);
    const stopM = parse24HourTimeToMinutes(stopNorm);

    if (startM !== null && stopM !== null && startM !== stopM) {
      if (isOvernight || stopM < startM) {
        // Split cleanly across Asia/Kolkata midnight boundary:
        // [start_time -> 24:00) on baseYMD, [00:00 -> stop_time] on baseYMD + 1 day
        const preMidnight = 1440 - startM;
        const postMidnight = stopM;
        addMinutesSlice(map, baseYMD, preMidnight);
        if (postMidnight > 0) {
          addMinutesSlice(map, shiftYMD(baseYMD, 1), postMidnight);
        }
        return true;
      }
      addMinutesSlice(map, baseYMD, stopM - startM);
      return true;
    }

    // Only allow fallback duration when no explicit interval strings were provided (true duration-only legacy sessions).
    // Reject invalid intervals (e.g. equal start/stop times or unparseable timestamps).
    if (!hasStartInput && !hasStopInput && fallbackDurationMinutes && fallbackDurationMinutes > 0) {
      addMinutesSlice(map, baseYMD, fallbackDurationMinutes);
      return true;
    }

    return false;
  }

  /**
   * Splits a CNCJob's machining minutes across its actual Asia/Kolkata calendar dates.
   * Overnight sessions (e.g., 23:00 on Dec 5 -> 02:00 on Dec 6) allocate 60 min to Dec 5
   * and 120 min to Dec 6 instead of attributing the entire duration to one date.
   */
  export function splitCNCJobMachiningMinutesByISTDate(
    job: CNCJob
  ): Record<string, number> {
    const slices: Record<string, number> = {};
    if (!job || job.is_deleted || Boolean(job.deleted_at) || isCancelledCNCStatus(job.status)) {
      return slices;
    }

    const jobBaseYMD = normalizeISTCalendarYMD(job.job_date);

    if (Array.isArray(job.time_sessions) && job.time_sessions.length > 0) {
      const seenSessionIds = new Set<string>();
      for (const session of job.time_sessions) {
        if (isInvalidOrCancelledSession(session)) continue;
        const sessionId = typeof session.id === 'string' ? session.id.trim() : '';
        if (sessionId) {
          if (seenSessionIds.has(sessionId)) continue;
          seenSessionIds.add(sessionId);
        }
        const sessionBaseYMD =
          normalizeISTCalendarYMD(session?.session_date) || jobBaseYMD;
        if (!sessionBaseYMD) continue;
        allocateIntervalMinutesByISTDate(
          slices,
          sessionBaseYMD,
          session?.start_time,
          session?.stop_time,
          Boolean(session?.is_overnight),
          Number(session?.duration_minutes) || 0
        );
      }
      return slices;
    }

    if (!jobBaseYMD) return slices;

    if (job.start_time || job.stop_time) {
      const allocatedLegacyInterval = allocateIntervalMinutesByISTDate(
        slices,
        jobBaseYMD,
        job.start_time,
        job.stop_time,
        Boolean(job.is_overnight),
        getJobRunningMinutes(job)
      );
      if (allocatedLegacyInterval) return slices;
      // Do not fall back to generic duration when start_time == stop_time or invalid explicit timestamps exist
      if (job.start_time && job.stop_time) return slices;
    }

    const fallbackTotal = getJobRunningMinutes(job);
    if (fallbackTotal > 0) {
      addMinutesSlice(slices, jobBaseYMD, fallbackTotal);
    }
    return slices;
  }

  /**
   * Returns total machining minutes contributed by a job within inclusive IST date bounds.
   * When startYMD and endYMD are both null (All Time), returns full running minutes.
   */
  export function sumCNCJobMachiningMinutesInRange(
    job: CNCJob,
    startYMD: string | null,
    endYMD: string | null
  ): number {
    if (!job || job.is_deleted || Boolean(job.deleted_at) || isCancelledCNCStatus(job.status)) {
      return 0;
    }
    const slices = splitCNCJobMachiningMinutesByISTDate(job);
    if (!startYMD && !endYMD) {
      const sliceSum = Object.values(slices).reduce((sum, m) => sum + m, 0);
      return sliceSum > 0 ? sliceSum : getJobRunningMinutes(job);
    }

    let total = 0;
    for (const [ymd, mins] of Object.entries(slices)) {
      if (startYMD && ymd < startYMD) continue;
      if (endYMD && ymd > endYMD) continue;
      total += mins;
    }
    return total;
  }

  /**
   * Convenience helper returning machining minutes logged on a single IST YYYY-MM-DD date.
   */
  export function getJobMachiningMinutesOnDate(job: CNCJob, ymd: string): number {
    return sumCNCJobMachiningMinutesInRange(job, ymd, ymd);
  }

  /**
   * Returns HH:MM string for display in queue, dashboard, and reports (with multi-session and legacy minute fallback).
   */
  export function getJobRunningTimeDisplay(job: CNCJob): string {
    if (job.machine_running_time && /^\d+:[0-5]\d$/.test(job.machine_running_time.trim())) {
      return job.machine_running_time.trim();
    }
    const mins = getJobRunningMinutes(job);
    if (mins > 0) {
      return formatMinutesToHHMM(mins);
    }
    return '—';
  }

  export interface OperatorJobStats {
    assignedCount: number;
    queuedCount: number;
    inProgressCount: number;
    completedCount: number;
    totalRunningMinutes: number;
    totalRunningHHMM: string;
    assignedJobs: CNCJob[];
  }

  export function computeOperatorJobStats(operator: User, jobs: CNCJob[]): OperatorJobStats {
    const seen = new Set<string>();
    const assignedJobs = (jobs || []).filter((j) => {
      if (!j || !j.id || j.is_deleted || Boolean(j.deleted_at)) return false;
      if (seen.has(j.id)) return false;
      seen.add(j.id);
      return jobBelongsToOperator(j, operator);
    });
    const queuedCount = assignedJobs.filter((j) => j.status === 'Queued' || j.status === 'Pending').length;
    const inProgressCount = assignedJobs.filter((j) => j.status === 'In Progress').length;
    const completedCount = assignedJobs.filter((j) => j.status === 'Completed').length;
    const totalRunningMinutes = assignedJobs.reduce((sum, j) => sum + getJobRunningMinutes(j), 0);

    return {
      assignedCount: assignedJobs.length,
      queuedCount,
      inProgressCount,
      completedCount,
      totalRunningMinutes,
      totalRunningHHMM: formatMinutesToHHMM(totalRunningMinutes),
      assignedJobs,
    };
  }

  /**
   * Generates deterministic SHA-256 hex digest (used for privacy-preserving operatorInvites document IDs).
   */
  export async function sha256Hex(input: string): Promise<string> {
    const normalized = input.trim().toLowerCase();
    const data = new TextEncoder().encode(normalized);
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
