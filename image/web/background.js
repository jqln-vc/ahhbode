/* Slow work in the background, on several cores, so that the window never stands still.
   A filter is a generator: it does what needs a canvas itself, and yields [name, picture, second picture, ...numbers] for a loop of `pixels.js`.
   `now(steps)` runs it at once. `later(steps)` gives large pictures to the helpers and returns a promise. Both give the same pixels. */
import { LOOPS, WHOLE } from "./pixels.js";

const LARGE = 1 << 20; // below this many pixels, sending is slower than doing
const MOST = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
let team = null, count = 0; const waiting = new Map();
function helpers() {
  return team ||= Array.from({ length: MOST }, () => {
    const w = new Worker(new URL("pixels-worker.js", import.meta.url), { type: "module" });
    w.onmessage = ({ data }) => { waiting.get(data.id)?.done(data.d); waiting.delete(data.id); };
    w.onerror = e => { e.preventDefault(); for (const [id, job] of waiting) if (job.w === w) { waiting.delete(id); job.fail(new Error(e.message)); } };
    return w;
  });
}
const here = ([name, p, q, ...more]) => LOOPS[name](p.data, q?.data || null, p.width, ...more);
async function away(step) {
  const [name, p, q, ...more] = step, { width: w, height: h } = p; if (w * h < LARGE) return here(step);
  try {
    const team = helpers(), parts = WHOLE.has(name) ? 1 : Math.min(team.length, h);
    const strips = await Promise.all(Array.from({ length: parts }, (_, i) => new Promise((done, fail) => {
      const from = Math.floor(h * i / parts) * w * 4, to = Math.floor(h * (i + 1) / parts) * w * 4, d = p.data.slice(from, to), b = q ? q.data.slice(from, to) : null, id = ++count, w1 = team[i];
      waiting.set(id, { w: w1, done: d => done([from, d]), fail }); w1.postMessage({ id, name, d, b, w, more }, b ? [d.buffer, b.buffer] : [d.buffer]);
    })));
    for (const [from, d] of strips) p.data.set(d, from);
  } catch (error) { console.warn(error); team = null; here(step); } // the picture was only copied, so nothing is lost
}
export function now(steps) { for (;;) { const { done, value } = steps.next(); if (done) return value; here(value); } }
export async function later(steps) { for (;;) { const { done, value } = steps.next(); if (done) return value; await away(value); } }

/** For previews: while `work` runs, any number of new wishes become one more round. The promise ends with the last round. */
export function latest(work) {
  let again = false, busy = null;
  return () => { again = true; return busy ||= (async () => { try { while (again) { await new Promise(requestAnimationFrame); again = false; await work(); } } finally { busy = null; } })(); };
}
