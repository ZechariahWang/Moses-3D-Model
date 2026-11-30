"use client";

import { BY_ID, LABS, STATUS_LABEL, STRUCTURES, hasAsset, statusOf } from "../lib/syllabus";
import { mastery } from "../lib/adaptive";
import { Progress, summarize } from "../lib/progress";
import { labText } from "./shared";

type Props = { progress: Progress; onReset: () => void; onPractise: () => void };

function percent(part: number, whole: number): number {
  if (whole === 0) return 0;
  return Math.round((part / whole) * 100);
}

export default function ProgressView({ progress, onReset, onPractise }: Props) {
  const summary = summarize(progress.stats);
  const missing = STRUCTURES.filter((s) => !hasAsset(s));
  const approximate = STRUCTURES.filter((s) => s.approx !== undefined && hasAsset(s));
  const exams = [...progress.exams].reverse();

  return (
    <div>
      <h2>
        {summary.masteredTotal} of {summary.total} mastered
      </h2>
      <p className="muted">A structure counts as mastered after three correct answers in a row. One miss puts it back in rotation.</p>

      {LABS.map((lab) => {
        const info = summary.labs[lab];
        const attempts = info.right + info.wrong;
        return (
          <div className="card" key={lab}>
            <div className="row spread">
              <strong>Lab {lab}</strong>
              <span className="small muted">
                {info.seen} of {info.total} attempted
              </span>
            </div>
            <div className="small">Mastery {percent(info.mastered, info.total)}%</div>
            <div className="bar">
              <div style={{ width: percent(info.mastered, info.total) + "%" }} />
            </div>
            <div className="small" style={{ marginTop: 6 }}>
              Accuracy {attempts === 0 ? "not attempted yet" : percent(info.right, attempts) + "% over " + attempts + " answers"}
            </div>
            <div className="bar acc">
              <div style={{ width: percent(info.right, attempts) + "%" }} />
            </div>
          </div>
        );
      })}

      <h3>What to review next</h3>
      {summary.review.length === 0 && <p className="muted">No open misses. Run a Bellringer or Adaptive session to find weak spots.</p>}
      {summary.review.length > 0 && (
        <div>
          <ul>
            {summary.review.slice(0, 10).map((id) => (
              <li key={id}>
                {BY_ID[id].name}{" "}
                <span className="small muted">
                  ({progress.stats[id].wrong} missed, {progress.stats[id].right} right)
                </span>
              </li>
            ))}
          </ul>
          {summary.confusedPairs.length > 0 && (
            <p className="small">
              You have missed both of these look-alike pairs:{" "}
              {summary.confusedPairs
                .slice(0, 6)
                .map((pair) => BY_ID[pair[0]].name + " and " + BY_ID[pair[1]].name)
                .join("; ")}
              .
            </p>
          )}
          <button className="btn primary" onClick={onPractise}>
            Practise these in Adaptive
          </button>
        </div>
      )}

      <h3>Exam scores</h3>
      {exams.length === 0 && <p className="muted">No Bellringer exams taken yet.</p>}
      {exams.length > 0 && (
        <table>
          <tbody>
            {exams.map((exam) => (
              <tr key={exam.date}>
                <td>{new Date(exam.date).toLocaleString()}</td>
                <td>Labs {exam.labs.join(", ")}</td>
                <td>
                  {exam.score} of {exam.total} ({percent(exam.score, exam.total)}%)
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <details>
        <summary>Full checklist ({STRUCTURES.length} structures)</summary>
        <table>
          <tbody>
            {STRUCTURES.map((s) => {
              const stat = progress.stats[s.id];
              let state = "Not attempted";
              if (!hasAsset(s)) state = "No model";
              else if (mastery(stat) >= 1) state = "Mastered";
              else if (stat) state = stat.right + " right, " + stat.wrong + " missed";
              return (
                <tr key={s.id}>
                  <td>
                    {s.name}
                    <div className="small muted">
                      {labText(s)}, {STATUS_LABEL[statusOf(s)].toLowerCase()}
                    </div>
                  </td>
                  <td>{state}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </details>

      <details>
        <summary>Model audit: {missing.length} without a model, {approximate.length} approximate</summary>
        <p className="small">
          Every structure on the three lab lists was checked against the Z-Anatomy atlas. Nothing below was invented: structures with no real model are listed here and left out of the 3D questions.
        </p>
        <h3>No model ({missing.length})</h3>
        <table>
          <tbody>
            {missing.map((s) => (
              <tr key={s.id}>
                <td>
                  {s.name}
                  <div className="small muted">{labText(s)}</div>
                </td>
                <td className="small">{s.missing}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Shown approximately ({approximate.length})</h3>
        <table>
          <tbody>
            {approximate.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td className="small">{s.approx}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="small muted">
          Landmark pins come from Z-Anatomy&apos;s own labels, snapped to the bone surface. Check them against your lab manual before relying on them.
        </p>
      </details>

      <p style={{ marginTop: 20 }}>
        <button
          className="btn"
          onClick={() => {
            if (window.confirm("Erase all saved progress and exam scores on this device?")) onReset();
          }}
        >
          Erase saved progress
        </button>
      </p>
    </div>
  );
}
