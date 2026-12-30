// 계정에 저장하는 진행 상황. 화면(브라우저)과 서버가 같은 규칙으로 합치도록 한 곳에 둔다. 다른 모듈은 가져오지 않는다.
//
// 두 기기가 따로 진행해도 하나로 합쳐지게, 목록은 '더하기만' 한다(합집합). 지우는 일은 두 가지뿐이다:
//  - 새 게임: epoch 가 1 오른다. 낮은 epoch 로 온 기록은 합치지 않고 버린다(다른 기기가 옛 기록을 되살리지 못하게).
//  - 가상 물질이 실제 물질로 확인돼 도감에서 바뀐 것: dropped 에 적어 두고, 그 번호는 다시 들어와도 빼 둔다.

import { type PrefsRecord, parsePrefsRecord } from "./prefs-core";

/** 첫 실행 튜토리얼 진행: 몇 번째 단계인지, 끝냈는지(건너뛰기 포함). 나중에 바꾼 쪽이 이긴다. */
export type Tutorial = { step: number; done: boolean; t: number };

export type Progress = {
  epoch: number;
  unlocked: string[];
  completed: string[];
  discovered: string[];
  seen: string[];
  /** 도전과제 id → 지금까지 펼친 힌트 단계 수 */
  hints: Record<string, number>;
  /** 도감에서 다른 물질로 바뀌어 더는 쓰지 않는 번호(가상 물질 v:… 가 실제 물질로 확인된 것) */
  dropped: string[];
  /** 책갈피: 물질 번호 → 바꾼 시각(ms). 양수면 저장함, 음수면 뺌(두 기기에서 따로 바꿔도 나중에 바꾼 쪽이 이김) */
  bm: Record<string, number>;
  tut: Tutorial | null;
  prefs: PrefsRecord | null;
};

export const LIMITS = { discovered: 120_000, list: 10_000, hints: 2_000, hintStep: 9, bookmarks: 6_000, tutorialStep: 20 };
const ID = /^[A-Za-z0-9:_.\-]{1,300}$/;

export const emptyProgress = (epoch = 0): Progress => ({ epoch, unlocked: [], completed: [], discovered: [], seen: [], hints: {}, dropped: [], bm: {}, tut: null, prefs: null });

/** 번호 목록: 모양이 다른 항목(글자 규칙에 안 맞는 것)은 건너뛰고, 목록이 아니거나 너무 길면 null. */
function idList(v: unknown, max: number): string[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max) return null;
  const out: string[] = [];
  const have = new Set<string>();
  for (const x of v) {
    if (typeof x !== "string" || !ID.test(x) || have.has(x)) continue;
    have.add(x);
    out.push(x);
  }
  return out;
}

/** 믿을 수 없는 입력(서버가 받은 본문, 서버가 준 응답)을 검사해 진행 상황으로 만든다. 모양이 맞지 않거나 너무 크면 null. */
export function parseProgress(v: unknown): Progress | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const epoch = o.epoch === undefined ? 0 : Number(o.epoch);
  const unlocked = idList(o.unlocked, LIMITS.list);
  const completed = idList(o.completed, LIMITS.list);
  const discovered = idList(o.discovered, LIMITS.discovered);
  const seen = idList(o.seen, LIMITS.list);
  const dropped = idList(o.dropped, LIMITS.list);
  if (!Number.isInteger(epoch) || epoch < 0 || epoch > 1e9 || !unlocked || !completed || !discovered || !seen || !dropped) return null;
  const hints: Record<string, number> = {};
  const h = o.hints;
  if (h !== undefined) {
    if (!h || typeof h !== "object" || Array.isArray(h)) return null;
    const entries = Object.entries(h as Record<string, unknown>);
    if (entries.length > LIMITS.hints) return null;
    for (const [k, n] of entries) {
      if (!ID.test(k)) continue;
      const m = Math.floor(Number(n));
      if (m > 0) hints[k] = Math.min(LIMITS.hintStep, m);
    }
  }
  const bm = parseBookmarks(o.bm);
  if (!bm) return null;
  const tut = parseTutorial(o.tut);
  const prefs = o.prefs === undefined || o.prefs === null ? null : parsePrefsRecord(o.prefs);
  const gone = new Set(dropped);
  return { epoch, unlocked, completed, discovered: gone.size ? discovered.filter((id) => !gone.has(id)) : discovered, seen, hints, dropped, bm, tut, prefs };
}

/** 책갈피: 모양이 다른 항목은 건너뛰고, 객체가 아니거나 너무 많으면 null. */
function parseBookmarks(v: unknown): Record<string, number> | null {
  if (v === undefined || v === null) return {};
  if (typeof v !== "object" || Array.isArray(v)) return null;
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length > LIMITS.bookmarks) return null;
  const out: Record<string, number> = {};
  for (const [k, n] of entries) {
    const t = Math.trunc(Number(n));
    if (!ID.test(k) || !Number.isFinite(t) || t === 0 || Math.abs(t) > 4e12) continue;
    out[k] = t;
  }
  return out;
}

