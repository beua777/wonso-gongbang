// 로그인한 사람의 진행 상황(해금한 원소, 완료한 과제, 도감, 힌트)을 계정에 저장하고, 다른 기기에서 한 진행을 가져와 합친다.
// 로그인하지 않으면 아무것도 하지 않는다(진행은 이 브라우저에만 저장). 합치는 규칙은 progress.ts: 목록은 더하기만 하고, 지우는 길은 '새 게임' 하나뿐.
//
// 이 브라우저의 저장값이 어느 계정 것인지는 localStorage 'wonso-gongbang:owner' 에 적어 둔다.
//  - 적힌 계정이 없거나 지금 계정과 같으면: 계정의 진행과 합친다(로그인하지 않고 한 진행도 이때 계정에 더해진다).
//  - 다른 계정의 것이면: 합치지 않고 지금 계정의 진행으로 바꾼다(한 기기를 여러 사람이 써도 서로의 진행이 섞이지 않게).
import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { START_ELEMENTS, type Substance } from "./chem";
import { accessToken, onBeforeSignOut, useAccount } from "./account";
import { adoptPrefs, getPrefsRecord, onPrefsChange } from "./prefs";
import { type Progress, emptyProgress, fingerprint, parseProgress, unionList, unionProgress } from "./progress";
import type { Save } from "./store";

const OWNER_KEY = "wonso-gongbang:owner";
const DEBOUNCE = 2000;
const RECHECK = 20_000;
const KEEPALIVE_MAX = 60_000;
const BIG = "진행 상황이 너무 커서 계정에 저장하지 못했어요.";

export type SyncStatus = "off" | "loading" | "saving" | "saved" | "offline" | "error";
export type SyncState = { status: SyncStatus; ready: boolean; error: string };
export type Restored = { discovered: number; completed: number };

