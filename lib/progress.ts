import { LABS, STRUCTURES, practicable } from "./syllabus";
import { Stats, confusables, isMissed, mastery } from "./adaptive";

export type ExamResult = {
  date: number;
  score: number;
  total: number;
  labs: number[];
  missed: string[];
};

export type Progress = { stats: Stats; exams: ExamResult[]; favourites: string[] };

export type LabSummary = { right: number; wrong: number; total: number; seen: number; mastered: number };
export type Summary = {
  labs: Record<number, LabSummary>;
  review: string[];
  confusedPairs: [string, string][];
  masteredTotal: number;
  total: number;
};

const STORAGE_KEY = "knes259-progress-v1";

export function emptyProgress(): Progress {
  return { stats: {}, exams: [], favourites: [] };
}

// Saved progress as the current shape, or null when it is not progress at all.
export function withDefaults(saved: unknown): Progress | null {
  const parsed = saved as Partial<Progress> | null;
  if (!parsed || !parsed.stats || !parsed.exams) return null;
  return { stats: parsed.stats, exams: parsed.exams, favourites: parsed.favourites ?? [] };
}

export function toggleFavourite(favourites: string[], id: string): string[] {
  if (favourites.includes(id)) return favourites.filter((other) => other !== id);
  return [...favourites, id];
}

export function loadProgress(): Progress {
  try {
    const text = window.localStorage.getItem(STORAGE_KEY);
    if (text) {
      const parsed = withDefaults(JSON.parse(text));
      if (parsed) return parsed;
    }
  } catch {
    // Storage can be blocked or corrupt; start fresh rather than crash.
  }
  return emptyProgress();
}

export function saveProgress(progress: Progress): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Progress simply is not persisted when storage is unavailable.
  }
}

export function summarize(stats: Stats): Summary {
  const labs: Record<number, LabSummary> = {};
  for (const lab of LABS) {
    labs[lab] = { right: 0, wrong: 0, total: 0, seen: 0, mastered: 0 };
  }
  let masteredTotal = 0;
  let total = 0;
  const weak: { id: string; score: number; last: number }[] = [];
  const confusedPairs: [string, string][] = [];

  for (const s of STRUCTURES) {
    if (!practicable(s)) continue;
    const stat = stats[s.id];
    const done = mastery(stat) >= 1;
    total += 1;
    if (done) masteredTotal += 1;
    for (const lab of s.labs) {
      const summary = labs[lab];
      summary.total += 1;
      if (stat) {
        summary.right += stat.right;
        summary.wrong += stat.wrong;
        summary.seen += 1;
      }
      if (done) summary.mastered += 1;
    }
    if (stat && isMissed(stat)) {
      weak.push({ id: s.id, score: stat.wrong - stat.right, last: stat.last });
      for (const other of confusables(s.id)) {
        const otherStat = stats[other];
        if (otherStat && otherStat.wrong > 0 && mastery(otherStat) < 1 && s.id < other) {
          confusedPairs.push([s.id, other]);
        }
      }
    }
  }
  weak.sort((a, b) => b.score - a.score || b.last - a.last);
  return { labs, review: weak.map((w) => w.id), confusedPairs, masteredTotal, total };
}
