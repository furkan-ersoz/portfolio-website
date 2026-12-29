// Draws random patches with the plugin's own code, away from the page and from the audio thread.
const none = new Proxy({}, { get: () => () => 0 });
let x;
onmessage = async ({ data }) => {
  if (data.bytes) {
    x = (await WebAssembly.instantiate(data.bytes, new Proxy({}, { get: () => none }))).instance.exports;
    x._initialize?.();
    return;
  }
  const at = x.draw(data.character, data.seed);
  postMessage({ seed: data.seed, values: at ? new Float32Array(x.memory.buffer, at, x.params()).slice() : null });
};
