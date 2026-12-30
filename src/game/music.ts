// 잔잔한 배경음악: 파일 없이 브라우저가 느린 화음과 가끔 울리는 음을 만들어 낸다.
// 브라우저 규칙상 화면을 한 번 누른 뒤에 시작하고, 음소거·설정·볼륨을 따른다.
import { getPrefs, onPrefsChange } from "./prefs";

const CHORDS = [
  [220.0, 261.63, 329.63, 392.0], // Am7
  [174.61, 220.0, 261.63, 329.63], // Fmaj7
  [130.81, 196.0, 261.63, 329.63], // C
  [196.0, 246.94, 293.66, 392.0], // G
];
const PENTA = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
const BAR = 8;

let ac: AudioContext | null = null;
let master: GainNode | null = null;
let timer: number | undefined;
let step = 0;
let started = false;

function level() {
  const p = getPrefs();
  return p.bgm && !p.muted ? (p.volume / 100) * 0.09 : 0;
}

function note(f: number, at: number, len: number, peak: number, type: OscillatorType = "sine") {
  if (!ac || !master) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(peak, at + len * 0.4);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(master);
  o.start(at);
  o.stop(at + len + 0.05);
}

function bar() {
  if (!ac || !master) return;
  const t = ac.currentTime + 0.05;
  const chord = CHORDS[step % CHORDS.length];
  chord.forEach((f, i) => note(f, t + i * 0.12, BAR + 1.5, 0.35));
  note(chord[0] / 2, t, BAR, 0.4);
  const n = 3 + (step % 2);
  for (let i = 0; i < n; i++) note(PENTA[Math.floor(Math.random() * PENTA.length)], t + 1 + i * (BAR / n) + Math.random() * 0.8, 3, 0.12, "triangle");
  step++;
}

function sync() {
  const lv = level();
  if (lv > 0 && started) {
    if (!ac) {
      const AC = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
      if (!AC) return;
      try { ac = new AC(); } catch { return; }
      master = ac.createGain();
      master.gain.value = 0;
      master.connect(ac.destination);
    }
    if (ac.state === "suspended") void ac.resume();
    master!.gain.setTargetAtTime(lv, ac.currentTime, 0.8);
    if (timer === undefined) { bar(); timer = window.setInterval(bar, BAR * 1000); }
  } else if (ac && master) {
    master.gain.setTargetAtTime(0, ac.currentTime, 0.4);
    if (timer !== undefined) { clearInterval(timer); timer = undefined; }
  }
}

export function startMusic() {
  if (typeof window === "undefined") return;
  const go = () => { started = true; sync(); window.removeEventListener("pointerdown", go); window.removeEventListener("keydown", go); };
  window.addEventListener("pointerdown", go);
  window.addEventListener("keydown", go);
  onPrefsChange(sync);
  document.addEventListener("visibilitychange", () => {
    if (!ac) return;
    if (document.hidden) void ac.suspend();
    else if (level() > 0) void ac.resume();
  });
}
