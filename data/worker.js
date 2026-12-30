                                                                             

// app/data serves this file as it is, only without its types, so it can use nothing but the engine.
// Not an import at the top, because Firefox counts that as loading a worker, which the page forbids.
const { compile, Player, prove } = await import("./days.js");

                                                   
                            
              
                                                                                   
             
                 
             
 
/** With `faults` it replays that one day and reports what happened. Without, it runs every day. */
                      
               
                       
                   
 
/** The same bad reply to the same call, however many times it came. */
                      
                   
             
             
                
              
                
 
                        
                
              
                    
                 
                 
                 
 
                  
                                          
                                                                                            
                                                        
                                    

// A replay must only see the recording. This catches honest mistakes; the policy in app/layout.tsx is the real block.
for (const name of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts"])
  Object.defineProperty(self, name, { value: undefined });

const tell = (message      ) => postMessage(message);

async function replay({ code, recording }     , faults         )                 {
  const { tape, input, at } = recording;
  const player = new Player(compile(code), tape, input, Date.parse(at));
  const good = await player.run();
  const run = faults.length ? await player.run(faults) : good;
  const hits = new Map             ();
  for (const [at, { request, reply, fault: kind }] of run.steps.entries()) {
    if (!kind) continue;
    const key = JSON.stringify([kind, request]);
    const hit = hits.get(key);
    if (hit) hit.times++;
    else {
      // The engine finds the good reply, so matching a request to the tape stays in one place.
      const found = await new Player(({ produck }) => produck.call(request         ), tape, null).run();
      hits.set(key, { request, kind, at, times: 1, good: found.output         , reply });
    }
  }
  return {
    calls: run.steps.length,
    hits: [...hits.values()],
    // Only a call that was never recorded has neither a reply nor a fault.
    missing: run.steps.find((step) => !step.reply && !step.fault)?.request,
    right: good.output,
    given: run.output,
    error: run.error,
  };
}

async function runEveryDay(ask     ) {
  let days                 = [];
  let sent = 0;
  let strayed                     ;
  const flush = () => {
    tell({ type: "days", days });
    days = [];
    sent = performance.now();
  };
  const onDay = (group       , day     ) => {
    days.push([group, day]);
    if (day.outcome === "strayed") strayed ??= day.faults;
    if (performance.now() - sent > 80) flush();
  };
  const { tape, input, at } = ask.recording;
  const report = await prove(compile(ask.code), tape, input, onDay, Date.parse(at));
  flush();
  const { passed, reasons, capped } = report;
  tell({ type: "done", passed, reasons, capped, missing: strayed && (await replay(ask, strayed)).missing });
}

onmessage = async ({ data }                   ) => {
  try {
    if (typeof compile(data.code) !== "function") throw new Error("The code has to be one async function");
    if (data.faults) tell({ type: "story", story: await replay(data, data.faults) });
    else await runEveryDay(data);
  } catch (error) {
    const missing = await replay(data, []).then((story) => story.missing, () => undefined);
    tell({ type: "failed", error: error instanceof Error ? error.message : String(error), missing });
  }
};
