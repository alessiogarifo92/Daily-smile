import { dayNumber } from '../../shared/dates';

/**
 * When the card "Made you smile?" may show on Today: from the third day the message is read,
 * at most once every 7 days, at most 4 times in all, never after sharing or after two dismissals.
 */
export const MIN_DAYS = 3;
export const DAYS_BETWEEN = 7;
export const MAX_SHOWN = 4;
export const MAX_DISMISSED = 2;

export const INVITE_KEY = 'daily-smile:share:v1';

export interface InviteState {
  /** Different days on which the message was read, and the last of them. */
  days: number;
  lastDay: string | null;
  shown: number;
  shownOn: string | null;
  dismissed: number;
  shared: boolean;
}

export function newInviteState(): InviteState {
  return { days: 0, lastDay: null, shown: 0, shownOn: null, dismissed: 0, shared: false };
}

export function recordRead(s: InviteState, today: string): InviteState {
  return s.lastDay === today ? s : { ...s, days: s.days + 1, lastDay: today };
}

export function recordShown(s: InviteState, today: string): InviteState {
  return { ...s, shown: s.shown + 1, shownOn: today };
}

export function inviteDue(s: InviteState, today: string): boolean {
  if (s.shared || s.days < MIN_DAYS || s.shown >= MAX_SHOWN || s.dismissed >= MAX_DISMISSED) return false;
  // Absolute: a date in the future, from a clock since put right, must not silence it for years.
  return s.shownOn === null || Math.abs(dayNumber(today) - dayNumber(s.shownOn)) >= DAYS_BETWEEN;
}

const count = (v: unknown): number => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : 0);
const day = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

type KV = Pick<Storage, 'getItem' | 'setItem'>;

/** Reads the stored state field by field; anything invalid starts again from zero. */
export function loadInvite(storage: KV | undefined): InviteState {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(INVITE_KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return newInviteState();
    const r = raw as Record<string, unknown>;
    return { days: count(r.days), lastDay: day(r.lastDay), shown: count(r.shown), shownOn: day(r.shownOn), dismissed: count(r.dismissed), shared: r.shared === true };
  } catch {
    return newInviteState();
  }
}

/** False when the browser cannot keep it: the card must not show then, or it would never stop. */
export function saveInvite(storage: KV | undefined, state: InviteState): boolean {
  if (!storage) return false;
  try {
    storage.setItem(INVITE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