let state: SyncState = { status: "off", ready: false, error: "" };
const subs = new Set<() => void>();
const setState = (p: Partial<SyncState>) => {
  const next = { ...state, ...p };
  if (next.status === state.status && next.ready === state.ready && next.error === state.error) return;
  state = next;
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const useSyncState = () => useSyncExternalStore(subscribe, () => state, () => state);

const restoredFns = new Set<(i: Restored) => void>();
/** 다른 기기에서 한 진행을 가져왔을 때 알려 준다(이 기기에 없던 물질·과제 개수). */
export function onRestored(f: (i: Restored) => void) {
  restoredFns.add(f);
  return () => void restoredFns.delete(f);
}

// ── Save ↔ Progress ──────────────────────────────────────────────

/** 이 브라우저의 저장값에서 계정에 올릴 부분만 꺼낸다. 너무 크면 null. */
export function toProgress(s: Save): Progress | null {
  const prefs = getPrefsRecord();
  return parseProgress({ epoch: s.epoch ?? 0, unlocked: s.unlocked, completed: s.completed, discovered: s.discovered, seen: s.seen, hints: s.hints, dropped: s.dropped ?? [], bm: s.bm ?? {}, tut: s.tut ?? null, prefs: prefs.t > 0 ? prefs : null });
}

function applyProgress(s: Save, p: Progress): Save {
  const keep = new Set(p.discovered);
  const virtuals: Record<string, Substance> = {};
  for (const [id, v] of Object.entries(s.virtuals)) if (keep.has(id)) virtuals[id] = v;
  return { ...s, epoch: p.epoch, unlocked: unionList([...START_ELEMENTS], p.unlocked), completed: p.completed, discovered: p.discovered, seen: p.seen, hints: p.hints, dropped: p.dropped, bm: p.bm, tut: p.tut ?? s.tut ?? null, virtuals };
}

/**
 * 서버의 진행과 이 저장값을 합친다. 이 계정과 맞춰 본 적 있는 저장값(bound)은 서버의 새 게임 횟수가 더 크면(다른 기기에서 새 게임을 했으면)
 * 옛 기록이므로 서버 것으로 바꾼다. 어느 계정에도 묶인 적 없는 저장값(로그인하지 않고 한 진행)은 버리지 않고 더한다.
 * 합친 뒤의 새 게임 횟수는 늘 서버의 값이다(서버가 더 낮아도 맞춰서, 같은 내용을 계속 다시 올리지 않게). 바뀔 게 없으면 s 를 그대로 돌려준다.
 */
export function mergeServer(s: Save, sp: Progress, bound = true): Save {
  const lp = toProgress(s);
  if (!lp) return s;
  const merged = bound && sp.epoch > lp.epoch ? sp : { ...unionProgress(sp, lp), epoch: sp.epoch };
  return fingerprint(merged) === fingerprint(lp) ? s : applyProgress(s, merged);
}

/** 다른 계정이 쓰던 저장값 위에 이 계정의 진행을 그대로 얹는다(알림 기록도 비운다). */
export function adoptServer(s: Save, sp: Progress): Save {
  return { ...applyProgress(s, sp), notes: [] };
}

// ── 이 브라우저 저장값의 주인 ─────────────────────────────────────

const ownerOf = () => {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
};
/** 이 브라우저의 저장값이 어느 계정과 맞춰진 적이 있는지(로그아웃한 뒤에도 남는다). */
export const hasLinkedAccount = () => !!ownerOf();
const setOwner = (uid: string) => {
  try {
    localStorage.setItem(OWNER_KEY, uid);
  } catch {
    /* 저장소를 못 쓰면 다음에 다시 합친다 */
  }
};

// ── 서버와 주고받기 ───────────────────────────────────────────────

class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function api(method: "GET" | "PUT" | "POST", path: string, body?: unknown, keepalive = false): Promise<Progress | null> {
  const token = await accessToken();
  if (!token) throw new ApiError(401, "로그인이 만료됐어요. 다시 로그인해 주세요.");
  const text = body === undefined ? undefined : JSON.stringify(body);
  const res = await fetch(path, {
    method,
    cache: "no-store",
    keepalive: keepalive && (text?.length ?? 0) < KEEPALIVE_MAX,
    headers: { authorization: `Bearer ${token}`, ...(text ? { "content-type": "application/json" } : {}) },
    body: text,
  });
  let data: { progress?: unknown; error?: unknown } = {};
  try {
    data = await res.json();
  } catch {
    /* 본문이 JSON 이 아니면 아래에서 상태 코드로 판단 */
  }
  if (!res.ok) throw new ApiError(res.status, typeof data.error === "string" ? data.error : "계정에 저장하지 못했어요.");
  if (data.progress === null || data.progress === undefined) return null;
  const sp = parseProgress(data.progress);
  if (!sp) throw new ApiError(502, "서버가 보낸 진행 상황을 읽지 못했어요.");
  return sp;
}

type Ctl = {
  uid: string | null;
  run: number;
  ready: boolean;
  synced: string;
  fail: number;
  timer: ReturnType<typeof setTimeout> | 0;
  wake: (() => void) | null;
  job: Promise<void> | null;
  lastPull: number;
  save: Save | null;
  update: (f: (s: Save) => Save) => void;
};
const c: Ctl = { uid: null, run: 0, ready: false, synced: "", fail: 0, timer: 0, wake: null, job: null, lastPull: 0, save: null, update: () => {} };

const clearTimer = () => {
  if (c.timer) clearTimeout(c.timer);
  c.timer = 0;
};

/** 실패를 화면에 알리고, 다시 해 볼 때까지 기다릴 시간(ms)을 돌려준다. */
function reportFail(e: unknown): number {
  const ms = Math.min(120_000, 4000 * 2 ** Math.min(c.fail++, 5));
  if (e instanceof ApiError) {
    setState({ status: "error", error: e.message });
    return e.status === 429 ? Math.max(ms, 60_000) : e.status === 413 ? 300_000 : ms;
  }
  setState({ status: "offline", error: "인터넷에 연결되지 않았어요. 연결되면 다시 저장해요." });
  return ms;
}

const nap = (ms: number) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    c.wake = () => {
      clearTimeout(t);
      resolve();
    };
  });

