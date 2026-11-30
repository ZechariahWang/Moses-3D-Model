import { STRUCTURES, Structure, assetKey } from "./syllabus";

export type GradeResult = "correct" | "spelling" | "wrong";
export type Grade = { result: GradeResult; expected: string };

const DROP_WORDS = new Set(["the", "muscle", "muscles", "bone", "left", "right", "a"]);
const SYNONYMS: Record<string, string> = { peroneal: "fibular", peroneus: "fibularis", fascia: "fasciae" };

export function normalize(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ");
  let out = "";
  for (const word of words) {
    if (word === "" || DROP_WORDS.has(word)) continue;
    out += SYNONYMS[word] ?? word;
  }
  return out;
}

function namesOf(s: Structure): string[] {
  const names = [normalize(s.name)];
  const inside = s.name.match(/\((.*?)\)/);
  if (inside) names.push(normalize(inside[1]));
  for (const alias of s.aka ?? []) {
    names.push(normalize(alias));
  }
  return names.filter((name) => name !== "");
}

const OWNERS: Record<string, Set<string>> = {};
for (const s of STRUCTURES) {
  for (const name of namesOf(s)) {
    if (!OWNERS[name]) OWNERS[name] = new Set();
    OWNERS[name].add(s.id);
  }
}

function accepted(target: Structure): Set<string> {
  const names = new Set(namesOf(target));
  const key = assetKey(target);
  if (key !== "") {
    for (const other of STRUCTURES) {
      if (other.id !== target.id && assetKey(other) === key) {
        for (const name of namesOf(other)) names.add(name);
      }
    }
  }
  return names;
}

export function editDistance(a: string, b: string): number {
  let previous: number[] = [];
  for (let j = 0; j <= b.length; j++) previous.push(j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      current.push(Math.min(previous[j] + 1, current[j - 1] + 1, substitution));
    }
    previous = current;
  }
  return previous[b.length];
}

export function grade(answer: string, target: Structure): Grade {
  const given = normalize(answer);
  const names = accepted(target);
  if (given === "") return { result: "wrong", expected: target.name };
  if (names.has(given)) return { result: "correct", expected: target.name };
  // An exact name of a different structure is a wrong answer, never a typo.
  if (OWNERS[given]) return { result: "wrong", expected: target.name };
  for (const name of names) {
    const allowed = name.length >= 12 ? 2 : name.length >= 6 ? 1 : 0;
    if (allowed > 0 && editDistance(given, name) <= allowed) {
      return { result: "spelling", expected: target.name };
    }
  }
  return { result: "wrong", expected: target.name };
}
