import { addText, kindOf, stepKg } from './load';
import type { Exercise, Session, SetLog, State } from './types';
export { fmtW } from './format';

type Lift = Pick<SetLog, 'w' | 'r'>;

/** The one rule for "better": more weight wins, and at the same weight more reps wins.
 *  (Not estimated max or total kg: those call 40×12 → 45×7 a step back.) */
export const beats = (a: Lift, b: Lift) => a.w > b.w || (a.w === b.w && a.r > b.r);

export const topSet = <T extends Lift>(sets: T[]): T | null => sets.reduce<T | null>((top, x) => (!top || beats(x, top) ? x : top), null);

const done = (s: State) => s.sessions.filter((x) => x.end);

/** holes, bar + plates and plain weight can't be compared, so each only sees its own history */
const sameKind = (s: State, exId: string) => {
  const ex = s.exercises[exId];
  const k = ex ? kindOf(ex) : 'weight';
  return (x: SetLog) => (x.u ?? 'weight') === k;
};

/** Sets of an exercise in the most recent finished session (excluding one) that contained it */
export function lastSets(s: State, exId: string, excludeSessionId?: string): { sets: SetLog[]; at: number } | null {
  const list = done(s);
  const same = sameKind(s, exId);
  for (let i = list.length - 1; i >= 0; i--) {
    const ses = list[i];
    if (ses.id === excludeSessionId) continue;
    const sets = ses.sets.filter((x) => x.exId === exId && same(x));
    if (sets.length) return { sets, at: ses.start };
  }
  return null;
}

export interface Target {
  w: number;
  r: number;
  why: string;
}

/** Double progression: hit the top of the range on every set → add weight, else add a rep */
export function target(ex: Exercise, last: SetLog[] | undefined): Target | null {
  if (!last?.length) return null;
  const topW = Math.max(...last.map((x) => x.w));
  const atTop = last.filter((x) => x.w === topW);
  const allMaxed = atTop.length >= Math.min(ex.sets, last.length) && atTop.every((x) => x.r >= ex.repMax);
  if (allMaxed) return { w: topW + stepKg(ex), r: ex.repMin, why: addText(ex) };
  const minReps = Math.min(...atTop.map((x) => x.r));
  return { w: topW, r: Math.min(minReps + 1, ex.repMax), why: '+1 rep' };
}

/** What to prefill for the next set */
export function prefill(ex: Exercise, sessionSets: SetLog[], last: SetLog[] | undefined): { w: number; r: number } {
  const k = kindOf(ex);
  const mine = sessionSets.filter((x) => x.exId === ex.id && (x.u ?? 'weight') === k);
  if (mine.length) {
    const p = mine[mine.length - 1];
    return { w: p.w, r: p.r };
  }
  const t = target(ex, last);
  if (t) return { w: t.w, r: t.r };
  return { w: k === 'holes' ? 5 : 20, r: ex.repMin };
}

/** Heaviest set ever logged for an exercise in finished sessions (before a time) */
export function bestSet(s: State, exId: string, beforeT = Infinity) {
  const same = sameKind(s, exId);
  return topSet(done(s).flatMap((ses) => ses.sets.filter((x) => x.exId === exId && x.t < beforeT && same(x))));
}

/** One point per finished session: your heaviest set that day (more reps wins a tie) */
export function topSets(s: State, exId: string) {
  const same = sameKind(s, exId);
  const pts: { t: number; set: SetLog }[] = [];
  for (const ses of done(s)) {
    const top = topSet(ses.sets.filter((x) => x.exId === exId && same(x)));
    if (top) pts.push({ t: ses.start, set: top });
  }
  return pts;
}

export function volume(sets: SetLog[]) {
  return sets.reduce((a, x) => (x.u === 'holes' ? a : a + x.w * x.r), 0); // holes aren't a real weight
}

export function nextDayId(s: State): string | undefined {
  const list = done(s);
  if (!s.days.length) return undefined;
  const last = list[list.length - 1];
  if (!last) return s.days[0].id;
  const i = s.days.findIndex((d) => d.id === last.dayId);
  return s.days[(i + 1) % s.days.length].id;
}

export function lastDone(s: State, dayId: string): Session | undefined {
  const list = done(s).filter((x) => x.dayId === dayId);
  return list[list.length - 1];
}

export function estMinutes(s: State, exIds: string[]) {
  let sec = 0;
  for (const id of exIds) {
    const ex = s.exercises[id];
    if (ex) sec += ex.sets * (ex.rest + 45);
  }
  return Math.round(sec / 60 / 5) * 5;
}

/** PRs set in a session: an exercise's top set, when it beats every earlier set of that exercise */
export function sessionPRs(s: State, ses: Session) {
  const prs: SetLog[] = [];
  const byEx = new Map<string, SetLog>();
  for (const x of ses.sets) {
    if (!sameKind(s, x.exId)(x)) continue;
    const prevBest = bestSet(s, x.exId, ses.start);
    const cur = byEx.get(x.exId);
    if (prevBest && beats(x, prevBest) && (!cur || beats(x, cur))) byEx.set(x.exId, x);
  }
  byEx.forEach((v) => prs.push(v));
  return prs;
}

export function ago(t: number) {
  const d = Math.floor((startOfDay(Date.now()) - startOfDay(t)) / 864e5);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d} days ago`;
  return `${Math.round(d / 7)} weeks ago`;
}

export function startOfDay(t: number) {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export const mmss = (sec: number) => {
  sec = Math.max(0, Math.ceil(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
