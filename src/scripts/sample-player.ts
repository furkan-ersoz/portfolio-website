// ─────────────────────────────────────────────────────────────
// SAMPLE PLAYER — plays the recordings of a project page.
//
//   const p = play(['/a.mp3', '/b.mp3'], { onTime, onEnd })
//   p.select(1)     switch to the other file at the same moment (all files of one call run together)
//   p.seek(2.5)     jump
//   p.stop()
//
// Only ever called from clicks and key presses. Files are fetched when they are first played and kept decoded.
// One recording sounds at a time on the whole page; the site's background sound fades out meanwhile.
// It follows the Volume fader of the sound panel, like the blog figures (see play-note.ts).
// ─────────────────────────────────────────────────────────────
import { openAudio, takeTurn, volumeNow } from './play-note';

export interface Playing {
  select(i: number): void;
  seek(seconds: number): void;
  stop(): void;
  readonly time: number;
  readonly length: number;
}
interface Options {
  selected?: number;
  from?: number;
  loop?: boolean;
  onStart?: (length: number) => void;
  onTime?: (seconds: number, length: number) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

const decoded = new Map<string, Promise<AudioBuffer>>();

function load(ctx: AudioContext, url: string): Promise<AudioBuffer> {
  let found = decoded.get(url);
  if (!found) {
    found = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data));
    found.catch(() => decoded.delete(url));
    decoded.set(url, found);
  }
  return found;
}

const duck = (on: boolean) => window.dispatchEvent(new CustomEvent('figure-sound', { detail: on }));

export const MUTED = 'Sound is off. Turn up Vol in the sound panel (bottom-right).';

export function play(urls: string[], options: Options = {}): Playing | null {
  if (volumeNow() <= 0) {
    options.onError?.(MUTED);
    return null;
  }
  const ctx = openAudio();
  if (!ctx) {
    options.onError?.('This browser cannot play the sounds.');
    return null;
  }
  let selected = options.selected ?? 0;
  let offset = options.from ?? 0;
  let startedAt = -1;
  let length = 0;
  let over = false;
  let frame = 0;
  let buffers: AudioBuffer[] = [];
  let sources: AudioBufferSourceNode[] = [];
  const master = new GainNode(ctx, { gain: 1 });
  master.connect(ctx.destination);
  const gains = urls.map((_, i) => {
    const g = new GainNode(ctx, { gain: i === selected ? 1 : 0 });
    g.connect(master);
    return g;
  });

  const time = () => (startedAt < 0 ? offset : Math.min(length, Math.max(0, ctx.currentTime - startedAt + offset)));

  function begin() {
    sources = buffers.map((buffer, i) => {
      const s = new AudioBufferSourceNode(ctx!, { buffer });
      s.connect(gains[i]);
      return s;
    });
    startedAt = ctx!.currentTime + 0.03;
    sources.forEach((s) => s.start(startedAt, offset));
  }
  const silence = () =>
    sources.forEach((s) => {
      try {
        s.stop();
      } catch {
        // was not started
      }
    });

  function draw() {
    if (over) return;
    master.gain.setTargetAtTime(Math.sqrt(volumeNow()), ctx!.currentTime, 0.02);
    const t = time();
    options.onTime?.(t, length);
    if (t >= length) {
      if (!options.loop) return finish();
      silence();
      offset = 0;
      begin();
    }
    frame = requestAnimationFrame(draw);
  }

  function finish() {
    if (over) return;
    over = true;
    cancelAnimationFrame(frame);
    master.gain.setTargetAtTime(0, ctx!.currentTime, 0.01);
    window.setTimeout(() => {
      silence();
      master.disconnect();
    }, 80);
    duck(false);
    options.onEnd?.();
  }

  takeTurn(finish);
  duck(true);
  Promise.all(urls.map((u) => load(ctx, u))).then(
    (all) => {
      if (over) return;
      buffers = all;
      length = Math.max(...all.map((b) => b.duration));
      master.gain.value = Math.sqrt(volumeNow());
      begin();
      options.onStart?.(length);
      draw();
    },
    () => {
      if (over) return;
      finish();
      options.onError?.('The sound could not be loaded.');
    },
  );

  return {
    select(i) {
      selected = i;
      gains.forEach((g, k) => g.gain.setTargetAtTime(k === selected ? 1 : 0, ctx.currentTime, 0.008));
    },
    seek(seconds) {
      offset = Math.max(0, Math.min(seconds, length || seconds));
      if (startedAt < 0) return;
      silence();
      begin();
    },
    stop: finish,
    get time() {
      return time();
    },
    get length() {
      return length;
    },
  };
}

// Leaving the page (view transitions keep the script alive) ends the sound.
document.addEventListener('astro:before-swap', () => takeTurn(() => {}));
