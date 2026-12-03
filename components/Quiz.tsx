"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BY_ID, STRUCTURES, Tissue, practicable, targetOf, tissueOf } from "../lib/syllabus";
import { grade } from "../lib/grade";
import { Stats, buildDeck, pickNext, recordAnswer } from "../lib/adaptive";
import { ClickAction, Shared, StarButton, StatusTag, StructureCard, Tools, inLabs, pickHitsTarget, targetNodes } from "./shared";

export type QuizMode = "identify" | "locate" | "adaptive";
type Question = { id: string; type: "identify" | "locate"; serial: number; place: number; of: number };
type Outcome = { correct: boolean; note: string };

const IDENTIFY_SHARE = 0.65;
const TISSUES: { tissue: Tissue | null; label: string }[] = [
  { tissue: null, label: "All" },
  { tissue: "bone", label: "Bones" },
  { tissue: "muscle", label: "Muscles" },
  { tissue: "nerve", label: "Nerves" },
  { tissue: "vessel", label: "Vessels" },
  { tissue: "ligament", label: "Ligaments" },
];

export default function Quiz({ mode, scene, side, progress, labs, record, toggleStar, onPick }: Shared & { mode: QuizMode }) {
  const [chosenTissue, setChosenTissue] = useState<Tissue | null>(null);
  const tissue = mode === "identify" ? chosenTissue : null;
  const [starredOnly, setStarredOnly] = useState(false);
  // Read through a ref so starring a structure mid-question does not restart the round.
  const favouritesRef = useRef(progress.favourites);
  favouritesRef.current = progress.favourites;
  const pool = useMemo(() => {
    const ids: string[] = [];
    for (const s of STRUCTURES) {
      if (!practicable(s) || !inLabs(s, labs)) continue;
      if (tissue && tissueOf(s) !== tissue) continue;
      if (starredOnly && !favouritesRef.current.includes(s.id)) continue;
      ids.push(s.id);
    }
    return ids;
  }, [labs, tissue, starredOnly]);
  const [question, setQuestion] = useState<Question | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [answer, setAnswer] = useState("");
  const [hint, setHint] = useState(false);
  const [action, setAction] = useState<ClickAction>("select");
  const [session, setSession] = useState({ right: 0, total: 0 });
  const [missedOnly, setMissedOnly] = useState(false);
  const deckRef = useRef<{ cards: string[]; size: number }>({ cards: [], size: 0 });
  const inputRef = useRef<HTMLInputElement>(null);
  const statsRef = useRef(progress.stats);
  statsRef.current = progress.stats;

  function nextQuestion(previous: Question | null, stats: Stats) {
    let id: string | undefined;
    const deck = deckRef.current;
    if (mode === "adaptive") {
      if (pool.length > 0) id = pickNext(pool, stats, Math.random, previous?.id);
    } else {
      if (deck.cards.length === 0) {
        deck.cards = buildDeck(pool, stats, missedOnly, Math.random, previous?.id);
        deck.size = deck.cards.length;
      }
      id = deck.cards.shift();
    }
    if (id === undefined) {
      scene.clearMarks();
      setQuestion(null);
      return;
    }
    let type: "identify" | "locate" = mode === "locate" ? "locate" : "identify";
    if (mode === "adaptive" && Math.random() > IDENTIFY_SHARE) type = "locate";
    setQuestion({ id, type, serial: (previous?.serial ?? 0) + 1, place: deck.size - deck.cards.length, of: deck.size });
    setOutcome(null);
    setAnswer("");
    setHint(false);
    setAction("select");
  }

  useEffect(() => {
    deckRef.current = { cards: [], size: 0 };
    nextQuestion(null, statsRef.current);
    return () => scene.clearMarks();
    // A new pool, mode or filter starts a fresh round of questions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, mode, missedOnly]);

  useEffect(() => {
    if (!question) return;
    const s = BY_ID[question.id];
    if (question.type === "identify") {
      scene.present(targetOf(s), { highlight: true, random: false, label: "?" });
      inputRef.current?.focus();
    } else {
      scene.clearMarks();
      scene.resetDissection();
      scene.home(true);
    }
  }, [question, scene, side]);

  function finish(correct: boolean, note: string) {
    if (!question) return;
    const target = targetOf(BY_ID[question.id]);
    if (question.type === "locate") scene.showcase(target, "");
    scene.markCorrect(target);
    setOutcome({ correct, note });
  }

  function commitAndNext() {
    if (!question || !outcome) return;
    record(question.id, outcome.correct);
    setSession((old) => ({ right: old.right + (outcome.correct ? 1 : 0), total: old.total + 1 }));
    // The recorded answer reaches the progress prop a render later, and the next round needs it at once.
    const stats = recordAnswer(statsRef.current, question.id, outcome.correct, Date.now());
    nextQuestion(question, stats);
  }

  useEffect(() => {
    onPick((pick) => {
      if (!pick || !question || outcome) return;
      const target = targetOf(BY_ID[question.id]);
      if (question.type === "identify") {
        if (action === "remove" && !targetNodes(target).includes(pick.nodeId)) scene.hideNodes([pick.nodeId]);
        return;
      }
      if (action === "remove") {
        scene.hideNodes([pick.nodeId]);
        return;
      }
      const hit = pickHitsTarget(pick, target);
      finish(hit, hit ? "" : "That was not it. The correct location is now marked.");
    });
    return () => onPick(null);
  });

  if (pool.length === 0 && !tissue && !starredOnly) return <p className="muted">Choose at least one lab above to get questions.</p>;
  const filters = mode !== "adaptive" && (
    <>
      {mode === "identify" && (
        <div className="row" style={{ margin: "6px 0" }}>
          <span className="small muted">Test me on</span>
          {TISSUES.map((entry) => (
            <button className="btn" key={entry.label} aria-pressed={chosenTissue === entry.tissue} onClick={() => setChosenTissue(entry.tissue)}>
              {entry.label}
            </button>
          ))}
        </div>
      )}
      <label className="small" style={{ display: "block", margin: "6px 0" }}>
        <input type="checkbox" checked={missedOnly} onChange={(event) => setMissedOnly(event.target.checked)} /> Missed only
      </label>
      <label className="small" style={{ display: "block", margin: "6px 0" }}>
        <input type="checkbox" checked={starredOnly} onChange={(event) => setStarredOnly(event.target.checked)} /> Favourites only
      </label>
    </>
  );
  if (!question) {
    if (!missedOnly && !tissue && !starredOnly) return null;
    return (
      <div>
        {filters}
        <p className="muted">Nothing matches these filters in the chosen labs.</p>
      </div>
    );
  }
  const s = BY_ID[question.id];

  return (
    <div>
      <div className="row spread">
        <span className="small muted">
          {mode === "adaptive" ? "Weighted toward your misses and look-alikes" : question.place + " of " + question.of + " this round"}
        </span>
        <span className="small muted">
          {session.right} of {session.total} right this session
        </span>
      </div>
      {filters}

      {question.type === "identify" && !outcome && (
        <>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const result = grade(answer, s);
            const note = result.result === "spelling" ? "Counted, but check the spelling: " + s.name + "." : "";
            finish(result.result !== "wrong", note);
          }}
        >
          <h2 style={{ margin: "10px 0" }}>{s.kind === "group" ? "Name the region formed by the marked structures" : "Name the marked structure"}</h2>
          <StatusTag s={s} />
          <input ref={inputRef} className="field" value={answer} onChange={(event) => setAnswer(event.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label="Your answer" style={{ margin: "10px 0" }} />
          <div className="row">
            <button className="btn primary" type="submit">
              Check answer
            </button>
            <button className="btn" type="button" onClick={() => setHint(true)}>
              Hint
            </button>
            <button className="btn" type="button" onClick={() => finish(false, "Skipped.")}>
              Skip
            </button>
          </div>
          {hint && (
            <p className="small">
              {s.sec}. Starts with &ldquo;{s.name.slice(0, 1)}&rdquo;, {s.name.split(" ").length} word{s.name.split(" ").length > 1 ? "s" : ""}.
            </p>
          )}
        </form>
        <Tools scene={scene} action={action} setAction={setAction} keep={targetNodes(targetOf(s))} />
        </>
      )}

      {question.type === "locate" && !outcome && (
        <div>
          <p className="muted" style={{ marginBottom: 0 }}>
            Click this on the model
          </p>
          <h2>{s.name}</h2>
          <StatusTag s={s} />
          <p className="small muted">Rotate and remove layers to reach deep structures, then switch back to Select and click.</p>
          <Tools scene={scene} action={action} setAction={setAction} />
          <button className="btn" onClick={() => finish(false, "Skipped.")}>
            Show me
          </button>
        </div>
      )}

      {outcome && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            commitAndNext();
          }}
        >
          <div className={"card " + (outcome.correct ? "right" : "wrong")}>
            <div className={"verdict " + (outcome.correct ? "right" : "wrong")}>{outcome.correct ? "Correct" : "Not quite"}</div>
            <h2>{s.name}</h2>
            {question.type === "identify" && answer.trim() !== "" && !outcome.correct && <p className="small">You wrote: {answer}</p>}
            {outcome.note && <p className="small">{outcome.note}</p>}
            <StructureCard s={s} />
          </div>
          <div className="row">
            <button className="btn primary" type="submit" autoFocus>
              Next structure
            </button>
            <StarButton id={question.id} progress={progress} toggleStar={toggleStar} />
            {!outcome.correct && (
              <button className="btn" type="button" onClick={() => setOutcome({ correct: true, note: "Marked correct by you." })}>
                I had it right
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
