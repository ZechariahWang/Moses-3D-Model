"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BY_ID, STRUCTURES, examinable, targetOf } from "../lib/syllabus";
import { GradeResult, grade } from "../lib/grade";
import { shuffle } from "../lib/adaptive";
import { Shared, inLabs, labText } from "./shared";

type Phase = "setup" | "running" | "results";
type Marked = { id: string; answer: string; result: GradeResult };

const STATION_COUNTS = [10, 25, 40];
const STATION_SECONDS = [45, 60, 90];

export default function Bellringer({ scene, side, labs, record, addExam, onPick }: Shared) {
  const pool = useMemo(() => STRUCTURES.filter((s) => examinable(s) && inLabs(s, labs)).map((s) => s.id), [labs]);
  const [phase, setPhase] = useState<Phase>("setup");
  const [count, setCount] = useState(25);
  const [seconds, setSeconds] = useState(60);
  const [stations, setStations] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [left, setLeft] = useState(60);
  const [marked, setMarked] = useState<Marked[]>([]);
  const answersRef = useRef<string[]>([]);
  const answerRef = useRef("");
  const deadlineRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  answerRef.current = answer;

  useEffect(() => {
    onPick(null);
    return () => scene.clearMarks();
  }, [onPick, scene]);

  function start() {
    const picked = shuffle(pool, Math.random).slice(0, Math.min(count, pool.length));
    answersRef.current = [];
    setStations(picked);
    setIndex(0);
    setAnswer("");
    setPhase("running");
  }

  function finishExam(order: string[], answers: string[]) {
    const results: Marked[] = [];
    for (let i = 0; i < order.length; i++) {
      const given = answers[i] ?? "";
      results.push({ id: order[i], answer: given, result: grade(given, BY_ID[order[i]]).result });
    }
    for (const item of results) {
      record(item.id, item.result !== "wrong");
    }
    const missed = results.filter((item) => item.result === "wrong").map((item) => item.id);
    addExam({ date: Date.now(), score: results.length - missed.length, total: results.length, labs, missed });
    setMarked(results);
    setPhase("results");
    scene.clearMarks();
    scene.resetDissection();
    scene.home(true);
  }

  function advance() {
    answersRef.current[index] = answerRef.current;
    if (index + 1 >= stations.length) {
      finishExam(stations, answersRef.current);
      return;
    }
    setIndex(index + 1);
    setAnswer("");
  }

  // Each station: frame the pinned structure from a random angle and start its clock.
  useEffect(() => {
    if (phase !== "running" || stations.length === 0) return;
    scene.present(targetOf(BY_ID[stations[index]]), { highlight: false, random: true, label: String(index + 1) });
    deadlineRef.current = Date.now() + seconds * 1000;
    setLeft(seconds);
    inputRef.current?.focus();
    const timer = window.setInterval(() => {
      const remaining = (deadlineRef.current - Date.now()) / 1000;
      setLeft(Math.max(0, remaining));
      if (remaining <= 0) {
        window.clearInterval(timer);
        advance();
      }
    }, 250);
    return () => window.clearInterval(timer);
    // advance reads the latest answer through refs, so only the station drives this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, index, stations, side]);

  if (phase === "setup") {
    return (
      <div>
        <h2>Bellringer</h2>
        <p>
          Timed stations, one pinned structure each, viewed from a random angle. Type the name before the bell. No hints, no feedback until the end, and no going back.
        </p>
        <p className="small muted">
          {pool.length} examinable structures with a model in the selected labs. Items marked not examinable or not seen in lab are left out.
        </p>
        <h3>Stations</h3>
        <div className="row">
          {STATION_COUNTS.map((value) => (
            <button key={value} className="chip" aria-pressed={count === value} onClick={() => setCount(value)}>
              {value}
            </button>
          ))}
        </div>
        <h3>Seconds per station</h3>
        <div className="row">
          {STATION_SECONDS.map((value) => (
            <button key={value} className="chip" aria-pressed={seconds === value} onClick={() => setSeconds(value)}>
              {value}
            </button>
          ))}
        </div>
        <p style={{ marginTop: 18 }}>
          <button className="btn pin" disabled={pool.length === 0} onClick={start}>
            Start the exam
          </button>
        </p>
      </div>
    );
  }

  if (phase === "running") {
    const s = BY_ID[stations[index]];
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          advance();
        }}
      >
        <div className="row spread">
          <div className="row">
            <span className="station">{index + 1}</span>
            <span className="muted">of {stations.length}</span>
          </div>
          <span aria-live="off">{Math.ceil(left)} s</span>
        </div>
        <div className={"timer" + (left < 10 ? " low" : "")}>
          <div style={{ width: (left / seconds) * 100 + "%" }} />
        </div>
        <p>{s.kind === "group" ? "Name the region formed by the marked structures." : targetOf(s).nodes.length > 1 ? "Name the marked group of structures." : "Name the pinned structure."}</p>
        <input key={index} autoFocus ref={inputRef} className="field" value={answer} onChange={(event) => setAnswer(event.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label={"Answer for station " + (index + 1)} />
        <p>
          <button className="btn primary" type="submit">
            {index + 1 === stations.length ? "Hand in" : "Next station"}
          </button>
        </p>
        <p className="small muted">You can rotate and zoom, as you could walk around a station.</p>
      </form>
    );
  }

  const right = marked.filter((item) => item.result !== "wrong").length;
  return (
    <div>
      <h2>
        {right} of {marked.length} correct
      </h2>
      <p className="muted">{Math.round((right / Math.max(1, marked.length)) * 100)}%. Saved to your progress. Click a row to see that station again.</p>
      <table>
        <tbody>
          {marked.map((item, i) => {
            const s = BY_ID[item.id];
            return (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>
                  <a
                    href="#"
                    onClick={(event) => {
                      event.preventDefault();
                      scene.showcase(targetOf(s), String(i + 1));
                    }}
                  >
                    {s.name}
                  </a>
                  <div className="small muted">{labText(s)}</div>
                </td>
                <td>
                  <span className={"verdict " + (item.result === "wrong" ? "wrong" : "right")} style={{ fontSize: "0.9rem" }}>
                    {item.result === "wrong" ? "Wrong" : item.result === "spelling" ? "Spelling" : "Right"}
                  </span>
                  <div className="small">{item.answer === "" ? "No answer" : item.answer}</div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>
        <button className="btn pin" onClick={() => setPhase("setup")}>
          Set up another exam
        </button>
      </p>
    </div>
  );
}
