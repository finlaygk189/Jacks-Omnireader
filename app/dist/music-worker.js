/* Jacks-Omnireader: mood detection worker for the reader soundtrack.
   Runs a CLIP image model locally (no account, no cost) and scores a comic page
   against a few descriptions of each mood. Model files come through OmniReader's
   own server, which caches them in data/models after the first download. */
import { pipeline, env } from '/vendor/transformers/transformers.min.js';

env.allowLocalModels = false;
env.remoteHost = `${self.location.origin}/api/hf-models/`;
env.remotePathTemplate = '{model}/resolve/{revision}/';
env.useBrowserCache = false; // the server keeps the files; avoid a second copy in the browser
env.backends.onnx.wasm.wasmPaths = '/vendor/transformers/';
env.backends.onnx.wasm.numThreads = 1;

const PROMPTS = {
  calm: ['a calm, quiet everyday scene', 'people chatting peacefully'],
  comedy: ['a funny comedic scene with exaggerated cartoon faces', 'a character panicking in a silly way'],
  romantic: ['a romantic scene with a blushing girl', 'a couple sharing a tender moment'],
  tense: ['a tense dramatic confrontation', 'an intense action scene'],
  sad: ['a sad scene with a character crying', 'a lonely, melancholic moment'],
};
const labels = [], moodOf = [];
for (const [mood, list] of Object.entries(PROMPTS)) for (const text of list) { labels.push(text); moodOf.push(mood); }

let classifier = null;
const ready = () => classifier ??= pipeline('zero-shot-image-classification', 'Xenova/clip-vit-base-patch32', {
  dtype: 'q8',
  device: 'wasm',
  progress_callback: p => {
    if (p.status === 'progress' && p.total) postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total });
  },
});

let busy = Promise.resolve();
self.onmessage = ({ data }) => {
  if (data?.type !== 'classify') return;
  busy = busy.then(async () => {
    try {
      const clf = await ready();
      const out = await clf(data.src, labels, { hypothesis_template: 'a black and white manga page showing {}' });
      const scores = {};
      for (const { label, score } of out) {
        const mood = moodOf[labels.indexOf(label)];
        scores[mood] = (scores[mood] || 0) + score;
      }
      postMessage({ type: 'result', id: data.id, scores });
    } catch (error) {
      postMessage({ type: 'error', id: data.id, message: error?.message || String(error) });
    }
  });
};
