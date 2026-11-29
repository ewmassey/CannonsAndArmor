// Tiny synthesized sound effects (no audio files). The AudioContext is created on the first
// user gesture so iOS Safari allows playback.

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let muted = false;

export function unlockAudio(): void {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume();
    return;
  }
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

export function setMuted(m: boolean): void {
  muted = m;
}

export function isMuted(): boolean {
  return muted;
}

function burst(opts: { dur: number; gain: number; freq: number; freqEnd: number; q?: number; delay?: number }): void {
  if (!ctx || !noise || muted) return;
  const t0 = ctx.currentTime + (opts.delay ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.Q.value = opts.q ?? 0.7;
  filt.frequency.setValueAtTime(opts.freq, t0);
  filt.frequency.exponentialRampToValueAtTime(Math.max(30, opts.freqEnd), t0 + opts.dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(opts.gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
  src.connect(filt).connect(g).connect(ctx.destination);
  src.start(t0, Math.random());
  src.stop(t0 + opts.dur + 0.05);
}

function tone(opts: { dur: number; gain: number; freq: number; freqEnd: number; type?: OscillatorType; delay?: number }): void {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + (opts.delay ?? 0);
  const o = ctx.createOscillator();
  o.type = opts.type ?? 'sine';
  o.frequency.setValueAtTime(opts.freq, t0);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), t0 + opts.dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(opts.gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + opts.dur + 0.05);
}

export const sfx = {
  cannon(): void {
    burst({ dur: 0.5, gain: 0.9, freq: 2400, freqEnd: 120 });
    tone({ dur: 0.35, gain: 0.6, freq: 140, freqEnd: 40, type: 'triangle' });
  },
  explosion(size: number): void {
    const s = Math.max(0.6, Math.min(1.6, size / 40));
    burst({ dur: 0.9 * s, gain: 1.0, freq: 1600, freqEnd: 60, q: 0.4 });
    tone({ dur: 0.7 * s, gain: 0.7, freq: 90, freqEnd: 28, type: 'sine' });
    burst({ dur: 1.4 * s, gain: 0.25, freq: 500, freqEnd: 40, delay: 0.15 });
  },
  thud(): void {
    tone({ dur: 0.25, gain: 0.5, freq: 110, freqEnd: 40, type: 'sine' });
    burst({ dur: 0.2, gain: 0.3, freq: 800, freqEnd: 100 });
  },
  chute(): void {
    burst({ dur: 0.6, gain: 0.25, freq: 3000, freqEnd: 600, q: 2 });
  },
  click(): void {
    tone({ dur: 0.05, gain: 0.15, freq: 1400, freqEnd: 900, type: 'square' });
  },
  radio(): void {
    burst({ dur: 0.12, gain: 0.12, freq: 4000, freqEnd: 2500, q: 4 });
    tone({ dur: 0.08, gain: 0.08, freq: 1200, freqEnd: 1200, type: 'square', delay: 0.02 });
  },
  ricochet(): void {
    tone({ dur: 0.35, gain: 0.25, freq: 2600, freqEnd: 900, type: 'triangle' });
    burst({ dur: 0.1, gain: 0.3, freq: 5000, freqEnd: 2000, q: 3 });
  },
  siren(): void {
    for (let k = 0; k < 3; k++) {
      tone({ dur: 0.45, gain: 0.12, freq: 520, freqEnd: 880, type: 'sawtooth', delay: k * 0.9 });
      tone({ dur: 0.45, gain: 0.12, freq: 880, freqEnd: 520, type: 'sawtooth', delay: k * 0.9 + 0.45 });
    }
  },
  jet(): void {
    burst({ dur: 2.2, gain: 0.5, freq: 400, freqEnd: 3000, q: 0.5 });
    burst({ dur: 1.4, gain: 0.35, freq: 3000, freqEnd: 300, q: 0.6, delay: 1.0 });
  },
  whistle(delay = 0): void {
    tone({ dur: 0.55, gain: 0.12, freq: 1800, freqEnd: 500, type: 'sine', delay });
  },
  shriek(): void {
    tone({ dur: 0.6, gain: 0.2, freq: 300, freqEnd: 4200, type: 'sawtooth' });
  },
  deepBoom(): void {
    tone({ dur: 1.6, gain: 0.9, freq: 70, freqEnd: 22, type: 'sine' });
    burst({ dur: 2.2, gain: 0.8, freq: 900, freqEnd: 40, q: 0.4 });
  },
  ping(): void {
    tone({ dur: 0.4, gain: 0.15, freq: 1320, freqEnd: 1300, type: 'sine' });
  },
  droneWhir(): void {
    tone({ dur: 0.15, gain: 0.04, freq: 220, freqEnd: 240, type: 'square' });
  },
  engine(): void {
    tone({ dur: 0.12, gain: 0.05, freq: 70, freqEnd: 60, type: 'sawtooth' });
  },
};
