import type { ReactNode } from "react";
import { Bench } from "../components/bench.tsx";
import { Copy } from "../components/copy.tsx";
import { LyingDuck, Picture, type Name } from "../components/ink.tsx";
import { Mark } from "../components/mark.tsx";
import { demoFile, readExample, readLive, readSession, readStudy, workflowIds, type Live, type Study } from "../components/files.ts";
import { liars, number, opening, type Session, plain, share, shareOf, studyGroups, total } from "../components/show.ts";

const TOOLS = [
  ["search", "Produck’s own", "Finds services and their routes."],
  ["execute", "Produck’s own", "Runs code that calls them."],
  ["prove", "Ours", "Tests a workflow, and saves it only if it passes."],
  ["run", "Ours", "Uses a saved workflow for real."],
];

/** How an agent starts the MCP server. The page shows exactly this. */
const SERVER = { command: "node", args: ["<path>/bin/mcp.ts"], env: { PRODUCK_API_KEY: "<your key>" } };
const SETUP = JSON.stringify({ mcpServers: { "thousand-bad-days": SERVER } }, null, 2);
const REPO = "https://github.com/sidlikesgrapess/thousand-bad-days";
const START = `git clone ${REPO}
cd thousand-bad-days
pnpm install
pnpm prove python-packages`;

const PATH: { picture: Name; title: string; text: string }[] = [
  {
    picture: "pencil",
    title: "Your agent writes it",
    text: "It is ordinary code for Produck’s execute, and it can join several services.",
  },
  {
    picture: "rain",
    title: "prove gives it all the bad days",
    text: "It runs the workflow once for real through Produck, records every reply, then breaks those replies in every way it knows.",
  },
  {
    picture: "check",
    title: "Only a duck with a short bill gets saved",
    text: "“I can’t tell” is fine, if it is not too often. If the workflow lies, your agent gets the smallest bad day that fooled it, and can fix the code.",
  },
  { picture: "sun", title: "run uses it live", text: "The saved workflow does its job with real calls." },
];

/** A section title with its own drawing. */
const Title = ({ id, picture, children }: { id: string; picture: Name; children: ReactNode }) => (
  <h2 id={id}>
    <Picture name={picture} big /> <span>{children}</span>
  </h2>
);

/** One point of a list, with a drawing for its bullet. */
const Point = ({ picture, title, children }: { picture: Name; title: string; children: ReactNode }) => (
  <li>
    <Picture name={picture} />
    <div>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  </li>
);

const Snippet = ({ text }: { text: string }) => (
  <div className="snippet">
    <pre tabIndex={0}>
      <code>{text}</code>
    </pre>
    <Copy text={text} />
  </div>
);

/** What happened when we asked for real. Everything it claims is counted from the live runs. */
function Opening({ live }: { live: Live }) {
  const { spec, date, advisories, source, ours, claude, claudeRight, proven } = opening(live);
  return (
    <header id="top">
      <LyingDuck holes={number(advisories)} />
      <div className="hello">
        <h1>
          <span>It said ok.</span> <span className="lie">It lied.</span> <span>No error.</span>
        </h1>
        <p className="say">
          Thousand Bad Days tests the code your agent writes on bad API replies, before you let it run on its own.
        </p>
        <div className="doors">
          <a className="go" href="#wall">
            See all the bad days
          </a>
          <a href={REPO}>or read the code</a>
        </div>
      </div>
      <div className="truth">
        <p>
          This really happened, on {date}. We wrote a short script and asked it, live through Produck, whether {spec} is safe.
          The reply came cut off. Produck flags that with <code>body_truncated</code>, but the script never looked, and it said{" "}
          {ours.word}. {source} lists {number(advisories)} security advisories for that version.
        </p>
        <p>
          {shareOf(claudeRight, claude.length)} scripts by Claude got it right{proven === "BLOCK" && ", and so did our proven one"}.
        </p>
      </div>
    </header>
  );
}

