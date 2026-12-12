/** Main-thread side of the routing worker: promise per request, last timing for the UI/tests. */
import type { ResultTypes, WorkerRequest, WorkerResponse } from "./protocol";

type Req = WorkerRequest extends infer R
  ? R extends { id: number }
    ? Omit<R, "id">
    : never
  : never;

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { resolve: (v: WorkerResponse) => void }>();
export const lastTiming = { ms: 0, tiles: 0, type: "" };

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const w = waiting.get(ev.data.id);
      waiting.delete(ev.data.id);
      w?.resolve(ev.data);
    };
    const base = new URL("./data/trailgraph/", document.baseURI).href;
    worker.postMessage({ id: ++seq, type: "init", base } satisfies WorkerRequest);
  }
  return worker;
}

export function call<K extends Req["type"]>(
  req: Extract<Req, { type: K }>,
): Promise<ResultTypes[K]> {
  const w = getWorker();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(id, {
      resolve: (r) => {
        if (!r.ok) {
          reject(new Error(r.error));
          return;
        }
        lastTiming.ms = r.ms;
        lastTiming.tiles = r.tiles;
        lastTiming.type = req.type;
        resolve(r.result as ResultTypes[K]);
      },
    });
    w.postMessage({ ...req, id } as WorkerRequest);
  });
}

/** start the worker and the index download early (e.g. when the planner opens) */
export const warmUp = (): void => void getWorker();
