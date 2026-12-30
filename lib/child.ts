/**
 * Replays a workflow someone else wrote. record.ts starts this file with Node's --permission flag, so it
 * has no network, no files and no environment. It gets one job and sends back one result.
 */
import { registerHooks } from "node:module";
import { compile, Player, prove, type Report, type Run, type Tape } from "./days.ts";

/** `start` is when the recording was made. The replay's clock starts there. */
export type Job = { code: string; input: unknown; tape: Tape; start: number };
export type Replay = { report: Report; smallest?: Run };
export type FromChild = { result: Replay } | { error: string };

const parent = process;

/**
 * Without this, a workflow could send its own report, or remember one bad day's answer on the next.
 * shortcut: stops accidents and easy cheats, but code written to break out of this process's own
 * JavaScript could still fake its report. Judge in the parent if that ever matters.
 */
function lock() {
  registerHooks({
    resolve() {
      throw new Error("A workflow cannot import anything");
    },
  });
  Reflect.deleteProperty(globalThis, "process");
  for (const { value } of Object.values(Object.getOwnPropertyDescriptors(globalThis))) {
    if (value === globalThis || (typeof value !== "function" && typeof value !== "object") || !value) continue;
    const { prototype } = value;
    // Freezing these three would stop a workflow from naming its own errors or adding a toString.
    const plain = prototype === Object.prototype || prototype === Function.prototype || prototype === Error.prototype;
    if (prototype) (plain || prototype instanceof Error ? Object.preventExtensions : Object.freeze)(prototype);
    Object.freeze(value);
  }
  Object.freeze(globalThis);
}

async function replay({ code, input, tape, start }: Job): Promise<Replay> {
  const workflow = compile(code);
  const report = await prove(workflow, tape, input, undefined, start);
  if (!report.smallest) return { report };
  return { report, smallest: await new Player(workflow, tape, input, start).run(report.smallest.faults) };
}

// A call the workflow started and never waited for may fail. Its answer is judged all the same.
parent.on("unhandledRejection", () => {});
parent.on("message", async (job: Job) => {
  lock();
  const send = (message: FromChild) => parent.send!(message);
  try {
    send({ result: await replay(job) });
  } catch (error) {
    send({ error: error instanceof Error ? error.message : String(error) });
  }
});