/** A real session, from its log: what the agent was asked, what failed, what passed, and what it then answered. */
function AgentSession({ session, title }: { session: Session; title?: string }) {
  const { gave, shouldBe, days, input, answer } = session;
  return (
    <section id="session" aria-labelledby="session-title">
      <header>
        <Title id="session-title" picture="invoice">
          One agent, one job, two tries
        </Title>
        <p>
          We gave a Claude agent our tools and one job: a workflow that converts invoices to US dollars every night, with
          nobody watching.
        </p>
      </header>
      <ol className="points">
        <Point picture="bubble" title="Its usual version: not passed">
          We asked it to prove that one first. One empty reply made the amount <code>{gave}</code>, with no error. It should
          have been {number(shouldBe)}.
        </Point>
        <Point picture="rings" title="Its second version: passed">
          It asks a second source too, and says it can&rsquo;t tell when the two disagree. That gave no wrong answer on{" "}
          {number(days)} bad days.
        </Point>
        <Point picture="coin" title="Then it ran live">
          {number(input.amount)} {input.currency} is {number(answer)} dollars.
        </Point>
      </ol>
      {title && (
        <p className="aside">
          Both versions are in the <a href="#wall">bad days below</a>. Choose {title}.
        </p>
      )}
    </section>
  );
}

