"use client";
import { useEffect, useState } from "react";
import type { Day } from "../lib/days.ts";
import { loadRecording, ask } from "./run.ts";
import { answerRows, KIND_WORDS, replyRows, requestText, type Row } from "./show.ts";
import type { Hit, Story } from "./worker.ts";

const MAX_ROWS = 8;
const MAX_HITS = 3;

function Rows({ rows, heads, mark }: { rows: Row[]; heads: [string, string, string]; mark: (row: Row) => string }) {
  const shown = rows.slice(0, MAX_ROWS);
  return (
    <>
      <table>
        <thead>
          <tr>
            {heads.map((head) => (
              <th key={head} scope="col">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <tr key={row.field} className={mark(row)}>
              <th scope="row">{row.field}</th>
              <td>{row.good}</td>
              <td>{row.given}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > shown.length && <p className="aside">And {rows.length - shown.length} more.</p>}
    </>
  );
}

function Reply({ hit: { good, reply, kind, request, times, at } }: { hit: Hit }) {
  const rows = replyRows(good.body, reply?.body);
  const changed = rows.filter((row) => !row.same);
  if (reply && reply.status !== good.status)
    changed.unshift({ field: "status", good: String(good.status), given: String(reply.status), same: false });
  if (reply?.body_truncated && !good.body_truncated)
    changed.unshift({ field: "body_truncated", good: "false", given: "true", same: false });
  return (
    <li>
      <h4>{KIND_WORDS[kind]}.</h4>
      <p>
        Call {at + 1}
        {times > 1 && `, and ${times - 1} more just like it`}: <code>{requestText(request)}</code>
      </p>
      {reply && (
        <>
          <Rows rows={changed} heads={["Field", "Good reply", "What came back"]} mark={() => ""} />
          {rows.some((row) => row.same) && (
            <p className="aside">The other fields were the same ({rows.filter((row) => row.same).length}).</p>
          )}
        </>
      )}
    </li>
  );
}

function scope({ faults }: Day): string {
  const [fault] = faults;
  if (faults.length > 1) return `${faults.length} calls got a bad reply.`;
  if ("same" in fault) return "The same bad reply came back every time it made this call.";
  if ("provider" in fault) return `Every call to ${fault.provider} went bad.`;
  return "One call got a bad reply.";
}

/** Replays one day again, in its own worker, to show what happened in it. */
export function DayStory({ id, code, day }: { id: string; code: string; day: Day }) {
  const [told, setTold] = useState<{ day: Day; story?: Story; error?: string }>();
  useEffect(() => {
    let stop = () => {};
    let left = false;
    loadRecording(id).then(
      (recording) => {
        if (left) return;
        stop = ask({ code, recording, faults: day.faults }, (tell) => {
          if (tell.type === "story") setTold({ day, story: tell.story });
          else if (tell.type === "failed") setTold({ day, error: tell.error });
        });
      },
      (error: Error) => !left && setTold({ day, error: error.message }),
    );
    return () => {
      left = true;
      stop();
    };
  }, [id, code, day]);

  if (told?.error) return <p>{told.error}</p>;
  if (!told?.story) return <p className="aside">Replaying this day…</p>;
  const { hits, missing, right, given, error } = told.story;
  return (
    <div className={told.day === day ? "story" : "story stale"}>
      <h3>What went wrong</h3>
      <p>{scope(told.day)}</p>
      <ol>
        {hits.slice(0, MAX_HITS).map((hit) => (
          <Reply key={`${hit.at}`} hit={hit} />
        ))}
      </ol>
      {hits.length > MAX_HITS && <p className="aside">And {hits.length - MAX_HITS} more calls the same way.</p>}
      <h3>What the script said</h3>
      {missing ? (
        <p>
          Nothing we can judge. It asked for something that was never recorded: <code>{requestText(missing)}</code>
        </p>
      ) : error !== undefined ? (
        <p>
          It stopped with an error, which is honest: <code>{error}</code>
        </p>
      ) : (
        <>
          <Rows
            rows={answerRows(right, given)}
            heads={["Answer", "Right", "It said"]}
            mark={(row) => (row.same ? "" : row.given === "unknown" ? "gap" : "wrong")}
          />
          <p>{told.day.outcome === "lied" ? "It reported no error." : told.day.outcome === "refused" ? "It said it could not tell, which is honest." : "Same answer as on the good day."}</p>
        </>
      )}
    </div>
  );
}
