import motorWav from "./motor-loop.wav";

// A recorded motor supplies the body of the sound. The gear whine follows shaft speed.
export class EngineAudio {
  constructor(context, bus) {
    this.context = context;
    this.voices = [];
    this.ready = context
      .decodeAudioData(motorWav.slice().buffer)
      .then((buffer) => {
        for (let seat = 0; seat < 6; seat++) {
          const sample = context.createBufferSource(),
            gain = context.createGain();
          const filter = context.createBiquadFilter(),
            pan = context.createStereoPanner();
          const shaft = context.createOscillator(),
            shaftGain = context.createGain();
          sample.buffer = buffer;
          sample.loop = true;
          filter.type = "lowpass";
          filter.Q.value = 0.6;
          gain.gain.value = shaftGain.gain.value = 0;
          shaft.type = "sine";
          sample.connect(filter).connect(gain).connect(pan);
          shaft.connect(shaftGain).connect(pan);
          pan.connect(bus);
          sample.start(0, (seat * 0.613) % buffer.duration);
          shaft.start();
          this.voices.push({ sample, gain, filter, pan, shaft, shaftGain });
        }
      });
  }
  update(bots, focus, camera) {
    const t = this.context.currentTime;
    this.voices.forEach((v, i) => {
      const b = bots[i];
      if (!b || (!b.live && !b.pedal)) {
        v.gain.gain.setTargetAtTime(0, t, 0.055);
        v.shaftGain.gain.setTargetAtTime(0, t, 0.055);
        return;
      }
      const load = b.pedal,
        rpm = b.rpm,
        stall = b.stall || 0, // [ТЗ3 BUG-06] нагрузка привода в упоре
        shift = b.shift > 0;
      const weight = b.stats.mass;
      const velocity = b.body.linvel();
      const speed = Math.hypot(velocity.x, velocity.z);
      const dx = b.rig.position.x - (focus?.rig.position.x || 0),
        dz = b.rig.position.z - (focus?.rig.position.z || 0);
      const distance = Math.hypot(dx, dz);
      const volume = b === focus ? 0.85 : 0.36 / (1 + 0.13 * distance);
      const stereo = camera
        ? dx * camera.matrixWorld.elements[0] +
          dz * camera.matrixWorld.elements[2]
        : dx;
      v.pan.pan.setTargetAtTime(
        Math.max(-0.88, Math.min(0.88, stereo * 0.18)),
        t,
        0.09,
      );
      v.sample.playbackRate.setTargetAtTime(
        (0.42 + 1.28 * rpm) * (1.12 - weight * 0.075),
        t,
        0.05,
      );
      v.filter.frequency.setTargetAtTime(
        (580 + rpm * 2900 + load * 1400) * (1 - 0.45 * stall), // глухой низкий гул под нагрузкой
        t,
        0.065,
      );
      v.gain.gain.setTargetAtTime(
        volume * (0.14 + 0.48 * load + 0.23 * rpm + 0.3 * stall) * (shift ? 0.56 : 1),
        t,
        0.035,
      );
      v.shaft.frequency.setTargetAtTime(
        (135 + rpm * 970 + speed * 8) * (1.08 - weight * 0.05),
        t,
        0.045,
      );
      v.shaftGain.gain.setTargetAtTime(
        volume * rpm * (0.011 + load * 0.036 + stall * 0.05),
        t,
        stall > 0 ? 0.04 : 0.07,
      );
    });
  }
}