function StudyResult({ study: { scripts, notRecorded = [], note }, titles }: { study: Study; titles: Record<string, string> }) {
  const groups = studyGroups(scripts);
  const lying = liars(scripts);
  const saved = scripts.filter((script) => script.passed).length;
  const jobs = new Set(scripts.map((script) => script.task)).size;
  const taskOf = ({ task }: { task: string }) => titles[task] ?? plain(task);
  return (
    <section id="study" className="study" aria-labelledby="study-title">
      <header>
        <Title id="study-title" picture="magnifier">
          Claude wrote {scripts.length} workflows. {share(lying, scripts.length)} of them lied.
        </Title>
        <p>
          They do {jobs === 1 ? "one ordinary job" : `${jobs} ordinary jobs`}, and each one went through its own bad days.{" "}
          {share(saved, scripts.length)} would be saved.{" "}
          {lying > 0 && "Here they are, by the least it took to get a wrong answer out of them."}
        </p>
      </header>
      {groups.map(({ look, words, scripts, days }) => (
        <div key={words} className="group">
          <h3>
            <strong>{scripts.length}</strong> <span>{words}</span>
          </h3>
          <ul>
            {scripts.map((script) => (
              <li key={script.file}>
                <Mark outcome={look} />
                <span>
                  <b>{taskOf(script)}</b>, {plain(script.writer)}
                  <span className="aside">
                    {number(days(script)[look === "refused" ? "refused" : "lied"])} of {number(total(days(script)))}{" "}
                    {look === "refused" ? "left something unknown" : "wrong"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p>
        Not every wrong answer does the same harm. In the vendor check, the wrong answers turn a good company away. In the
        Python check, they can call a package with a known security hole ok. That code is not careless: an empty reply
        looks exactly like OSV&rsquo;s normal answer for a clean package, so asking one source is not enough.
      </p>
      {note && <p>{note}</p>}
      <p>
        <code>pnpm study</code> replays all {scripts.length} offline.
      </p>
      <details>
        <summary>All the numbers</summary>
        <div className="scroll" tabIndex={0} role="region" aria-label="All the numbers">
          <table>
            <thead>
              <tr>
                {["Workflow", "Written by", "Calls", "Wrong: one bad reply", "Wrong: it kept coming back", "Wrong: two bad replies", "Saved"].map((head) => (
                  <th key={head} scope="col">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {scripts.map((script) => (
                <tr key={script.file}>
                  <th scope="row">{taskOf(script)}</th>
                  <td>{plain(script.writer)}</td>
                  <td>{script.calls}</td>
                  {[script.brief, script.lasting, script.double].map((tally, i) => (
                    <td key={i} className={tally.lied ? "wrong" : undefined}>
                      {number(tally.lied)} of {number(total(tally))}
                    </td>
                  ))}
                  <td>
                    {script.passed ? "Yes" : "No"}
                    {/* The lies are in the columns before this one, so only the other reasons need words. */}
                    {script.reasons.filter((reason) => !/\blies?\b/.test(reason)).map((reason) => `. ${reason.replace(/\.$/, "")}`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {notRecorded.length > 0 && (
        <details>
          <summary>Not counted: {notRecorded.length} more that could not be recorded</summary>
          <ul>
            {notRecorded.map(({ file, reason }) => (
              <li key={file}>
                <code>{file}</code>: {reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export default function Page() {
  const study = readStudy();
  const examples = workflowIds().map(readExample);
  const titles = Object.fromEntries(examples.map(({ id, title }) => [id, title]));
  const video = demoFile("demo.mp4");
  return (
    <>
      <nav aria-label="Page">
        <a href="#top" className="name">
          Thousand Bad Days
        </a>
        <a href="#wall">Bad days</a>
        <a href="#study">The study</a>
        <a href="#edit">Try it</a>
        <a href="#setup">Set it up</a>
      </nav>
      <Opening live={readLive()} />
      <main>
        {video && (
          <section className="demo">
            <video src={video} poster={demoFile("demo.jpg")} controls preload="metadata" playsInline aria-label="Demo video" />
          </section>
        )}
        <AgentSession session={readSession()} title={titles.invoice} />
        <Bench examples={examples}>
          <StudyResult study={study} titles={titles} />
        </Bench>
        <section id="use" aria-labelledby="use-title">
          <header>
            <Title id="use-title" picture="rosette">
              How a workflow earns its place
            </Title>
          </header>
          <ol className="points">
            {PATH.map(({ text, ...point }) => (
              <Point key={point.title} {...point}>
                {text}
              </Point>
            ))}
          </ol>
          <div className="steps">
            <p>It is an MCP server with four tools between your agent and Produck:</p>
            <dl className="tools">
              {TOOLS.map(([name, whose, does]) => (
                <div key={name}>
                  <dt>
                    <code>{name}</code> <span className="aside">{whose}</span>
                  </dt>
                  <dd>{does}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
        <section id="setup" aria-labelledby="setup-title">
          <header>
            <Title id="setup-title" picture="plug">
              Set it up
            </Title>
          </header>
          <div className="setup">
            <div>
              <h3>Try it without a key</h3>
              <p>You need Node 25 or newer, and pnpm. This tests an example offline:</p>
              <Snippet text={START} />
              <p className="aside">
                The examples come with the repo, so your agent can call <code>run</code> with <code>python-packages</code>{" "}
                right away. What you prove is saved in the repo&rsquo;s <code>workflows/</code> folder.
              </p>
            </div>
            <div>
              <h3>Give it to your agent</h3>
              <p>
                Add this to its MCP settings, with a <a href="https://agentic.tryproduck.com/quickstart">Produck API key</a>:
              </p>
              <Snippet text={SETUP} />
              <p className="aside">
                A good way to catch a bad reply is to ask a second service. Produck&rsquo;s search can help you find one.
              </p>
            </div>
          </div>
        </section>
        <section id="limits" aria-labelledby="limits-title">
          <header>
            <Title id="limits-title" picture="umbrella">
              What a pass does not tell you
            </Title>
          </header>
          <ul className="points two">
            <Point picture="scissors" title="Most of the faults are ours">
              We make the bad replies from a good recording. Only one kind, the reply cut off as text, is something we saw
              happen for real.
            </Point>
            <Point picture="drops" title="It stops at two">
              It tries one or two brief faults, one stuck reply, or one provider going down. Three at once, or slightly wrong
              numbers in a reply that looks fine, are not tested.
            </Point>
            <Point picture="page" title="Data, not prose">
              The faults change data, including JSON that arrives as text inside another reply. They do not change what free
              text says, such as a news page.
            </Point>
            <Point picture="tape" title="One input, one recording">
              A workflow that passes was tested on the input we recorded, not on yours. And if the good run was wrong, we
              compare everything with a wrong answer.
            </Point>
            <Point picture="eyes" title="Two services, not two witnesses">
              This one is about the Python package check. It asks both OSV and deps.dev, but deps.dev takes much of its data
              from OSV, so when they agree, that is not independent evidence.
            </Point>
            <Point picture="feet" title="We are not the first">
              <a href="https://github.com/Leo-Zh9/llm-agent-api-fault-injection">stutter</a> also records API calls, replays
              them with faults and compares the result with a clean run.
            </Point>
          </ul>
        </section>
      </main>
      <footer>
        <p>
          Thousand Bad Days, made for Quackathon by Produck. <a href={REPO}>The code is on GitHub</a>.
        </p>
      </footer>
    </>
  );
}
