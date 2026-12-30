import { Bench } from "../components/bench.tsx";
import { Copy } from "../components/copy.tsx";
import { demoFile, readExample, readLive, readStudy, workflowIds, type Live, type Study } from "../components/files.ts";
import { liars, number, opening, plain, share, shareOf, studyGroups, total } from "../components/show.ts";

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

interface Word {
  top: string;
  word: string;
  foot?: string;
  wrong?: boolean;
}
const Words = ({ words, many }: { words: Word[]; many?: boolean }) => (
  <ul className={many ? "answers many" : "answers"}>
    {words.map(({ top, word, foot, wrong }) => (
      <li key={top} className={wrong ? "wrong" : undefined}>
        <span>{top}</span>
        <strong>{word}</strong>
        {foot && <em>{foot}</em>}
      </li>
    ))}
  </ul>
);

const Snippet = ({ text }: { text: string }) => (
  <div className="snippet">
    <pre tabIndex={0}>
      <code>{text}</code>
    </pre>
    <Copy text={text} />
  </div>
);

/** What happened when we asked for real. Everything it claims is counted from the live runs and the study. */
function Opening({ live, study: { scripts } }: { live: Live; study: Study }) {
  const { spec, date, advisories, source, ours, claude, claudeRight, proven } = opening(live);
  return (
    <>
      <header id="top">
        <h1>
          <span>It said ok.</span> <span>It was wrong.</span> <span>There was no error.</span>
        </h1>
        <p>
          <strong>Thousand Bad Days tests the code your agent writes on bad API replies, before you let it run on its own.</strong>{" "}
          Here, a short script we wrote got a reply so big that it came cut off. Produck flags that with{" "}
          <code>body_truncated</code>, but the script never looked. {shareOf(claudeRight, claude.length)} scripts written by
          Claude got this one right. On other bad replies, {shareOf(liars(scripts), scripts.length).toLowerCase()} workflows
          Claude wrote for our study gave a wrong answer.
        </p>
        <div className="doors">
          <a className="go" href="#wall">
            See all the other bad days
          </a>
          <a href={REPO}>GitHub</a>
        </div>
      </header>
      <div className="case">
        <h2>
          This really happened <span>Live through Produck on {date}. Status 200, no error, nothing faked.</span>
        </h2>
        <Words
          words={[
            { top: `Is ${spec}`, word: "safe?", foot: "we asked" },
            { top: "The script we wrote said", word: ours.word, foot: "the wrong answer", wrong: true },
            { top: `${source} lists`, word: number(advisories), foot: "security advisories" },
            { top: "Our proven workflow said", word: proven },
          ]}
        />
        <h2>
          The scripts Claude wrote <span>The same question, on the same day.</span>
        </h2>
        <Words many words={claude.map(({ writer, word, wrong }) => ({ top: writer, word, wrong }))} />
      </div>
    </>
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
        <h2 id="study-title">
          Claude wrote {scripts.length} workflows. {share(lying, scripts.length)} of them lied.
        </h2>
        <p>
          They do {jobs === 1 ? "one ordinary job" : `${jobs} ordinary jobs`}, and each one went through its own wall of bad days.{" "}
          {share(saved, scripts.length)} would be saved.{" "}
          {lying > 0 && "Here they are, by the least it took to get a wrong answer out of them."}
        </p>
      </header>
      {groups.map(({ look, words, scripts, days }) => (
        <div key={words} className="group">
          <h3>
            <strong>{scripts.length}</strong> {words}
          </h3>
          <ul>
            {scripts.map((script) => (
              <li key={script.file} className={look}>
                <strong>{taskOf(script)}</strong>
                <span>{plain(script.writer)}</span>
                <span>
                  {number(days(script).lied)} of {number(total(days(script)))} wrong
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
  const video = demoFile("demo.mp4");
  return (
    <>
      <div className="front">
        <nav aria-label="Page">
          <a href="#top" className="name">
            Thousand Bad Days
          </a>
          <a href="#wall">The wall</a>
          <a href="#study">Study</a>
          <a href="#edit">Edit it</a>
          <a href="#use">Use it</a>
          <a href="#limits">Limits</a>
        </nav>
        <Opening live={readLive()} study={study} />
      </div>
      <main>
        {video && (
          <section className="demo">
            <video src={video} poster={demoFile("demo.jpg")} controls preload="metadata" playsInline aria-label="Demo video" />
          </section>
        )}
        <Bench examples={examples}>
          <StudyResult study={study} titles={Object.fromEntries(examples.map(({ id, title }) => [id, title]))} />
        </Bench>
        <section id="use" className="use" aria-labelledby="use-title">
          <header>
            <h2 id="use-title">Put it between your agent and Produck</h2>
            <p>
              A good way to catch a bad reply is to ask a second service. Produck&rsquo;s search can help you find one.
            </p>
          </header>
          <ol className="flow">
            <li>
              <strong>Your agent writes a workflow</strong>
              It is ordinary code for Produck&rsquo;s <code>execute</code>, and it can join several services.
            </li>
            <li>
              <strong>
                <code>prove</code> tests it
              </strong>
              It runs the workflow for real through Produck, records every reply, and replays it through the bad days.
            </li>
            <li>
              <strong>Only a pass is saved</strong>
              If it lies, your agent gets the smallest bad day that fooled it, and can fix the code.
            </li>
            <li>
              <strong>
                <code>run</code> uses it live
              </strong>
              The saved workflow does its job with real calls.
            </li>
          </ol>
          <div className="steps">
            <p>It is an MCP server with four tools:</p>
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
            <p>
              A Claude agent made the invoice example with these four. Its first try did not pass, so it added a second
              source, and then it did.
            </p>
          </div>
          <div className="setup">
            <p>You need Node 25 or newer, and pnpm. This tests an example offline, without a key:</p>
            <Snippet text={START} />
            <p>
              The examples come with the repo, so your agent can call <code>run</code> with <code>python-packages</code> right
              away. What you prove is saved in the repo&rsquo;s <code>workflows/</code> folder.
            </p>
          </div>
          <div className="setup">
            <p>
              Then add this to your agent&rsquo;s MCP settings, with a{" "}
              <a href="https://agentic.tryproduck.com/quickstart">Produck API key</a>:
            </p>
            <Snippet text={SETUP} />
          </div>
        </section>
        <section id="limits" className="limits" aria-labelledby="limits-title">
          <header>
            <h2 id="limits-title">What a pass does not tell you</h2>
          </header>
          <dl>
            <div>
              <dt>Most of the faults are ours</dt>
              <dd>
                We make the bad replies from a good recording. Only one kind, the reply cut off as text, is something we
                saw happen for real.
              </dd>
            </div>
            <div>
              <dt>It stops at two</dt>
              <dd>
                It tries one or two brief faults, one stuck reply, or one provider going down. Three at once, or slightly
                wrong numbers in a reply that looks fine, are not tested.
              </dd>
            </div>
            <div>
              <dt>Data, not prose</dt>
              <dd>
                The faults change data, including JSON that arrives as text inside another reply. They do not change what
                free text says, such as a news page.
              </dd>
            </div>
            <div>
              <dt>One input, one recording</dt>
              <dd>
                A workflow that passes was tested on the input we recorded, not on yours. And if the good run was wrong, we
                compare everything with a wrong answer.
              </dd>
            </div>
            <div>
              <dt>Two services, not two witnesses</dt>
              <dd>
                This one is about the Python package check. It asks both OSV and deps.dev, but deps.dev takes much of its
                data from OSV, so when they agree, that is not independent evidence.
              </dd>
            </div>
            <div>
              <dt>We are not the first</dt>
              <dd>
                <a href="https://github.com/Leo-Zh9/llm-agent-api-fault-injection">stutter</a> also records API calls, replays
                them with faults and compares the result with a clean run.
              </dd>
            </div>
          </dl>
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
