/* One helper of background.js: does one loop on one strip of the picture and sends it back. */
import { LOOPS } from "./pixels.js";
onmessage = ({ data: { id, name, d, b, w, more } }) => { LOOPS[name](d, b, w, ...more); postMessage({ id, d }, [d.buffer]); };