/** 서버가 알려 준 진행을 이 브라우저와 합친다. 합친 뒤 이 기기에만 있는 것이 남으면 곧 다시 올린다. */
function absorb(sp: Progress | null, bound = true) {
  c.synced = sp ? fingerprint(sp) : "";
  c.lastPull = Date.now();
  if (sp) {
    adoptPrefs(sp.prefs);
    c.update((s) => mergeServer(s, sp, bound));
  }
}

function scheduleIfDirty(delay = DEBOUNCE) {
  if (!c.uid || !c.ready || c.timer || !c.save) return;
  const p = toProgress(c.save);
  if (!p) {
    setState({ status: "error", error: BIG });
    return;
  }
  if (fingerprint(p) === c.synced) {
    if (!c.job) setState({ status: "saved", error: "" });
    return;
  }
  if (state.status === "saved") setState({ status: "saving" });
  c.timer = setTimeout(() => {
    c.timer = 0;
    void push();
  }, delay);
}

/** 지금 이 브라우저의 진행을 계정에 올린다. 이미 하는 중이면 그 일을 기다린다. */
function push(keepalive = false): Promise<void> {
  if (c.job) return c.job;
  if (!c.ready || !c.uid || !c.save) return Promise.resolve();
  const run = c.run;
  const job: Promise<void> = (async () => {
    const p = toProgress(c.save!);
    if (!p) {
      setState({ status: "error", error: BIG });
      return;
    }
    if (fingerprint(p) === c.synced) {
      setState({ status: "saved", error: "" });
      return;
    }
    setState({ status: "saving", error: "" });
    try {
      const sp = await api("PUT", "/api/progress", { progress: p }, keepalive);
      if (c.run !== run) return;
      absorb(sp);
      c.fail = 0;
      setState({ status: "saved", error: "" });
    } catch (e) {
      if (c.run !== run) return;
      clearTimer();
      c.timer = setTimeout(() => {
        c.timer = 0;
        void push();
      }, reportFail(e));
    }
  })().finally(() => {
    if (c.job === job) c.job = null;
    if (c.run === run) setTimeout(() => scheduleIfDirty(400), 250);
  });
  c.job = job;
  return job;
}

/** 다른 기기에서 한 진행이 있는지 서버에서 가져와 합친다(화면이 다시 보일 때). */
function pull(): Promise<void> {
  if (c.job) return c.job;
  if (!c.ready || !c.uid) return Promise.resolve();
  const run = c.run;
  const job: Promise<void> = (async () => {
    try {
      const sp = await api("GET", "/api/progress");
      if (c.run !== run) return;
      absorb(sp);
    } catch {
      /* 조용히 넘어간다: 다음에 화면이 보일 때 다시 해 본다 */
    }
  })().finally(() => {
    if (c.job === job) c.job = null;
    if (c.run === run) setTimeout(() => scheduleIfDirty(400), 250);
  });
  c.job = job;
  return job;
}

