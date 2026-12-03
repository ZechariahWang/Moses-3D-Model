"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnatomyScene, Pick, Side } from "../lib/scene";
import { LABS } from "../lib/syllabus";
import { recordAnswer } from "../lib/adaptive";
import { ExamResult, Progress, emptyProgress, loadProgress, saveProgress, toggleFavourite } from "../lib/progress";
import { Shared } from "../components/shared";
import Explore from "../components/Explore";
import Quiz from "../components/Quiz";
import Bellringer from "../components/Bellringer";
import ProgressView from "../components/ProgressView";

type Mode = "explore" | "identify" | "locate" | "adaptive" | "bellringer" | "progress";

const MODES: { id: Mode; label: string }[] = [
  { id: "explore", label: "Explore" },
  { id: "identify", label: "Identify" },
  { id: "locate", label: "Locate" },
  { id: "adaptive", label: "Adaptive" },
  { id: "bellringer", label: "Bellringer" },
  { id: "progress", label: "Progress" },
];

const SIDES: { id: Side; label: string }[] = [
  { id: "right", label: "Right" },
  { id: "left", label: "Left" },
];

const CLICK_SLOP_PX = 5;

export default function Page() {
  const stageRef = useRef<HTMLDivElement>(null);
  const pickHandler = useRef<((pick: Pick | null) => void) | null>(null);
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const [scene, setScene] = useState<AnatomyScene | null>(null);
  const [loaded, setLoaded] = useState(0);
  const [failed, setFailed] = useState("");
  const [mode, setMode] = useState<Mode>("explore");
  const [labs, setLabs] = useState<number[]>(LABS);
  const [side, setSide] = useState<Side>("right");
  const [progress, setProgress] = useState<Progress>(emptyProgress());

  useEffect(() => {
    setProgress(loadProgress());
    const created = new AnatomyScene(stageRef.current as HTMLDivElement);
    let active = true;
    created
      .load(setLoaded)
      .then(() => {
        if (active) setScene(created);
      })
      .catch((error: Error) => {
        if (active) setFailed(error.message);
      });
    return () => {
      active = false;
      created.dispose();
    };
  }, []);

  const record = useCallback((id: string, correct: boolean) => {
    setProgress((old) => {
      const next = { ...old, stats: recordAnswer(old.stats, id, correct, Date.now()) };
      saveProgress(next);
      return next;
    });
  }, []);

  const addExam = useCallback((exam: ExamResult) => {
    setProgress((old) => {
      const next = { ...old, exams: [...old.exams, exam] };
      saveProgress(next);
      return next;
    });
  }, []);

  const toggleStar = useCallback((id: string) => {
    setProgress((old) => {
      const next = { ...old, favourites: toggleFavourite(old.favourites, id) };
      saveProgress(next);
      return next;
    });
  }, []);

  const onPick = useCallback((handler: ((pick: Pick | null) => void) | null) => {
    pickHandler.current = handler;
  }, []);

  function toggleLab(lab: number) {
    setLabs((old) => (old.includes(lab) ? old.filter((value) => value !== lab) : [...old, lab].sort((a, b) => a - b)));
  }

  const shared: Shared | null = scene ? { scene, side, progress, labs, record, addExam, toggleStar, onPick } : null;

  return (
    <main className="app">
      <aside className="sheet">
        <header className="sheet-head">
          <div className="row spread">
            <h1>KNES 259 bellringer prep</h1>
            <div className="row" role="group" aria-label="Side of the body">
              {SIDES.map((item) => (
                <button
                  key={item.id}
                  className="chip small"
                  aria-pressed={side === item.id}
                  disabled={!scene}
                  onClick={() => {
                    // The scene flips before the render, so the open question is redrawn on the new side.
                    scene?.setSide(item.id);
                    setSide(item.id);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="row" role="group" aria-label="Labs included">
              {LABS.map((lab) => (
                <button key={lab} className="chip small" aria-pressed={labs.includes(lab)} onClick={() => toggleLab(lab)}>
                  Lab {lab}
                </button>
              ))}
            </div>
          </div>
          <nav className="tabs" role="tablist">
            {MODES.map((item) => (
              <button key={item.id} className="tab" role="tab" aria-selected={mode === item.id} onClick={() => setMode(item.id)}>
                {item.label}
              </button>
            ))}
          </nav>
        </header>
        <div className="sheet-body">
          {mode === "progress" && (
            <ProgressView
              progress={progress}
              onPractise={() => setMode("adaptive")}
              onReset={() => {
                const empty = { ...emptyProgress(), favourites: progress.favourites };
                saveProgress(empty);
                setProgress(empty);
              }}
            />
          )}
          {mode !== "progress" && !shared && !failed && <p className="muted">The model is still loading.</p>}
          {failed && <p>The 3D model could not be loaded: {failed}. Reload the page to try again.</p>}
          {shared && mode === "explore" && <Explore {...shared} />}
          {shared && (mode === "identify" || mode === "locate" || mode === "adaptive") && <Quiz key={mode} mode={mode} {...shared} />}
          {shared && mode === "bellringer" && <Bellringer {...shared} />}
        </div>
      </aside>
      <div
        className="stage"
        ref={stageRef}
        onPointerDown={(event) => {
          downAt.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={(event) => {
          const start = downAt.current;
          downAt.current = null;
          if (!start || !scene || event.button !== 0) return;
          const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
          if (moved > CLICK_SLOP_PX) return;
          pickHandler.current?.(scene.pick(event.clientX, event.clientY));
        }}
      >
        {!scene && !failed && (
          <div className="loading">
            <div>Loading the model</div>
            <progress value={loaded} max={1} />
          </div>
        )}
        <div className="stage-note">
          {side === "left" ? "Left" : "Right"} lower limb with pelvis and trunk wall. Models: Z-Anatomy, CC BY-SA 4.0, based on BodyParts3D (DBCLS, CC BY-SA 2.1 Japan).
        </div>
      </div>
    </main>
  );
}
