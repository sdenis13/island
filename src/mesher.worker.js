// Web Worker: meshes terrain chunks off the main thread.
import { createWorldGen } from './gen.js';
import { meshChunk } from './mesher.js';

let gen = null, genSeed = null;
self.onmessage = (ev) => {
  const { id, seed, cx, cz, edits } = ev.data;
  if (seed !== genSeed) { gen = createWorldGen(seed); genSeed = seed; }
  const m = meshChunk(gen, cx, cz, edits);
  self.postMessage({ id, cx, cz, ...m }, [m.positions.buffer, m.colors.buffer, m.normals.buffer, m.indices.buffer]);
};
