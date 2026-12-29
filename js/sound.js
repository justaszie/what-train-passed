// Small synthesised sounds, so there are no audio files to load.
const Sound = {
  muted: false,
  ctx: null,

  // Browsers only allow audio after a click or key press, so this is called from one.
  wake() {
    if (this.muted) return;
    try {
      this.ctx ??= new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === "suspended") this.ctx.resume();
    } catch { this.ctx = null; }
  },

  tone(freq, start, length, { type = "sawtooth", gain = 0.08, cutoff = 1400 } = {}) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + start;
    const osc = this.ctx.createOscillator(), low = this.ctx.createBiquadFilter(), amp = this.ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    low.type = "lowpass"; low.frequency.value = cutoff;
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain, t + 0.02);
    amp.gain.setValueAtTime(gain, t + length * 0.7);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(low).connect(amp).connect(this.ctx.destination);
    osc.start(t); osc.stop(t + length + 0.05);
  },

  // Two-tone horn
  right(streak = 0) {
    const lift = 1 + Math.min(streak, 8) * 0.03;
    for (const [f, s] of [[370, 0], [466, 0], [311, 0.17], [392, 0.17]]) this.tone(f * lift, s, s ? 0.34 : 0.17);
  },
  // Buffers
  wrong() {
    this.tone(82, 0, 0.22, { type: "square", gain: 0.12, cutoff: 260 });
    this.tone(61, 0.09, 0.3, { type: "square", gain: 0.1, cutoff: 200 });
  },
  // Wheels over a rail joint: clickety-clack
  joint() {
    this.tone(170, 0, 0.035, { type: "square", gain: 0.05, cutoff: 700 });
    this.tone(140, 0.1, 0.035, { type: "square", gain: 0.05, cutoff: 600 });
  },
  arrive() {
    [311, 392, 466, 622].forEach((f, i) => this.tone(f, i * 0.09, 0.7 - i * 0.09, { gain: 0.05 }));
  },
};
