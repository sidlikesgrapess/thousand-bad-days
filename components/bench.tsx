"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Outcome } from "../lib/days.ts";
import type { Example } from "./files.ts";
import { ask, EMPTY, GROUPS, loadRecording, tally, type Result } from "./run.ts";
import { dateOf, number, requestText } from "./show.ts";
import { DayStory } from "./story.tsx";
import { KeyDuck, Picture } from "./ink.tsx";
import { Mark } from "./mark.tsx";
import { Wall } from "./wall.tsx";
import type { Group } from "./worker.ts";

const GROUP_WORDS: Record<Group, { title: string; note: string }> = {
  brief: { title: "One bad reply", note: "A single call goes wrong once." },
  lasting: { title: "The same one, over and over", note: "A bad reply gets stuck, or a whole service goes down." },
  double: { title: "Two bad replies", note: "Every pair of single faults, one after the other." },
};
const OUTCOME_WORDS: Record<Outcome, { one: string; many: string; note: string }> = {
  right: { one: "Right answer", many: "right", note: "The same answer as on a good day" },
  refused: { one: "“I can’t tell”", many: "said “I can’t tell”", note: "Or stopped with an error" },
  lied: { one: "Lie", many: "lied", note: "Another answer, and no error" },
  strayed: { one: "Unrecorded call", many: "not recorded", note: "Asked for something we have no recording of" },
};

/** A rate must never round a real lie away to 0%, or a single miss up to 100%. */
function rate(part: number, whole: number): string {
  const percent = (part / whole) * 100;
  if (percent > 0 && percent < 0.1) return "under 0.1%";
  if (percent < 100 && percent > 99.9) return "over 99.9%";
  return `${Number(percent.toFixed(1))}%`;
}

