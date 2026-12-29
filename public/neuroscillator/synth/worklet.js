// Runs the synth engine (the plugin's C++ code as WebAssembly) on the browser's audio thread.
const none = new Proxy({}, { get: () => () => 0 });
class SynthV4 extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const wasm = new WebAssembly.Module(options.processorOptions.bytes);
    this.x = new WebAssembly.Instance(wasm, new Proxy({}, { get: () => none })).exports;
    this.x._initialize?.();
    this.x.start(sampleRate);
    this.held = new Set();
    this.quiet = 0; // seconds without a key and without sound
    this.port.onmessage = ({ data }) => {
      if (data.values) data.values.forEach((v, i) => this.x.set(i, v));
      if (data.set) this.x.set(...data.set);
      if (data.midi) {
        const [status, note] = data.midi;
        if (status === 0x90) this.held.add(note);
        else if (status === 0x80) this.held.delete(note);
        else this.held.clear();
        this.quiet = 0;
        this.x.midi(...data.midi);
      }
    };
    this.port.postMessage('ready');
  }
  process(_, [out]) {
    if (this.quiet > 2) return true;
    const at = this.x.render(128) >> 2;
    const sound = new Float32Array(this.x.memory.buffer, at << 2, 256);
    out[0].set(sound.subarray(0, 128));
    out[1]?.set(sound.subarray(128));
    let peak = 0;
    for (const v of sound) peak = Math.max(peak, Math.abs(v));
    this.quiet = this.held.size || peak > 1e-5 ? 0 : this.quiet + 128 / sampleRate;
    return true;
  }
}
registerProcessor('synth-v4', SynthV4);
