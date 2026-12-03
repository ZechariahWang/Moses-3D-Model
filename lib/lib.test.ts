import { describe, expect, it } from "vitest";
import { BY_ID, MANIFEST, STRUCTURES, hasAsset, tissueOf } from "./syllabus";
import { grade } from "./grade";
import { buildDeck, emptyStat, mastery, pickNext, recordAnswer, Stats } from "./adaptive";
import { summarize, toggleFavourite, withDefaults } from "./progress";

describe("audit: syllabus against exported assets", () => {
  it("gives every mesh and pin structure a real exported asset", () => {
    const broken: string[] = [];
    for (const s of STRUCTURES) {
      if (s.kind !== "mesh" && s.kind !== "pin") continue;
      const asset = MANIFEST.structures[s.id];
      if (!asset) {
        broken.push(s.id);
        continue;
      }
      for (const node of asset.nodes ?? []) {
        if (!MANIFEST.nodes[node]) broken.push(s.id + ":" + node);
      }
      if (s.kind === "pin" && !asset.pin) broken.push(s.id + ":no pin");
    }
    expect(broken).toEqual([]);
  });

  it("requires a stated reason for every structure without an asset", () => {
    const silent = STRUCTURES.filter((s) => s.kind === "none" && !s.missing).map((s) => s.id);
    expect(silent).toEqual([]);
  });

  it("only references structures that exist, and groups can be shown", () => {
    const bad: string[] = [];
    for (const s of STRUCTURES) {
      for (const ref of [...(s.members ?? []), ...(s.confuse ?? [])]) {
        if (!BY_ID[ref]) bad.push(s.id + "->" + ref);
      }
      if (s.kind === "group" && !hasAsset(s)) bad.push(s.id + ": empty group");
    }
    expect(bad).toEqual([]);
  });

  it("has no unresolved names left over from the export", () => {
    expect(MANIFEST.unresolved).toEqual([]);
  });
});

describe("grading typed answers", () => {
  const g = (answer: string, id: string) => grade(answer, BY_ID[id]).result;

  it("accepts the name, aliases, and sloppy case or punctuation", () => {
    expect(g("Sartorius", "sartorius")).toBe("correct");
    expect(g("  the ASIS ", "asis")).toBe("correct");
    expect(g("anterior-superior iliac spine", "asis")).toBe("correct");
    expect(g("patellar tendon", "patellar-ligament")).toBe("correct");
    expect(g("sartorius muscle", "sartorius")).toBe("correct");
    expect(g("common peroneal nerve", "common-fibular-nerve")).toBe("correct");
  });

  it("flags a near miss as a spelling slip, not a wrong answer", () => {
    expect(g("sartorious", "sartorius")).toBe("spelling");
    expect(g("semimembranosis", "semimembranosus")).toBe("spelling");
  });

  it("rejects a commonly confused neighbour", () => {
    expect(g("quadriceps femoris", "quadratus-femoris")).toBe("wrong");
    expect(g("inferior gemellus", "superior-gemellus")).toBe("wrong");
    expect(g("ischium", "ilium")).toBe("wrong");
    expect(g("femoral artery", "femoral-nerve")).toBe("wrong");
    expect(g("", "sartorius")).toBe("wrong");
  });

  it("accepts either name when two list entries are the same physical thing", () => {
    expect(g("twelfth rib", "rib-12")).toBe("correct");
    expect(g("iliopsoas", "iliopsoas")).toBe("correct");
  });
});

