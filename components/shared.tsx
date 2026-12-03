"use client";

import { useState } from "react";
import { AnatomyScene, LAYERS, LAYER_LABEL, Pick, Side } from "../lib/scene";
import { BY_ID, STATUS_LABEL, Structure, Target, hasAsset, statusOf } from "../lib/syllabus";
import { ExamResult, Progress } from "../lib/progress";
import { confusables } from "../lib/adaptive";

export type Shared = {
  scene: AnatomyScene;
  side: Side;
  progress: Progress;
  labs: number[];
  record: (id: string, correct: boolean) => void;
  addExam: (exam: ExamResult) => void;
  toggleStar: (id: string) => void;
  onPick: (handler: ((pick: Pick | null) => void) | null) => void;
};

export type ClickAction = "select" | "remove";

export function inLabs(s: Structure, labs: number[]): boolean {
  return s.labs.some((lab) => labs.includes(lab));
}

export function labText(s: Structure): string {
  return "Lab " + s.labs.join(", ");
}

// A click counts as finding a pinned landmark when it lands this close to the pin.
const PIN_RADIUS_M = 0.02;
const FLOATING_PIN_RADIUS_M = 0.035;

export function pickHitsTarget(pick: Pick, target: Target): boolean {
  if (target.nodes.includes(pick.nodeId)) return true;
  if (!pick.point) return false;
  for (const pin of target.pins) {
    const dx = pick.point.x - pin.pos[0];
    const dy = pick.point.y - pin.pos[1];
    const dz = pick.point.z - pin.pos[2];
    const limit = pin.floating ? FLOATING_PIN_RADIUS_M : PIN_RADIUS_M;
    if (Math.sqrt(dx * dx + dy * dy + dz * dz) <= limit) return true;
  }
  return false;
}

export function StatusTag({ s }: { s: Structure }) {
  const status = statusOf(s);
  if (!hasAsset(s)) return <span className="tag gap">No model</span>;
  if (s.quiz === false) return <span className="tag notseen">Explore only</span>;
  if (status === "lab") return null;
  return <span className={"tag " + status}>{STATUS_LABEL[status]}</span>;
}

export function StarButton({ id, progress, toggleStar }: { id: string; progress: Progress; toggleStar: (id: string) => void }) {
  const starred = progress.favourites.includes(id);
  return (
    <button className="btn" type="button" aria-pressed={starred} onClick={() => toggleStar(id)}>
      {starred ? "\u2605 Favourited" : "\u2606 Favourite"}
    </button>
  );
}

export function StructureCard({ s, onJump }: { s: Structure; onJump?: (id: string) => void }) {
  const others = confusables(s.id);
  return (
    <div>
      <div className="row">
        <span className="tag">{labText(s)}</span>
        <span className="tag">{s.sec}</span>
        <StatusTag s={s} />
      </div>
      {s.tip && <p>{s.tip}</p>}
      {(s.img ?? []).map((figure) => (
        <figure key={figure.src} className="figure">
          {/* The lab-list figures are kept out of the repository, so hide the frame where one is absent. */}
          <img
            src={figure.src}
            alt={figure.caption}
            onError={(event) => {
              (event.currentTarget.parentElement as HTMLElement).style.display = "none";
            }}
          />
          <figcaption className="small muted">{figure.caption}.</figcaption>
        </figure>
      ))}
      {s.missing && <p className="small muted">Why there is no model: {s.missing}.</p>}
      {s.approx && <p className="small muted">Placement note: {s.approx}.</p>}
      {others.length > 0 && (
        <p className="small">
          Often confused with{" "}
          {others.map((id, index) => (
            <span key={id}>
              {index > 0 && ", "}
              {onJump ? (
                <a
                  href="#"
                  onClick={(event) => {
                    event.preventDefault();
                    onJump(id);
                  }}
                >
                  {BY_ID[id].name}
                </a>
              ) : (
                BY_ID[id].name
              )}
            </span>
          ))}
          .
        </p>
      )}
    </div>
  );
}

// The model nodes a quiz question depends on: the structure itself and whatever its pins sit on.
export function targetNodes(target: Target): string[] {
  const ids = [...target.nodes];
  for (const pin of target.pins) {
    if (pin.node) ids.push(pin.node);
    for (const id of pin.keep ?? []) ids.push(id);
  }
  return ids;
}

export function Tools({ scene, action, setAction, keep, open }: { scene: AnatomyScene; action: ClickAction; setAction: (action: ClickAction) => void; keep?: string[]; open?: boolean }) {
  const [, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);
  return (
    <details open={open}>
      <summary>Layers and dissection</summary>
      <div className="row" style={{ margin: "8px 0" }}>
        <span className="small muted">A click on the model will</span>
        <button className="btn" aria-pressed={action === "select"} onClick={() => setAction("select")}>
          Select
        </button>
        <button className="btn" aria-pressed={action === "remove"} onClick={() => setAction("remove")}>
          Remove
        </button>
      </div>
      <div className="row">
        <button
          className="btn"
          onClick={() => {
            scene.peel(keep);
            refresh();
          }}
        >
          Peel outer layer
        </button>
        <button
          className="btn"
          disabled={scene.hiddenCount() === 0}
          onClick={() => {
            scene.undoHide();
            refresh();
          }}
        >
          Undo
        </button>
        <button
          className="btn"
          onClick={() => {
            scene.resetDissection();
            refresh();
          }}
        >
          Restore all
        </button>
      </div>
      <p className="small muted">{scene.hiddenCount()} structures removed.</p>
      {LAYERS.map((layer) => {
        const state = scene.getLayer(layer);
        return (
          <label className="layer" key={layer}>
            <span>
              <input
                type="checkbox"
                checked={state.visible}
                onChange={(event) => {
                  scene.setLayer(layer, event.target.checked, state.opacity);
                  refresh();
                }}
              />{" "}
              {LAYER_LABEL[layer]}
            </span>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={state.opacity}
              aria-label={LAYER_LABEL[layer] + " opacity"}
              onChange={(event) => {
                scene.setLayer(layer, state.visible, Number(event.target.value));
                refresh();
              }}
            />
          </label>
        );
      })}
    </details>
  );
}
