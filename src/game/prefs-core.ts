// 설정의 모양과 검사(순수한 부분). 화면(prefs.ts)과 서버(진행 상황 저장)가 같은 규칙으로 읽도록 따로 둔다. 브라우저 기능을 쓰지 않는다.

export type Theme = "light" | "dark" | "system";

export type Prefs = {
  theme: Theme;
  reduceMotion: boolean;
  /** 합성 연출을 건너뛰고 바로 결과창을 연다 */
  autoSkip: boolean;
  /** 결과창을 몇 초 뒤에 저절로 닫는다(닫을 때 결과 물질은 작업대에 놓인다) */
  autoClose: boolean;
  /** 만든 물질을 묻지 않고 바로 작업대에 둔다(끄면 결과창에서 고른다) */
  autoKeep: boolean;
  /** 도전과제 카드의 '힌트 보기' 버튼 */
  hints: boolean;
  /** 가상 물질이 안 만들어질 때 어떤 조건이 모자란지 짐작할 단서 */
  virtualHints: boolean;
  /** 작업대 '비우기' 전에 한 번 더 묻는다 */
  confirmClear: boolean;
  muted: boolean;
  sfx: boolean;
  bgm: boolean;
  /** 0~100 */
  volume: number;
};

export const DEFAULT_PREFS: Prefs = {
  theme: "system",
  reduceMotion: false,
  autoSkip: false,
  autoClose: false,
  autoKeep: true,
  hints: true,
  virtualHints: false,
  confirmClear: true,
  muted: false,
  sfx: true,
  bgm: true,
  volume: 60,
};

export type PrefsRecord = { t: number; v: Prefs };

const THEMES: Theme[] = ["light", "dark", "system"];

/** 모양이 다른 값은 기본값으로 되돌려 읽는다(저장값이 깨졌거나 다른 버전이 써도 화면이 멈추지 않게). */
export function cleanPrefs(raw: unknown): Prefs {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const bool = (k: keyof Prefs) => (typeof o[k] === "boolean" ? (o[k] as boolean) : (DEFAULT_PREFS[k] as boolean));
  const vol = Number(o.volume);
  return {
    theme: THEMES.includes(o.theme as Theme) ? (o.theme as Theme) : DEFAULT_PREFS.theme,
    reduceMotion: bool("reduceMotion"),
    autoSkip: bool("autoSkip"),
    autoClose: bool("autoClose"),
    autoKeep: bool("autoKeep"),
    hints: bool("hints"),
    virtualHints: bool("virtualHints"),
    confirmClear: bool("confirmClear"),
    muted: bool("muted"),
    sfx: bool("sfx"),
    bgm: bool("bgm"),
    volume: Number.isFinite(vol) ? Math.max(0, Math.min(100, Math.round(vol))) : DEFAULT_PREFS.volume,
  };
}

export function parsePrefsRecord(raw: unknown): PrefsRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const t = Number(o.t);
  if (!Number.isFinite(t) || t < 0 || t > 4e12) return null;
  return { t: Math.floor(t), v: cleanPrefs(o.v) };
}
