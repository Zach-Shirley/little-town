// Small synthesized sound set. No files; everything is made with WebAudio.
let ctx = null, master = null, muted = false;
export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.5; }
export function isMuted() { return muted; }
function ac() {
  if (!ctx) {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return null;
    ctx = new A(); master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function tone(freq, dur, type = 'sine', vol = 0.2, delay = 0, slide = 0) {
  if (muted) return; const c = ac(); if (!c) return;
  const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, vol = 0.15, delay = 0, freq = 800) {
  if (muted) return; const c = ac(); if (!c) return;
  const t = c.currentTime + delay, n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol;
  src.buffer = buf; src.connect(f); f.connect(g); g.connect(master); src.start(t);
}
export const sfx = {
  click() { tone(660, 0.05, 'triangle', 0.08); },
  build() { noise(0.12, 0.18, 0, 600); tone(180, 0.12, 'square', 0.06, 0, 0.6); },
  road() { noise(0.08, 0.12, 0, 1200); },
  zone() { tone(520, 0.06, 'sine', 0.08); tone(780, 0.08, 'sine', 0.06, 0.05); },
  bulldoze() { noise(0.25, 0.25, 0, 400); },
  error() { tone(200, 0.15, 'sawtooth', 0.06, 0, 0.7); },
  coin() { tone(988, 0.08, 'square', 0.05); tone(1319, 0.15, 'square', 0.05, 0.07); },
  milestone() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.12, i * 0.11)); },
  ach() { [880, 1175, 1568].forEach((f, i) => tone(f, 0.2, 'sine', 0.09, i * 0.07)); },
  alert() { tone(330, 0.2, 'triangle', 0.1); tone(262, 0.3, 'triangle', 0.1, 0.18); },
  land() { [392, 523, 659].forEach((f, i) => tone(f, 0.25, 'triangle', 0.1, i * 0.09)); },
};
export function unlockAudio() { ac(); }
