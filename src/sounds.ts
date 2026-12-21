// Synthesizes subtle short PCM cues via $metrix.audio.createSound without
// shipping external audio files.

const SAMPLE_RATE = 24_000;

function synthEnvelope(
  durationMs: number,
  releaseMs: number,
  gain: number,
  sampleAt: (index: number, count: number) => number,
): Float32Array {
  const count = Math.max(1, Math.floor((SAMPLE_RATE * durationMs) / 1_000));
  const samples = new Float32Array(count);
  const attack = Math.min(count / 4, Math.floor(SAMPLE_RATE * 0.008));
  const release = Math.min(count / 2, Math.floor((SAMPLE_RATE * releaseMs) / 1_000));

  for (let i = 0; i < count; i++) {
    let env = 1;
    if (i < attack) env = i / Math.max(1, attack);
    else if (i > count - release) env = (count - i) / Math.max(1, release);
    samples[i] = sampleAt(i, count) * env * gain;
  }
  return samples;
}

function synthSweep(f0: number, f1: number, durationMs: number, gain: number): Float32Array {
  let phase = 0;
  return synthEnvelope(durationMs, 20, gain, (i, count) => {
    const freq = f0 + (f1 - f0) * (i / count);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    return Math.sin(phase);
  });
}

function synthChord(freqs: number[], durationMs: number, gain: number): Float32Array {
  const scale = 1 / Math.max(1, freqs.length);
  return synthEnvelope(durationMs, 30, gain, (i) => {
    let sum = 0;
    for (const freq of freqs) sum += Math.sin((2 * Math.PI * freq * i) / SAMPLE_RATE);
    return sum * scale;
  });
}

export type SoundKind = "start" | "success" | "error";

export class SoundEffects {
  private sounds = new Map<SoundKind, Promise<AudioSoundHandle | null>>();

  play(kind: SoundKind, enabled: boolean) {
    if (!enabled || !$metrix.audio?.createSound) return;
    let pending = this.sounds.get(kind);
    if (!pending) {
      const samples =
        kind === "start"
          ? synthSweep(587, 784, 55, 0.16)
          : kind === "success"
            ? synthChord([659, 880], 78, 0.18)
            : synthSweep(330, 233, 95, 0.18);
      pending = $metrix.audio
        .createSound({ samples, sampleRate: SAMPLE_RATE, channels: 1 })
        .catch(() => null);
      this.sounds.set(kind, pending);
    }
    void pending.then((handle) => handle?.play({ volume: 0.7 })).catch(() => {});
  }

  dispose() {
    const all = [...this.sounds.values()];
    this.sounds.clear();
    for (const pending of all) {
      void pending.then((handle) => handle?.close()).catch(() => {});
    }
  }
}
