// 서버에 등록된 가상 물질 목록(모든 사람이 같은 목록을 본다). 구성 키(C1H4)마다 이름과 만든 사람이 하나씩 있다.
// 엔진은 이 목록에서 이름과 만든 사람만 가져다 붙이고, 구조는 원자 구성에서 그대로 다시 만든다.
import { useSyncExternalStore } from "react";
import { accessToken, onUserChange } from "./account";

export type Shared = { key: string; name: string; creator: string; formula: string; at: string };
export type Done = { ok: true } | { ok: false; error: string; code?: string };
/** 내가 등록한 가상 물질이 실제 물질과 같아져 등록이 해제됐다는 알림(서버에 남아 있다가 '확인'하면 지워진다). */
export type ServerNote = { id: number; key: string; name: string; creator: string; formula: string; at: string };

const REG = new Map<string, Shared>();
const MINE = new Set<string>();
let NOTES: ServerNote[] = [];
let version = 0;
let status: "idle" | "loading" | "ok" | "fail" = "idle";
const listeners = new Set<() => void>();
const bump = () => {
  version++;
  listeners.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

export const sharedOf = (key: string | undefined) => (key ? REG.get(key) : undefined);
export const isMine = (key: string) => MINE.has(key);
export const sharedRows = () => [...REG.values()];
export const serverNotes = () => NOTES;
/** 목록이 바뀌면 화면을 다시 그리게 하는 값. */
export const useSharedVersion = () => useSyncExternalStore(subscribe, () => version, () => 0);
/** 목록을 불러온 상태: idle(아직) · loading · ok · fail. */
export const useSharedStatus = () => useSyncExternalStore(subscribe, () => status, () => "idle" as typeof status);

const FAIL = "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.";

const TEXT = /^[\p{L}\p{N} ·\-_'’.,()+]+$/u;
/** 서버와 같은 규칙: 글자(한글·영문·숫자)와 몇 가지 기호만, 글자가 하나는 있어야 한다. 맞지 않으면 null. */
export function cleanText(v: string, min: number, max: number): string | null {
  const s = v.normalize("NFC").replace(/\s+/g, " ").trim();
  return s.length >= min && s.length <= max && TEXT.test(s) && /\p{L}/u.test(s) ? s : null;
}

async function call(path: string, method: string, body?: unknown, auth = true) {
  const token = auth ? await accessToken() : null;
  const r = await fetch(path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await r.json().catch(() => ({}))) as { error?: string; code?: string; row?: Shared; rows?: Shared[]; keys?: string[]; notes?: ServerNote[] };
  return { ok: r.ok, status: r.status, data };
}

let loading: Promise<void> | null = null;
export function loadShared(): Promise<void> {
  loading ??= (async () => {
    if (status !== "ok") { status = "loading"; bump(); }
    try {
      const { ok, data } = await call("/api/virtual", "GET", undefined, false);
      if (!ok || !Array.isArray(data.rows)) throw new Error("bad list");
      REG.clear();
      for (const r of data.rows) REG.set(r.key, r);
      status = "ok";
    } catch {
      if (status !== "ok") status = "fail"; /* 목록을 못 불러와도 게임은 그대로 돌아간다 */
    }
    bump();
  })().finally(() => {
    loading = null;
  });
  return loading;
}

async function loadMine() {
  try {
    const { ok, data } = await call("/api/virtual/mine", "GET");
    MINE.clear();
    if (ok) for (const k of data.keys ?? []) MINE.add(k);
    bump();
  } catch {
    /* 내가 등록한 목록을 못 불러오면 고치기 버튼만 안 보인다 */
  }
}

async function loadNotes() {
  try {
    const { ok, data } = await call("/api/notice", "GET");
    if (ok && Array.isArray(data.notes)) {
      NOTES = data.notes;
      bump();
    }
  } catch {
    /* 알림을 못 불러와도 게임은 그대로 돌아간다 */
  }
}

/** 알림을 확인했다고 알린다. 화면에서는 바로 치우고, 서버에서 못 지우면 다음에 다시 보인다. */
export async function dismissNotes(ids: number[]) {
  NOTES = NOTES.filter((n) => !ids.includes(n.id));
  bump();
  if (!ids.length) return;
  try {
    await call("/api/notice/read", "POST", { ids });
  } catch {
    /* 지우지 못하면 다음에 다시 보인다 */
  }
}

let started = false;
/** 화면이 뜰 때 한 번: 목록을 불러오고, 로그인·로그아웃에 맞춰 '내가 등록한 것'을 갱신한다. */
export function startShared(user: { id: string } | null) {
  // 알림은 목록을 불러온 뒤에 가져온다: 목록을 불러올 때 서버가 실제 물질과 같아진 등록을 먼저 정리하기 때문이다.
  void loadShared().then(() => user && loadNotes());
  if (user) void loadMine();
  if (started) return;
  started = true;
  onUserChange((u) => {
    if (u) { void loadMine(); void loadNotes(); }
    else { MINE.clear(); NOTES = []; bump(); }
  });
}

export async function registerShared(key: string, name: string, creator: string): Promise<Done> {
  try {
    const { ok, status, data } = await call("/api/virtual", "POST", { key, name, creator });
    if (ok && data.row) {
      REG.set(data.row.key, data.row);
      MINE.add(data.row.key);
      bump();
      return { ok: true };
    }
    if (status === 409 && data.code === "key") {
      if (data.row) REG.set(data.row.key, data.row);
      else void loadShared();
      bump();
    }
    return { ok: false, error: data.error ?? "등록하지 못했어요. 잠시 뒤 다시 시도해 주세요.", code: data.code };
  } catch {
    return { ok: false, error: FAIL };
  }
}

export async function updateShared(key: string, name: string, creator: string): Promise<Done> {
  try {
    const { ok, data } = await call(`/api/virtual/${encodeURIComponent(key)}`, "PATCH", { name, creator });
    if (ok && data.row) {
      REG.set(data.row.key, data.row);
      bump();
      return { ok: true };
    }
    return { ok: false, error: data.error ?? "고치지 못했어요. 잠시 뒤 다시 시도해 주세요.", code: data.code };
  } catch {
    return { ok: false, error: FAIL };
  }
}

export async function removeShared(key: string): Promise<Done> {
  try {
    const { ok, data } = await call(`/api/virtual/${encodeURIComponent(key)}`, "DELETE");
    if (ok) {
      REG.delete(key);
      MINE.delete(key);
      bump();
      return { ok: true };
    }
    return { ok: false, error: data.error ?? "등록을 취소하지 못했어요. 잠시 뒤 다시 시도해 주세요." };
  } catch {
    return { ok: false, error: FAIL };
  }
}
