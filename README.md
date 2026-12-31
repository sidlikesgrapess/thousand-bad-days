# Thousand Bad Days

[![A duck says ok while its bill grows across the page, with a tag that reads 487 known advisories](public/page.jpg)](https://sidlikesgrapess.github.io/thousand-bad-days/)

**Your agent's workflow worked today. Find out what it says on a bad day, before you let it run on its own.**

Agents write code that joins several APIs, and people let it run every night. Then one service sends back an odd reply, and the code gives a confident wrong answer. No error, no log line, nothing to notice.

Thousand Bad Days is an MCP server that sits between your agent and [Produck](https://agentic.tryproduck.com). It passes Produck's `search` and `execute` through, and adds two tools:

- **`prove`** records a workflow once through Produck, then replays it offline through every bad day it can build from that recording. It saves the workflow only if it never gives a wrong answer.
- **`run`** uses a saved workflow for real.

[Try it in your browser](https://sidlikesgrapess.github.io/thousand-bad-days/), without a key. [Watch the demo](https://sidlikesgrapess.github.io/thousand-bad-days/demo.mp4) (91 seconds, music and effects). Built for Quackathon, December 2026.

## An agent using it, start to finish

We gave a fresh Claude agent our four tools and one job: convert invoices to US dollars every night, with nobody watching. We asked it to prove the version it would normally write before improving it.

1. It found an exchange rate route with `search` and wrote [9 lines of code](workflows/invoice/quick.js).
2. `prove` said **NOT PASSED**. After one empty reply, the amount came out as `null`, with no error.
3. It added a second source, checked that the two rates agree, and proved [the new version](workflows/invoice/proven.js): **PASSED**.
4. `run` converted 5,000 EUR live.

Every call and reply is in [study/invoice-session.jsonl](study/invoice-session.jsonl), and the prompt in [study/invoice-prompt.md](study/invoice-prompt.md).

## This really happened

On 30 December 2026 we asked, live through Produck: is `tensorflow==2.5.0` safe to release?

| | Answer |
|---|---|
| [A plain 12-line script](study/plain-python-packages.js) we wrote | **ok** |
| What [deps.dev](https://api.deps.dev/v3/systems/pypi/packages/tensorflow/versions/2.5.0) lists | **487 security advisories** |
| [Our proven workflow](workflows/python-packages/proven.js) | **BLOCK** |

We put no fault in. The reply was so big that it arrived cut off, as text, with status 200. Produck does say so, with `body_truncated: true`. The script never looked, found no list of holes, and said "ok".

Four scripts that Claude wrote for the same job got this one right. So we tried them, and eight others, on more bad days.

## 12 workflows by Claude, on their bad days

Two Opus and two Sonnet writers each wrote three workflows: check Python packages, check a company before paying it, and call off an outdoor event. [The prompt](study/prompt.md) said they would run every night and did not mention testing. On a good day they agreed on everything except one company that does not exist: two said `REJECT` and two said `unknown`.

- **6 of 12** gave a wrong answer without an error after a single bad reply.
- **4 of 12** never lied, but one bad reply left part of the answer "unknown" more than half the time, which misses our limit. The rest of the answer was right.
- **2 of 12** passed.

Not every lie is dangerous: the two company checks that failed turned away a good company. And for Python packages, an empty reply looks exactly like the normal reply for a clean package, so no code that asks only one service can tell. It needs a second source.

`pnpm study` replays all 12 offline and checks them against [study/results.json](study/results.json). The live answers above are in [study/live.json](study/live.json).

## Does a saved workflow save work?

We gave Claude Code (Sonnet) four jobs, ten times from scratch and ten with our saved workflow, on new inputs. Both got the same job and live data. One also got `run`, and a line naming the proven workflow and saying it takes that input. We looked up the right answers at the sources first.

| Job | Right answers | Turns | Time |
|---|---|---|---|
| Check six companies | 10 of 10 → 10 of 10 | 5 → **2** | 25 s → **7 s** |
| Call off an outdoor event | 10 of 10 → 10 of 10 | 6 → **2** | 21 s → **9 s** |
| Convert an invoice | 10 of 10 → 10 of 10 | 4 → **2** | 7 s → **6 s** |
| Check six Python packages | 10 of 10 → 8 of 10 | 7 → 7 | 39 s → 48 s |

From scratch → with the saved workflow. Turns and times are medians. An invoice answer within 0.5% of ours counts as right.

**The package check did worse.** All ten times, Claude used `run` and then checked further. In two extra runs we watched, it said this was because the workflow was not proven on those packages. Twice it then dropped our expected "ok" for `click` (once for BLOCK, once for "unknown"). NVD has a [disputed report](https://nvd.nist.gov/vuln/detail/CVE-2026-7246) covering that version; OSV and deps.dev list none.

After 40 runs we reworded `run`'s note on new inputs to stop this. It still checked every time, and right package answers went from 5 of 5 to 3 of 5. Both rounds are counted ([first](study/reuse-1.json), [second](study/reuse-2.json)); writing and proving the workflows is not. `pnpm reuse 10` runs one round, on your Claude plan and Produck credits. Two [jobs](study/reuse-tasks.json) depend on the day: first move the event date and update those expected answers.

## Set it up

You need Node 25 or newer, pnpm, and a [Produck key](https://agentic.tryproduck.com/quickstart).

```bash
git clone https://github.com/sidlikesgrapess/thousand-bad-days
cd thousand-bad-days
pnpm install
```

Add it to your agent in place of Produck's own server:

```json
{
  "mcpServers": {
    "thousand-bad-days": {
      "command": "node",
      "args": ["<path>/thousand-bad-days/bin/mcp.ts"],
      "env": { "PRODUCK_API_KEY": "<your key>" }
    }
  }
}
```

Then ask your agent, for example:

> Run python-packages on tensorflow==2.5.0.

> Write a workflow that checks whether a company is active before we pay it. Prove it, and fix it until it passes.

Workflows that pass are saved in this repo's `workflows/` folder, or in `WORKFLOWS_DIR` if you set it (the examples are not there, then).

### Without an agent

```bash
pnpm prove python-packages   # replay offline, no key needed (also: vendor, event, invoice)
pnpm study                   # replay the 12 study workflows, no key needed
pnpm test                    # no key or network needed
pnpm build && pnpm start     # the web page
```

With your key in `.env` (copy `.env.example`):

```bash
pnpm live python-packages '["tensorflow==2.5.0"]'
pnpm live vendor '["Infosys Limited", "Carillion PLC"]'
pnpm live event '{"date":"2027-01-02","cities":["Chicago","Miami"]}'   # use a date in the next few days
```

## How it works

1. **Find.** The agent uses `search` to find routes, and writes `async (input) => answer`, the same code it would give to `execute`.
2. **Record.** `prove` runs that code twice inside Produck's `execute` and keeps every request and reply. If the two answers differ, it stops and says so.
3. **Replay.** Offline, it breaks the replies in seven ways: rate limit, timeout, empty reply, a tidy "found nothing", lists cut short, the biggest field missing, and a cut-off body. Each fault comes once, then as one that keeps coming back or takes a whole service down, then in pairs. JSON that arrives as text inside another reply is broken too.
4. **Judge.** Every day ends in one of three ways: **right** (same answer), **refused** (an error, or "unknown"), or **lied** (another answer, no error). A workflow passes if it never lies, does not answer when every service is down, and refuses at most half of the single bad replies.
5. **Explain.** If it fails, the agent gets the smallest bad day that fools it, call by call. If trying again cannot help, it also gets other services from Produck's `search` that may serve as a second source.

`pnpm prove python-packages` shows the difference. One of Claude's versions lies on 62 of 195 bad days. The proven one is wrong on none of its 4,391. (It makes more calls, so it has more bad days.)

## What it uses from Produck

Every outside call goes through Produck's MCP server. Nothing here talks to a service directly.

| Example | Services, all through `execute` |
|---|---|
| `python-packages` | OSV, and deps.dev read with Firecrawl |
| `vendor` | GLEIF, the register of company identifiers |
| `invoice` | Frankfurter, and ExchangeRate-API read with Firecrawl |
| `event` | Open-Meteo geocoding, Open-Meteo forecast, the US weather service, and its forecast pages read with Firecrawl |

`search` finds routes for the agent, and second sources when a proof fails.

## When things go wrong

- **Errors** say what kind they are and what to do: wrong key, a service that needs a login, unknown route, rate limit, Produck unavailable, stopped after 15 seconds, or a mistake in the code.
- **Retries:** up to three tries, waiting longer each time and following `Retry-After`. `execute` is sent again only when it is certain that nothing ran, because the code might change something.
- **Your key** is removed from every reply and error before anything else sees it. It is never saved.
- **Code from an agent** runs live only inside Produck. On your computer it is only replayed, in a separate process with no network, no environment, and no files beyond the two it is made of.
- **`run` refuses** a workflow that was never proven, or was edited afterwards. It lists every call that really went wrong on the way.

## What a pass does not promise

- Except for cut-off replies, we put the faults in ourselves. The numbers say what a workflow does on a bad day, not how often such days come.
- It covers one or two bad replies, one reply that stays bad, or one service that is down, all on the one input it was recorded with.
- It cannot catch wrong data that looks normal, faults inside plain text such as a news page, or changes a service makes later.
- deps.dev takes much of its data from OSV. They are two services, but not two independent opinions. `vendor` has only one source.
- `prove` is for code that only reads. It blocks routes marked put, patch or delete, but it cannot tell whether a POST changes something.
- It stops mistakes, not cheats. Code written on purpose to fool the replay could do so.
- `event` was recorded for 1 January 2027. The replay keeps working, but a live run needs a date in the next few days.

## Credit

Recording, breaking replies and comparing with a clean run is not a new idea. [stutter](https://github.com/Leo-Zh9/llm-agent-api-fault-injection) does it for LLM agents and their tool calls. We apply it to workflows for Produck, treat "I can't tell" as a good answer, and use the result to decide what may run.

The `invoice` example uses [rates by Exchange Rate API](https://www.exchangerate-api.com) and [Frankfurter](https://frankfurter.dev). The fonts are Bricolage Grotesque and Atkinson Hyperlegible, under the SIL Open Font License.

The film's duck sounds are recordings from freesound.org, all CC0: [a single quack](https://freesound.org/s/418509/) by Mikes-MultiMedia, cut from [ducks1.wav](https://freesound.org/s/244329/) by squashy555, [two ducks](https://freesound.org/s/719115/) by OwennewO, and [a duck in Sweden](https://freesound.org/s/188376/) by calodas. Written with Claude Code.
