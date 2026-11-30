import { BY_ID, STRUCTURES } from "./syllabus";

export type Stat = { right: number; wrong: number; streak: number; last: number };
export type Stats = Record<string, Stat>;

const MASTERY_STREAK = 3;

export function emptyStat(): Stat {
  return { right: 0, wrong: 0, streak: 0, last: 0 };
}

export function recordAnswer(stats: Stats, id: string, correct: boolean, now: number): Stats {
  const old = stats[id] ?? emptyStat();
  const next: Stat = {
    right: old.right + (correct ? 1 : 0),
    wrong: old.wrong + (correct ? 0 : 1),
    streak: correct ? old.streak + 1 : 0,
    last: now,
  };
  return { ...stats, [id]: next };
}

export function mastery(stat: Stat | undefined): number {
  if (!stat) return 0;
  return Math.min(1, stat.streak / MASTERY_STREAK);
}

function isOpenMiss(stat: Stat | undefined): boolean {
  return stat !== undefined && stat.wrong > 0 && stat.streak === 0;
}

// Both directions: A lists B as confusable, or B lists A.
const NEIGHBOURS: Record<string, Set<string>> = {};
for (const s of STRUCTURES) {
  for (const other of s.confuse ?? []) {
    if (!NEIGHBOURS[s.id]) NEIGHBOURS[s.id] = new Set();
    if (!NEIGHBOURS[other]) NEIGHBOURS[other] = new Set();
    NEIGHBOURS[s.id].add(other);
    NEIGHBOURS[other].add(s.id);
  }
}

export function confusables(id: string): string[] {
  return [...(NEIGHBOURS[id] ?? [])].filter((other) => BY_ID[other] !== undefined);
}

export function weight(id: string, stats: Stats): number {
  const stat = stats[id];
  let value = 1;
  if (!stat) {
    value = 3;
  } else {
    const attempts = stat.right + stat.wrong;
    value = 1 + (4 * stat.wrong) / attempts;
    if (isOpenMiss(stat)) value += 4;
    if (stat.streak >= MASTERY_STREAK) value = 0.25;
  }
  for (const neighbour of NEIGHBOURS[id] ?? []) {
    if (isOpenMiss(stats[neighbour])) {
      value += 3;
      break;
    }
  }
  return value;
}

export function pickNext(candidates: string[], stats: Stats, rand: () => number, avoid?: string): string {
  let pool = candidates.filter((id) => id !== avoid);
  if (pool.length === 0) pool = candidates;
  let total = 0;
  const weights: number[] = [];
  for (const id of pool) {
    const w = weight(id, stats);
    weights.push(w);
    total += w;
  }
  let roll = rand() * total;
  for (let i = 0; i < pool.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

export function isMissed(stat: Stat | undefined): boolean {
  return stat !== undefined && stat.wrong > 0 && stat.streak < MASTERY_STREAK;
}

// One round of questions: every candidate once, shuffled, not opening with the one just asked.
export function buildDeck(candidates: string[], stats: Stats, missedOnly: boolean, rand: () => number, avoid?: string): string[] {
  let pool = candidates;
  if (missedOnly) pool = candidates.filter((id) => isMissed(stats[id]));
  const deck = shuffle(pool, rand);
  const last = deck.length - 1;
  if (last > 0 && deck[0] === avoid) {
    deck[0] = deck[last];
    deck[last] = avoid;
  }
  return deck;
}

export function shuffle<T>(items: T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}