/** 로그인한 직후(또는 로그인한 채로 화면이 뜬 직후) 한 번: 계정의 진행을 가져와 합치고, 연결되지 않으면 될 때까지 다시 해 본다. */
async function start(uid: string, run: number) {
  for (;;) {
    try {
      const sp = await api("GET", "/api/progress");
      if (c.run !== run || c.ready) return;
      const mine = ownerOf();
      const adopt = !!mine && mine !== uid;
      const lp = adopt || !c.save ? null : toProgress(c.save);
      const haveD = new Set(lp?.discovered ?? []);
      const haveQ = new Set(lp?.completed ?? []);
      const gained: Restored = { discovered: sp ? sp.discovered.filter((x) => !haveD.has(x)).length : 0, completed: sp ? sp.completed.filter((x) => !haveQ.has(x)).length : 0 };
      if (adopt) c.update((s) => adoptServer(s, sp ?? emptyProgress(0)));
      absorb(sp, mine === uid);
      setOwner(uid);
      c.ready = true;
      c.fail = 0;
      setState({ status: "saved", ready: true, error: "" });
      if (gained.discovered + gained.completed > 0) restoredFns.forEach((f) => f(gained));
      scheduleIfDirty(300);
      return;
    } catch (e) {
      if (c.run !== run) return;
      await nap(reportFail(e));
      if (c.run !== run) return;
    }
  }
}

/**
 * '새 게임': 로그인한 상태면 계정에 저장된 진행도 함께 지운다(다른 기기도 처음부터). 성공하면 새 게임 횟수를 돌려주고,
 * 로그인하지 않았으면 null(이 브라우저만 지우면 된다). 실패하면 이유 문장. 실패했을 때는 아무것도 지우지 않는다.
 */
export async function resetAccountProgress(): Promise<{ epoch: number | null } | { error: string }> {
  const uid = c.uid;
  if (!uid) return { epoch: null };
  const run = c.run;
  clearTimer();
  if (c.job) await c.job.catch(() => {});
  if (c.run !== run) return { error: "로그인 상태가 바뀌었어요. 다시 시도해 주세요." };
  try {
    const sp = await api("POST", "/api/progress/reset");
    if (c.run !== run || !sp) return { error: "로그인 상태가 바뀌었어요. 다시 시도해 주세요." };
    c.synced = fingerprint(sp);
    c.lastPull = Date.now();
    c.ready = true;
    c.fail = 0;
    setOwner(uid);
    setState({ status: "saved", ready: true, error: "" });
    return { epoch: sp.epoch };
  } catch (e) {
    return { error: e instanceof ApiError ? e.message : "인터넷에 연결되지 않아 계정의 진행을 지우지 못했어요. 연결을 확인하고 다시 시도해 주세요." };
  }
}

/** useGame 이 부른다: 로그인한 동안 진행 상황을 계정과 맞춘다. */
export function useProgressSync(save: Save, update: (f: (s: Save) => Save) => void) {
  const uid = useAccount().user?.id ?? null;
  const { ready } = useSyncState();

  useLayoutEffect(() => {
    c.save = save;
    c.update = update;
  });

  useEffect(() => {
    const run = ++c.run;
    c.uid = uid;
    c.ready = false;
    c.synced = "";
    c.fail = 0;
    c.job = null;
    clearTimer();
    if (!uid) {
      setState({ status: "off", ready: false, error: "" });
      return;
    }
    setState({ status: "loading", ready: false, error: "" });
    void start(uid, run);
    return () => {
      c.run++;
      c.wake?.();
    };
  }, [uid]);

  useEffect(() => {
    if (uid && ready) scheduleIfDirty();
  }, [save, uid, ready]);

  // 설정을 바꿔도 계정에 올린다(설정은 저장값(save) 밖에 따로 있어서 바뀐 걸 따로 알아차려야 한다).
  useEffect(() => onPrefsChange(() => scheduleIfDirty()), []);

  useEffect(() => {
    if (!uid) return;
    const flush = () => {
      clearTimer();
      void push(true);
    };
    const onVisible = () => {
      if (document.hidden) flush();
      else if (Date.now() - c.lastPull > RECHECK) void pull();
    };
    const onOnline = () => {
      c.wake?.();
      clearTimer();
      if (c.ready) scheduleIfDirty(0);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", flush);
    window.addEventListener("online", onOnline);
    const off = onBeforeSignOut(async () => {
      clearTimer();
      await push();
    });
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("online", onOnline);
      off();
    };
  }, [uid]);
}