/** The key and the counts in one. The small ducks appear once, over the wall. */
function Counts({ result, ducks }: { result: Result; ducks?: boolean }) {
  const counts = tally(GROUPS.flatMap((group) => result.days[group]));
  const total = Object.values(counts).reduce((a, b) => a + b);
  const shown: Outcome[] = counts.strayed ? ["right", "refused", "lied", "strayed"] : ["right", "refused", "lied"];
  return (
    <dl className="counts">
      {shown.map((outcome) => (
        <div key={outcome}>
          <dt>
            {ducks ? <KeyDuck outcome={outcome} /> : <Mark outcome={outcome} />}
            <span>{OUTCOME_WORDS[outcome].many}</span>
          </dt>
          <dd>{total ? number(counts[outcome]) : "–"}</dd>
          {ducks && (
            <dd className="note">
              {total > 0 && `${rate(counts[outcome], total)}. `}
              {OUTCOME_WORDS[outcome].note}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

function Verdict({ result, version }: { result: Result; version: Version }) {
  const total = GROUPS.reduce((sum, group) => sum + result.days[group].length, 0);
  if (result.state === "loading") return <p>Loading the recording…</p>;
  if (result.state === "running") return <p>Replaying in your browser. {number(total)} bad days so far.</p>;
  if (result.state === "stopped") return <p>Stopped after {number(total)} bad days, so these numbers are not complete.</p>;
  if (result.state === "failed")
    return (
      <>
        <p>
          <strong>It could not be tested.</strong> {!result.missing && result.error}
        </p>
        {result.missing && <Missing request={result.missing} />}
      </>
    );
  return (
    <>
      <p>
        <strong className={result.passed ? "good" : "bad"}>{result.passed ? "This version would be saved." : "This version would not be saved."}</strong>{" "}
        {result.passed && `It gave no wrong answer on ${number(total)} bad days.`}
        {!result.passed && version === "proven" && "This is the most careful version we have, and it still fails:"}
      </p>
      {result.reasons.length > 0 && (
        <ul>
          {result.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {result.missing && <Missing request={result.missing} />}
      {result.capped && <p>There were too many pairs to try them all, so it tried the first {number(result.days.double.length)}.</p>}
    </>
  );
}

const Missing = ({ request }: { request: NonNullable<Result["missing"]> }) => (
  <p>
    The code asked for something that was not recorded, so there is no reply to give it:{" "}
    <code>{requestText(request)}</code>
  </p>
);

type Version = "quick" | "proven" | "edited";
const VERSION_WORDS: Record<Version, string> = { quick: "Quick", proven: "Proven", edited: "Yours" };

/** `children` go between the wall and the editor. */
export function Bench({ examples, children }: { examples: Example[]; children: ReactNode }) {
  const [id, setId] = useState((examples.find((example) => example.id === "python-packages") ?? examples[0]).id);
  const [version, setVersion] = useState<Version>("quick");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [ran, setRan] = useState<Record<string, string>>({});
  const [again, setAgain] = useState(0);
  const [result, setResult] = useState(EMPTY);
  const [outcome, setOutcome] = useState<Outcome>("lied");
  const [picked, setPicked] = useState<{ group: Group; index: number }>();
  const [asReported, setAsReported] = useState(false);
  const stop = useRef(() => {});
  const finished = useRef(new Map<string, Result>());
  const story = useRef<HTMLElement>(null);

  const example = examples.find((one) => one.id === id)!;
  const code = version === "edited" ? ran[id] : example[version];
  const draft = drafts[id] ?? example[version === "edited" ? "quick" : version];

  useEffect(() => {
    const key = `${id} ${code}`;
    setPicked(undefined);
    const known = finished.current.get(key);
    if (known) return setResult(known);

    let now = EMPTY;
    let left = false;
    let end = () => {};
    const show = (change: Partial<Result>) => setResult((now = { ...now, ...change }));
    show({});
    loadRecording(id).then(
      (recording) => {
        if (left) return;
        show({ state: "running" });
        end = ask({ code, recording }, (told) => {
          if (told.type === "days") {
            const days = { ...now.days };
            for (const group of GROUPS) {
              const added = told.days.filter(([to]) => to === group).map(([, day]) => day);
              if (added.length) days[group] = [...days[group], ...added];
            }
            show({ days });
          } else if (told.type === "done") {
            show({ ...told, state: "done" });
            finished.current.set(key, now);
          } else if (told.type === "failed") show({ ...told, state: "failed" });
        });
        stop.current = () => {
          end();
          show({ state: "stopped" });
        };
      },
      (error: Error) => !left && show({ state: "failed", error: error.message }),
    );
    return () => {
      left = true;
      end();
      stop.current = () => {};
    };
  }, [id, code, again]);

  // Every day in the wall's order, so the stepper can walk through one outcome at a time.
  const steps = useMemo(
    () =>
      GROUPS.flatMap((group) =>
        result.days[group].flatMap((day, index) => (day.outcome === outcome ? [{ group, index }] : [])),
      ),
    [result.days, outcome],
  );
  const chosen = picked ?? steps[0];
  const day = chosen && result.days[chosen.group][chosen.index];
  const at = steps.findIndex((step) => step.group === chosen?.group && step.index === chosen.index);
  const step = (by: number) => setPicked(steps[(at + by + steps.length) % steps.length]);

  const running = result.state === "running";
  const total = GROUPS.reduce((sum, group) => sum + result.days[group].length, 0);
  const show = (next: Version) => {
    setVersion(next);
    setOutcome("lied");
  };
  const runDraft = () => {
    setRan({ ...ran, [id]: draft });
    show("edited");
    setAgain(again + 1);
  };
  const choose = (group: Group, index: number) => {
    setOutcome(result.days[group][index].outcome);
    setPicked({ group, index });
    story.current?.scrollIntoView({
      block: "nearest",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };

  return (
    <>
      <section id="wall" className="bench" aria-labelledby="wall-title">
        <header>
          <h2 id="wall-title">
            <Picture name="clock" big /> <span>{total ? `${number(total)} bad days` : "Bad days"}, one script</span>
          </h2>
          <p>
            Each mark is one bad day: your browser replays the script with a bad reply put in. A yellow dot is a right answer,
            a grey ring is an honest &ldquo;I can&rsquo;t tell&rdquo;, and a long red one is a wrong answer that came with no
            error.
          </p>
        </header>

        <div className="pickers">
          {examples.length > 1 && (
            <label>
              Script
              <select
                value={id}
                onChange={(event) => {
                  setId(event.target.value);
                  show("quick");
                }}
              >
                {examples.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <fieldset>
            <legend>Version</legend>
            {(["quick", "proven", ...(ran[id] ? ["edited"] : [])] as Version[]).map((one) => (
              <label key={one}>
                <input type="radio" name="version" checked={version === one} onChange={() => show(one)} />
                <span>{VERSION_WORDS[one]}</span>
              </label>
            ))}
          </fieldset>
          {running && <button onClick={() => stop.current()}>Stop</button>}
          {(result.state === "stopped" || result.state === "failed") && (
            <button onClick={() => setAgain(again + 1)}>Run again</button>
          )}
        </div>
        <div className="about">
          {example.question && <p>{example.question}</p>}
          {example.quickFrom && <p className="aside">{example.quickFrom}</p>}
          <p className="aside">
            The good replies were recorded {example.via === "produck" ? "through Produck" : `without Produck (${example.via})`} on{" "}
            {dateOf(example.at)}.
          </p>
        </div>

        <Counts result={result} ducks />
        <div className="verdict" role="status">
          <Verdict result={result} version={version} />
        </div>

        <div className="floor">
          <div className="walls">
            <label className="reveal">
              <input type="checkbox" checked={asReported} onChange={() => setAsReported(!asReported)} />
              <span>
                Show it the way the script reports it. A lie looks like every other answer, which is why it is easy to miss.
              </span>
            </label>
            {GROUPS.map((group, i) => {
              const days = result.days[group];
              const { right, refused, lied, strayed } = tally(days);
              // Only pairs can be missing: a script with one call has no second one that can go wrong.
              const none = result.state === "done" && !days.length;
              const text = none ? "It makes no second call that could go wrong" : `${number(right)} right, ${number(refused)} “I can’t tell”, ${number(lied)} lied${strayed ? `, ${number(strayed)} not recorded` : ""}`;
              return (
                <figure key={group} className={group}>
                  <figcaption>
                    <h3>{GROUP_WORDS[group].title}</h3>
                    <p>{GROUP_WORDS[group].note}</p>
                    <p className="tally">{text}</p>
                  </figcaption>
                  <Wall
                    label={`${GROUP_WORDS[group].title}: ${text}`}
                    days={days}
                    running={(running || result.state === "loading") && !GROUPS.slice(i + 1).some((later) => result.days[later].length)}
                    chosen={chosen?.group === group ? chosen.index : -1}
                    asReported={asReported}
                    onChoose={(index) => choose(group, index)}
                  />
                </figure>
              );
            })}
          </div>

          <aside ref={story} aria-labelledby="day-title">
            <div className="stepper">
              <label>
                Step through
                <select
                  value={outcome}
                  onChange={(event) => {
                    setOutcome(event.target.value as Outcome);
                    setPicked(undefined);
                  }}
                >
                  {(["lied", "refused", "right", "strayed"] as const).map((one) => (
                    <option key={one} value={one}>
                      {OUTCOME_WORDS[one].many}
                    </option>
                  ))}
                </select>
              </label>
              <button disabled={steps.length < 2} onClick={() => step(-1)}>
                Previous
              </button>
              <button disabled={steps.length < 2} onClick={() => step(1)}>
                Next
              </button>
            </div>
            <h3 id="day-title" className="day-title" aria-live="polite">
              {day ? (
                <>
                  <Mark outcome={outcome} />
                  {OUTCOME_WORDS[outcome].one} {number(at + 1)} of {number(steps.length)}
                </>
              ) : running ? (
                "None so far"
              ) : (
                "None to show"
              )}
            </h3>
            {day ? (
              <DayStory id={id} code={code} day={day} />
            ) : (
              <p>
                {outcome === "lied"
                  ? "This version has not lied. Step through the days it said “I can’t tell”, or choose any mark."
                  : "No day ended this way. Choose any mark to see what happened."}
              </p>
            )}
          </aside>
        </div>
      </section>

      {children}

      <section id="edit" className="edit" aria-labelledby="edit-title">
        <header>
          <h2 id="edit-title">
            <Picture name="braces" big /> <span>Now change it yourself</span>
          </h2>
          <p>
            Edit the code and run it against the same bad days. It runs in this tab, on the recorded replies. This page
            blocks it from reaching any other site, and we send nothing you type anywhere.
          </p>
        </header>
        <div className="editor">
          <div>
            <label htmlFor="code">
              {drafts[id] === undefined
                ? `The ${VERSION_WORDS[version === "edited" ? "quick" : version].toLowerCase()} version`
                : "Your version"}
            </label>
            <textarea
              id="code"
              value={draft}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(event) => setDrafts({ ...drafts, [id]: event.target.value })}
            />
          </div>
          <div className="outcome">
            <div className="actions">
              <button className="main" onClick={runDraft}>
                Run this code
              </button>
              {running && <button onClick={() => stop.current()}>Stop</button>}
              {drafts[id] !== undefined && (
                <button
                  onClick={() => {
                    const { [id]: _, ...rest } = drafts;
                    setDrafts(rest);
                  }}
                >
                  Undo my changes
                </button>
              )}
            </div>
            <h3>Result for the {version === "edited" ? "code you ran" : `${VERSION_WORDS[version].toLowerCase()} version`}</h3>
            <Counts result={result} />
            <div className="verdict">
              <Verdict result={result} version={version} />
            </div>
            <a href="#wall">See every day</a>
          </div>
        </div>
      </section>
    </>
  );
}
