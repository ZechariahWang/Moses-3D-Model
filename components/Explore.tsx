"use client";

import { useEffect, useMemo, useState } from "react";
import { BY_ID, LABS, MANIFEST, STRUCTURES, Structure, hasAsset, structureForNode, targetOf } from "../lib/syllabus";
import { mastery } from "../lib/adaptive";
import { ClickAction, Shared, StarButton, StatusTag, StructureCard, Tools } from "./shared";

export default function Explore({ scene, side, progress, labs, toggleStar, onPick }: Shared) {
  const [selected, setSelected] = useState<string | null>(null);
  const [extraName, setExtraName] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [action, setAction] = useState<ClickAction>("select");
  const [starredOnly, setStarredOnly] = useState(false);

  function select(id: string, fly: boolean) {
    const s = BY_ID[id];
    setSelected(id);
    setExtraName(null);
    if (!hasAsset(s)) {
      scene.clearMarks();
      return;
    }
    const target = targetOf(s);
    if (fly) {
      scene.showcase(target, "");
    } else {
      scene.clearMarks();
      scene.setTint(target.nodes, "highlight");
    }
  }

  useEffect(() => {
    onPick((pick) => {
      if (!pick) return;
      if (action === "remove") {
        scene.hideNodes([pick.nodeId]);
        return;
      }
      const s = structureForNode(pick.nodeId);
      if (s) {
        select(s.id, false);
        return;
      }
      setSelected(null);
      setExtraName(MANIFEST.nodes[pick.nodeId].z);
      scene.clearMarks();
      scene.setTint([pick.nodeId], "highlight");
    });
    return () => onPick(null);
  });

  useEffect(() => {
    return () => scene.clearMarks();
  }, [scene]);

  useEffect(() => {
    setSelected(null);
    setExtraName(null);
  }, [side]);

  const groups = useMemo(() => {
    const words = query.toLowerCase().trim();
    const out: { lab: number; sections: { name: string; items: Structure[] }[] }[] = [];
    for (const lab of LABS) {
      if (!labs.includes(lab)) continue;
      const sections: { name: string; items: Structure[] }[] = [];
      for (const s of STRUCTURES) {
        if (s.labs[0] !== lab && !(s.labs.includes(lab) && !labs.includes(s.labs[0]))) continue;
        if (starredOnly && !progress.favourites.includes(s.id)) continue;
        if (words !== "") {
          const haystack = (s.name + " " + (s.aka ?? []).join(" ")).toLowerCase();
          if (!haystack.includes(words)) continue;
        }
        let section = sections.find((entry) => entry.name === s.sec);
        if (!section) {
          section = { name: s.sec, items: [] };
          sections.push(section);
        }
        section.items.push(s);
      }
      if (sections.length > 0) out.push({ lab, sections });
    }
    return out;
  }, [query, labs, starredOnly, progress.favourites]);

  const current = selected ? BY_ID[selected] : null;

  return (
    <div>
      {current && (
        <div className="card">
          <h2>{current.name}</h2>
          <StructureCard s={current} onJump={(id) => select(id, true)} />
          {!hasAsset(current) && (
            <div className="row" style={{ marginTop: 8 }}>
              <StarButton id={current.id} progress={progress} toggleStar={toggleStar} />
            </div>
          )}
          {hasAsset(current) && (
            <div className="row" style={{ marginTop: 8 }}>
              <StarButton id={current.id} progress={progress} toggleStar={toggleStar} />
              <button className="btn" onClick={() => scene.showcase(targetOf(current), "")}>
                Fly to it
              </button>
              {targetOf(current).nodes.length > 0 && (
                <button className="btn" onClick={() => scene.isolate(targetOf(current).nodes)}>
                  Isolate
                </button>
              )}
              <button
                className="btn"
                onClick={() => {
                  scene.clearMarks();
                  setSelected(null);
                }}
              >
                Clear
              </button>
            </div>
          )}
        </div>
      )}
      {extraName && (
        <div className="card">
          <h2>{extraName}</h2>
          <p className="muted">Shown for context. It is not on your Lab 8 to 10 lists.</p>
        </div>
      )}
      {!current && !extraName && (
        <p className="muted">Drag to rotate, scroll to zoom, right-drag to pan. Click a structure or pick one from the list.</p>
      )}

      <Tools scene={scene} action={action} setAction={setAction} open />

      <input className="field search" type="search" placeholder="Search structures" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search structures" />
      <label className="small" style={{ display: "block", margin: "6px 0" }}>
        <input type="checkbox" checked={starredOnly} onChange={(event) => setStarredOnly(event.target.checked)} /> Favourites only
      </label>

      {groups.map((group) => (
        <section key={group.lab}>
          <h3>Lab {group.lab}</h3>
          {group.sections.map((section) => (
            <div key={section.name}>
              <div className="section-name">{section.name}</div>
              <ul className="list">
                {section.items.map((s) => {
                  const level = mastery(progress.stats[s.id]);
                  const dot = level >= 1 ? "mastered" : progress.stats[s.id] ? "learning" : "";
                  return (
                    <li key={s.id}>
                      <button className={hasAsset(s) ? "" : "nomodel"} aria-current={selected === s.id} onClick={() => select(s.id, true)}>
                        <span className={"dot " + dot} />
                        <span className="grow">{s.name}</span>
                        {progress.favourites.includes(s.id) && <span aria-label="Favourite">{"\u2605"}</span>}
                        <StatusTag s={s} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      ))}
      {groups.length === 0 && <p className="muted">Nothing matches. Check the lab filter, the search text or the favourites filter.</p>}
    </div>
  );
}