export function parseTutorial(v: unknown): Tutorial | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const step = Math.trunc(Number(o.step));
  const t = Math.trunc(Number(o.t));
  if (!Number.isFinite(step) || !Number.isFinite(t) || t < 0 || t > 4e12) return null;
  return { step: Math.max(0, Math.min(LIMITS.tutorialStep, step)), done: o.done === true, t };
}

/** 책갈피 두 벌을 합친다: 항목마다 나중에 바꾼(절댓값이 큰) 쪽을 따른다. 뺀 기록(음수)은 계정에 남아 다른 기기에서 되살아나지 않게 한다. */
export function mergeBookmarks(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = { ...a };
  for (const [k, n] of Object.entries(b)) if (!(k in out) || Math.abs(n) > Math.abs(out[k])) out[k] = n;
  const keys = Object.keys(out);
  if (keys.length <= LIMITS.bookmarks) return out;
  // 너무 많으면 오래된 '뺀 기록'부터 잊는다
  const gone = keys.filter((k) => out[k] < 0).sort((x, y) => Math.abs(out[x]) - Math.abs(out[y]));
  for (const k of gone) {
    delete out[k];
    if (Object.keys(out).length <= LIMITS.bookmarks) break;
  }
  return out;
}

/** 지금 저장돼 있는 책갈피 번호들(양수인 것). */
export const bookmarkIds = (bm: Record<string, number>) => Object.keys(bm).filter((k) => bm[k] > 0);

/** first 의 순서를 기준으로, then 에만 있는 것을 뒤에 붙인다. */
export function unionList(first: string[], then: string[]): string[] {
  const have = new Set(first);
  const out = first.slice();
  for (const x of then) {
    if (!have.has(x)) {
      have.add(x);
      out.push(x);
    }
  }
  return out;
}

/** base(서버 쪽) 순서를 기준으로 합친다. epoch 는 둘 중 큰 쪽. dropped 에 있는 번호는 도감에서 뺀다. */
export function unionProgress(base: Progress, other: Progress): Progress {
  const hints: Record<string, number> = { ...base.hints };
  for (const [k, n] of Object.entries(other.hints)) hints[k] = Math.max(hints[k] ?? 0, n);
  const dropped = unionList(base.dropped, other.dropped);
  const gone = new Set(dropped);
  return {
    epoch: Math.max(base.epoch, other.epoch),
    unlocked: unionList(base.unlocked, other.unlocked),
    completed: unionList(base.completed, other.completed),
    discovered: unionList(base.discovered, other.discovered).filter((id) => !gone.has(id)),
    seen: unionList(base.seen, other.seen),
    hints,
    dropped,
    bm: mergeBookmarks(base.bm, other.bm),
    tut: laterOf(base.tut, other.tut),
    prefs: laterOf(base.prefs, other.prefs),
  };
}

/** 바꾼 시각(t)이 더 늦은 쪽. 같으면 앞쪽(서버 쪽). */
function laterOf<T extends { t: number }>(a: T | null, b: T | null): T | null {
  if (!a) return b;
  if (!b) return a;
  return b.t > a.t ? b : a;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 같은 진행 상황인지 빠르게 비교하려는 지문. 목록의 순서는 보지 않는다(기기마다 발견한 순서가 달라도 같은 내용이면 같은 지문).
 * 항목마다 해시를 만들어 더하고 섞어 더한 값 두 개와 개수를 쓴다.
 */
export function fingerprint(p: Progress): string {
  const part = (list: string[]) => {
    let sum = 0;
    let mix = 0;
    for (const x of list) {
      const h = hash(x);
      sum = (sum + h) >>> 0;
      mix = (mix + Math.imul(h ^ (h >>> 15), 0x9e3779b1)) >>> 0;
    }
    return `${list.length}.${sum.toString(36)}.${mix.toString(36)}`;
  };
  let hints = 0;
  for (const [k, n] of Object.entries(p.hints)) hints = (hints + hash(`${k}=${n}`)) >>> 0;
  let bm = 0;
  for (const [k, n] of Object.entries(p.bm)) bm = (bm + hash(`${k}=${n}`)) >>> 0;
  const tut = p.tut ? `${p.tut.step}.${p.tut.done ? 1 : 0}.${p.tut.t}` : "-";
  const prefs = p.prefs ? `${p.prefs.t}.${hash(JSON.stringify(p.prefs.v)).toString(36)}` : "-";
  return [p.epoch, part(p.unlocked), part(p.completed), part(p.discovered), part(p.seen), part(p.dropped), hints.toString(36), Object.keys(p.bm).length + "." + bm.toString(36), tut, prefs].join("|");
}