describe("adaptive practice", () => {
  const ids = ["sartorius", "gracilis", "pectineus", "soleus"];

  function seeded() {
    let state = 7;
    return () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };
  }

  it("asks a missed structure far more often than a mastered one", () => {
    let stats: Stats = {};
    for (let i = 0; i < 4; i++) stats = recordAnswer(stats, "soleus", true, i);
    stats = recordAnswer(stats, "gracilis", false, 5);
    stats = recordAnswer(stats, "pectineus", true, 6);
    stats = recordAnswer(stats, "sartorius", true, 7);
    const rand = seeded();
    const counts: Record<string, number> = {};
    for (let i = 0; i < 400; i++) {
      const id = pickNext(ids, stats, rand);
      counts[id] = (counts[id] ?? 0) + 1;
    }
    expect(counts.gracilis).toBeGreaterThan(counts.soleus * 3);
  });

  it("boosts the confusable neighbours of a recent miss", () => {
    let stats: Stats = {};
    for (const id of ["semitendinosus", "semimembranosus", "soleus", "plantaris"]) {
      stats = recordAnswer(stats, id, true, 1);
      stats = recordAnswer(stats, id, true, 2);
    }
    stats = recordAnswer(stats, "semitendinosus", false, 3);
    const rand = seeded();
    const counts: Record<string, number> = {};
    for (let i = 0; i < 600; i++) {
      const id = pickNext(["semimembranosus", "soleus", "plantaris"], stats, rand);
      counts[id] = (counts[id] ?? 0) + 1;
    }
    expect(counts.semimembranosus).toBeGreaterThan(counts.soleus);
  });

  it("does not repeat the structure just asked when there is a choice", () => {
    const rand = seeded();
    for (let i = 0; i < 50; i++) {
      expect(pickNext(ids, {}, rand, "soleus")).not.toBe("soleus");
    }
  });

  it("deals every structure once per round, in a shuffled order", () => {
    const deck = buildDeck(ids, {}, false, seeded());
    expect([...deck].sort()).toEqual([...ids].sort());
    const orders = new Set<string>();
    const rand = seeded();
    for (let i = 0; i < 20; i++) orders.add(buildDeck(ids, {}, false, rand).join());
    expect(orders.size).toBeGreaterThan(1);
  });

  it("does not open a new round with the structure just asked", () => {
    const rand = seeded();
    for (let i = 0; i < 50; i++) {
      expect(buildDeck(ids, {}, false, rand, "soleus")[0]).not.toBe("soleus");
    }
  });

  it("narrows the deck to missed structures until they are mastered again", () => {
    let stats: Stats = recordAnswer({}, "gracilis", false, 1);
    stats = recordAnswer(stats, "sartorius", true, 2);
    stats = recordAnswer(stats, "soleus", false, 3);
    stats = recordAnswer(stats, "soleus", true, 4);
    expect(buildDeck(ids, stats, true, seeded()).sort()).toEqual(["gracilis", "soleus"]);
    stats = recordAnswer(stats, "soleus", true, 5);
    stats = recordAnswer(stats, "soleus", true, 6);
    expect(buildDeck(ids, stats, true, seeded())).toEqual(["gracilis"]);
  });

  it("only counts a structure as mastered after repeated correct answers", () => {
    expect(mastery(emptyStat())).toBe(0);
    let stats: Stats = recordAnswer({}, "soleus", true, 1);
    expect(mastery(stats.soleus)).toBeLessThan(1);
    stats = recordAnswer(stats, "soleus", true, 2);
    stats = recordAnswer(stats, "soleus", true, 3);
    expect(mastery(stats.soleus)).toBe(1);
    stats = recordAnswer(stats, "soleus", false, 4);
    expect(mastery(stats.soleus)).toBeLessThan(1);
  });
});

describe("progress summary", () => {
  it("reports accuracy per lab and recommends the weakest structures first", () => {
    let stats: Stats = {};
    stats = recordAnswer(stats, "soleus", false, 1);
    stats = recordAnswer(stats, "soleus", false, 2);
    stats = recordAnswer(stats, "plantaris", true, 3);
    stats = recordAnswer(stats, "sartorius", true, 4);
    const summary = summarize(stats);
    expect(summary.labs[10].right).toBe(1);
    expect(summary.labs[10].wrong).toBe(2);
    expect(summary.labs[9].right).toBe(1);
    expect(summary.review[0]).toBe("soleus");
    expect(summary.labs[8].total).toBeGreaterThan(50);
  });
});

describe("tissue of a structure", () => {
  it("takes the tissue of the model part, or of the part a landmark is pinned to", () => {
    expect(tissueOf(BY_ID["sartorius"])).toBe("muscle");
    expect(tissueOf(BY_ID["femoral-nerve"])).toBe("nerve");
    expect(tissueOf(BY_ID["greater-trochanter"])).toBe("bone");
    expect(tissueOf(BY_ID["sacrospinous-ligament"])).toBe("ligament");
  });

  it("counts arteries and veins as vessels", () => {
    expect(tissueOf(BY_ID["femoral-artery"])).toBe("vessel");
    expect(tissueOf(BY_ID["femoral-vein"])).toBe("vessel");
  });

  it("gives no single tissue to a mixed region or a space", () => {
    expect(tissueOf(BY_ID["femoral-triangle"])).toBeNull();
    expect(tissueOf(BY_ID["abdominal-cavity"])).toBeNull();
  });
});

describe("favourites", () => {
  it("stars a structure once and removes it on the second toggle", () => {
    const starred = toggleFavourite([], "sartorius");
    expect(starred).toEqual(["sartorius"]);
    expect(toggleFavourite(starred, "femur")).toEqual(["sartorius", "femur"]);
    expect(toggleFavourite(starred, "sartorius")).toEqual([]);
  });

  it("keeps progress that was saved before favourites existed", () => {
    const old = withDefaults({ stats: { sartorius: emptyStat() }, exams: [] });
    expect(old?.favourites).toEqual([]);
    expect(Object.keys(old?.stats ?? {})).toEqual(["sartorius"]);
    expect(withDefaults({ nonsense: true })).toBeNull();
  });
});
