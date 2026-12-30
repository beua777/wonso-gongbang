// 설정(화면·플레이·소리). 이 브라우저의 localStorage 에 저장하고, 로그인하면 계정에도 올려 다른 기기에서 이어진다(sync.ts).
// 값 하나하나가 아니라 '설정 묶음 + 마지막으로 바꾼 시각'을 저장해서, 두 기기에서 다르게 바꿔도 나중에 바꾼 쪽이 이긴다.
import { useSyncExternalStore } from "react";
import { DEFAULT_PREFS, type Prefs, type PrefsRecord, cleanPrefs, parsePrefsRecord } from "./prefs-core";

export { DEFAULT_PREFS, cleanPrefs, parsePrefsRecord };
export type { Prefs, PrefsRecord, Theme } from "./prefs-core";

const KEY = "wonso-gongbang:prefs";

function load(): PrefsRecord {
  try {
    const rec = parsePrefsRecord(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    if (rec) return rec;
  } catch {
    /* 저장값이 깨졌으면 기본값 */
  }
  return { t: 0, v: DEFAULT_PREFS };
}

let rec: PrefsRecord = load();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const getPrefs = () => rec.v;
export const getPrefsRecord = () => rec;

const dark = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;

/** 화면에 설정을 적용한다: 어두운 화면, 애니메이션 줄이기. */
export function applyPrefs(p: Prefs = rec.v) {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  const isDark = p.theme === "dark" || (p.theme === "system" && !!dark?.matches);
  el.dataset.theme = isDark ? "dark" : "light";
  if (p.reduceMotion) el.dataset.motion = "reduce";
  else delete el.dataset.motion;
}

dark?.addEventListener?.("change", () => applyPrefs());

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(rec));
  } catch {
    /* 저장 공간이 없으면 이번 탭에서만 유지 */
  }
}

/** 사람이 설정을 바꿨을 때: 바꾼 시각을 지금으로 적는다. */
export function setPrefs(patch: Partial<Prefs>) {
  const v = cleanPrefs({ ...rec.v, ...patch });
  rec = { t: Math.max(Date.now(), rec.t + 1), v };
  save();
  applyPrefs(v);
  emit();
}

export function resetPrefs() {
  rec = { t: Math.max(Date.now(), rec.t + 1), v: DEFAULT_PREFS };
  save();
  applyPrefs(DEFAULT_PREFS);
  emit();
}

/** 계정에서 가져온 설정: 이 기기보다 나중에 바꾼 것일 때만 따른다. 바뀌었으면 true. */
export function adoptPrefs(remote: PrefsRecord | null | undefined): boolean {
  if (!remote || remote.t <= rec.t) return false;
  rec = remote;
  save();
  applyPrefs(rec.v);
  emit();
  return true;
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    () => rec.v,
    () => rec.v,
  );
}

export function onPrefsChange(f: () => void) {
  subs.add(f);
  return () => void subs.delete(f);
}

applyPrefs();
