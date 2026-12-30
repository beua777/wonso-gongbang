// 효과음. 소리 파일 없이 브라우저 오디오로 짧은 음을 만들어 낸다. 설정의 음소거·효과음·볼륨을 따른다.
import { getPrefs } from "./prefs";

export type Sfx = "tap" | "merge" | "discover" | "fail" | "open" | "done" | "close" | "mark" | "unmark" | "level" | "clear" | "select" | "error" | "reward" | "tab";

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (ctx) return ctx;
  const AC = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ??
    (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try {
    ctx = new AC();
  } catch {
    ctx = null;
  }
  return ctx;
}

type Note = { f: number; at: number; len: number; type?: OscillatorType; gain?: number; to?: number };

const SOUNDS: Record<Sfx, Note[]> = {
  tap: [{ f: 760, at: 0, len: 0.06, type: "triangle", gain: 0.5 }],
  open: [{ f: 520, at: 0, len: 0.07, type: "sine" }, { f: 700, at: 0.05, len: 0.08, type: "sine" }],
  merge: [{ f: 330, at: 0, len: 0.14, type: "triangle", to: 520 }, { f: 520, at: 0.12, len: 0.16, type: "triangle", to: 780 }],
  discover: [
    { f: 523, at: 0, len: 0.14, type: "sine" },
    { f: 659, at: 0.12, len: 0.14, type: "sine" },
    { f: 784, at: 0.24, len: 0.14, type: "sine" },
    { f: 1047, at: 0.36, len: 0.3, type: "sine", gain: 0.9 },
  ],
  fail: [{ f: 220, at: 0, len: 0.22, type: "sawtooth", gain: 0.35, to: 140 }],
  close: [{ f: 600, at: 0, len: 0.06, type: "sine", to: 420 }],
  tab: [{ f: 900, at: 0, len: 0.035, type: "square", gain: 0.25 }],
  select: [{ f: 620, at: 0, len: 0.05, type: "triangle", gain: 0.5 }, { f: 820, at: 0.05, len: 0.06, type: "triangle", gain: 0.5 }],
  mark: [{ f: 880, at: 0, len: 0.08, type: "sine" }, { f: 1175, at: 0.07, len: 0.14, type: "sine", gain: 0.8 }],
  unmark: [{ f: 700, at: 0, len: 0.08, type: "sine" }, { f: 520, at: 0.07, len: 0.12, type: "sine", gain: 0.6 }],
  clear: [{ f: 400, at: 0, len: 0.18, type: "sawtooth", gain: 0.2, to: 120 }, { f: 300, at: 0.05, len: 0.18, type: "triangle", gain: 0.3, to: 90 }],
  error: [{ f: 180, at: 0, len: 0.09, type: "square", gain: 0.3 }, { f: 150, at: 0.12, len: 0.12, type: "square", gain: 0.3 }],
  reward: [{ f: 659, at: 0, len: 0.1, type: "triangle" }, { f: 880, at: 0.09, len: 0.1, type: "triangle" }, { f: 1319, at: 0.18, len: 0.22, type: "triangle", gain: 0.9 }, { f: 1760, at: 0.2, len: 0.3, type: "sine", gain: 0.35 }],
  level: [
    { f: 392, at: 0, len: 0.12, type: "triangle" }, { f: 494, at: 0.1, len: 0.12, type: "triangle" }, { f: 587, at: 0.2, len: 0.12, type: "triangle" },
    { f: 784, at: 0.3, len: 0.2, type: "triangle", gain: 0.9 }, { f: 988, at: 0.45, len: 0.18, type: "triangle", gain: 0.9 }, { f: 1175, at: 0.6, len: 0.5, type: "sine", gain: 0.9 },
    { f: 392, at: 0.6, len: 0.5, type: "sine", gain: 0.4 },
  ],
  done: [{ f: 660, at: 0, len: 0.1, type: "sine" }, { f: 880, at: 0.09, len: 0.16, type: "sine" }],
};

/** 효과음 하나를 낸다. 음소거거나 효과음이 꺼져 있으면 아무것도 하지 않는다. 소리를 못 내는 브라우저에서도 오류를 내지 않는다. */
export function playSfx(kind: Sfx, force = false) {
  const p = getPrefs();
  if (!force && (p.muted || !p.sfx)) return;
  if (p.volume <= 0 || p.muted) return;
  const ac = context();
  if (!ac) return;
  try {
    if (ac.state === "suspended") void ac.resume();
    const master = ac.createGain();
    master.gain.value = (p.volume / 100) * 0.28;
    master.connect(ac.destination);
    const t0 = ac.currentTime + 0.01;
    for (const n of SOUNDS[kind]) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = n.type ?? "sine";
      o.frequency.setValueAtTime(n.f, t0 + n.at);
      if (n.to) o.frequency.linearRampToValueAtTime(n.to, t0 + n.at + n.len);
      const peak = n.gain ?? 0.7;
      g.gain.setValueAtTime(0.0001, t0 + n.at);
      g.gain.exponentialRampToValueAtTime(peak, t0 + n.at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.len);
      o.connect(g).connect(master);
      o.start(t0 + n.at);
      o.stop(t0 + n.at + n.len + 0.02);
    }
  } catch {
    /* 소리를 낼 수 없으면 조용히 넘어간다 */
  }
}
