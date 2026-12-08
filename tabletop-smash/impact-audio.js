import audio from "./iron-hits.wav";
import cues from "./iron-cues.json";

export class ImpactAudio {
  constructor(context, bus) {
    this.context = context;
    this.bus = bus;
    this.previous = [-1, -1, -1];
    this.ready = context
      .decodeAudioData(audio.slice().buffer)
      .then((buffer) => (this.buffer = buffer));
  }
  play(index, at, gain, rate, pan, limit = Infinity) {
    const c = this.context,
      [offset, length] = cues[index];
    const source = c.createBufferSource(),
      envelope = c.createGain(),
      stereo = c.createStereoPanner();
    source.buffer = this.buffer;
    source.playbackRate.value = rate;
    const duration = Math.min(length / rate, limit);
    stereo.pan.value = Math.max(-1, Math.min(1, pan));
    envelope.gain.setValueAtTime(gain, at);
    envelope.gain.setValueAtTime(gain, at + duration * 0.76);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    source.connect(envelope).connect(stereo).connect(this.bus);
    source.onended = () => {
      source.disconnect();
      envelope.disconnect();
      stereo.disconnect();
    };
    source.start(at, offset);
    source.stop(at + duration);
  }
  strike(kind, power, mass, pan) {
    if (!this.buffer) return false;
    const tier = power < 0.78 ? 0 : power < 1.85 ? 1 : 2;
    const pick = (this.previous[tier] + 1 + Math.floor(Math.random() * 2)) % 3;
    this.previous[tier] = pick;
    const t = this.context.currentTime;
    const amplitude = Math.min(1.85, 0.3 + power * 0.6);
    const pitch = (1.08 - 0.07 * (mass || 1.5)) * (0.93 + 0.14 * Math.random());
    this.play(3 * tier + pick, t, amplitude, pitch, pan);
    if (tier === 2)
      this.play(
        3 + pick,
        t + 0.013,
        amplitude * 0.46,
        pitch * 1.12,
        pan * 0.85,
      );
    if (kind === "cut" || kind === "break")
      this.play(
        kind === "cut" ? 9 : 10,
        t + 0.045,
        amplitude * 0.35,
        0.92 + Math.random() * 0.15,
        pan,
        0.38,
      );
    return true;
  }
}
