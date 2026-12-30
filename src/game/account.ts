// 로그인(Supabase). 로그인하지 않은 사람은 아무것도 내려받지 않고, 로그인 창을 열거나 이미 로그인한 사람일 때만 불러온다.
import { useSyncExternalStore } from "react";
import type { AuthError, Session, SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "../lib/supabase-config";

export type User = { id: string; nickname: string };
type Dialog = null | "in" | "nick";
type State = { user: User | null; ready: boolean; dialog: Dialog; loginErr: string };

const STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
const NETWORK = "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.";

const asUser = (s: Session | null): User | null =>
  s ? { id: s.user.id, nickname: String(s.user.user_metadata?.nickname ?? "").trim().slice(0, 20) } : null;

/** 이미 로그인한 사람은 화면이 뜨자마자 이름을 보여 주려고 저장된 세션을 먼저 읽는다. */
function peek(): User | null {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    return raw?.user ? asUser(raw as Session) : null;
  } catch {
    return null;
  }
}

let state: State = { user: peek(), ready: false, dialog: null, loginErr: "" };
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

export const useAccount = () => useSyncExternalStore(subscribe, () => state, () => state);
/** 로그인·로그아웃이 일어날 때마다 부른다(지금 상태로 한 번 바로 부르지는 않는다). */
export function onUserChange(f: (u: User | null) => void) {
  let last = state.user?.id ?? null;
  return subscribe(() => {
    const id = state.user?.id ?? null;
    if (id !== last) { last = id; f(state.user); }
  });
}
export const currentUser = () => state.user;
export const openAuth = (tab: "in" | "nick" = "in") => set({ dialog: tab });
export const closeAuth = () => set({ dialog: null, loginErr: "" });

/** 구글 로그인을 마치고 돌아온 직후인지(주소에 로그인 결과가 붙어 있다). 이때 닉네임이 없으면 닉네임 창을 연다. */
const returnedUrl = typeof location === "undefined" ? "" : location.search + location.hash;
const comingBack = /[?&#](code|access_token)=/.test(returnedUrl);
/** 구글 창에서 취소하거나 실패해서 돌아온 경우(주소에 error 가 붙어 있다). */
const failedBack = /[?&#]error(_code|_description)?=/.test(returnedUrl);
/** 로그인 결과가 붙은 주소를 깨끗하게 만든다(새로고침할 때 같은 결과를 다시 쓰지 않게). */
function cleanUrl() {
  try {
    const u = new URL(location.href);
    for (const k of [...u.searchParams.keys()]) if (/^(code|error|error_code|error_description)$/.test(k)) u.searchParams.delete(k);
    if (/(^#|&)(access_token|error)/.test(u.hash)) u.hash = "";
    history.replaceState(null, "", u.pathname + u.search + u.hash);
  } catch { /* 주소를 못 고쳐도 게임에는 영향이 없다 */ }
}
let clientP: Promise<SupabaseClient> | undefined;
function getClient(): Promise<SupabaseClient> {
  clientP ??= import("@supabase/supabase-js")
    .then(({ createClient }) => {
      const c = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" } });
      c.auth.onAuthStateChange((event, session) => {
        const user = asUser(session);
        set({ user, ready: true });
        if (event === "SIGNED_IN" && user && !user.nickname && comingBack) set({ dialog: "nick" });
        if (event === "INITIAL_SESSION" && (comingBack || failedBack)) cleanUrl();
      });
      return c;
    })
    .catch((e) => {
      clientP = undefined;
      throw e;
    });
  return clientP;
}

/** 화면이 뜰 때 한 번. 로그인한 적이 있으면 세션을 확인하고, 없으면 아무것도 불러오지 않는다. */
export function initAccount() {
  if (state.user || comingBack) void getClient().catch(() => {});
  else set({ ready: true });
  if (failedBack) {
    cleanUrl();
    set({ dialog: "in", loginErr: "Google 로그인이 끝나지 않았어요. 다시 시도해 주세요." });
  }
}
/** 로그인 창을 열 때 미리 불러 둔다. */
export const warmUp = () => void getClient().catch(() => {});

function korean(e: AuthError): string {
  const code = String((e as AuthError & { code?: string }).code ?? "");
  const msg = e.message ?? "";
  if (code === "signup_disabled") return "지금은 새로 가입할 수 없어요.";
  if (/rate.?limit|too many/i.test(code + msg) || e.status === 429) return "시도가 너무 많아요. 잠시 뒤에 다시 해 주세요.";
  if (e.name === "AuthRetryableFetchError" || !e.status) return NETWORK;
  return "처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
}

/** 구글 창으로 이동한다(돌아오면 자동으로 로그인됨). 실패하면 화면에 보일 문장. */
export async function signInGoogle(): Promise<string | null> {
  try {
    const { error } = await (await getClient()).auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + "/" } });
    return error ? korean(error) : null;
  } catch {
    return NETWORK;
  }
}

/** 닉네임을 정한다(가상 물질을 등록할 때 '만든 사람'의 기본값). 서버가 먼저 검사해서 저장하고, 성공하면 null, 실패하면 화면에 보일 문장. */
export async function setNickname(nickname: string): Promise<string | null> {
  const nick = nickname.trim();
  if (!nick || nick.length > 20) return "닉네임은 1~20자로 적어 주세요.";
  const { saveNickname } = await import("./me");
  return saveNickname(nick);
}

/** 화면에 보이는 닉네임을 바꾼다. sync 가 true 면 로그인 계정 정보(예전 저장 위치)에도 맞춰 둔다. */
export function patchNickname(nick: string, sync: boolean) {
  if (!state.user || state.user.nickname === nick) return;
  set({ user: { ...state.user, nickname: nick } });
  if (sync) void getClient().then((c) => c.auth.updateUser({ data: { nickname: nick } })).catch(() => {});
}

const beforeOut = new Set<() => Promise<unknown>>();
/** 로그아웃하기 직전에 끝내 둘 일(아직 계정에 못 보낸 진행 상황 저장 같은 것). 등록을 해제하는 함수를 돌려준다. */
export function onBeforeSignOut(f: () => Promise<unknown>) {
  beforeOut.add(f);
  return () => void beforeOut.delete(f);
}

export async function signOut() {
  if (beforeOut.size) await Promise.race([Promise.allSettled([...beforeOut].map((f) => f())), new Promise((r) => setTimeout(r, 3000))]);
  set({ user: null });
  try {
    await (await getClient()).auth.signOut({ scope: "local" });
  } catch {
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* 저장소를 못 쓰면 이 탭에서만 로그아웃 */ }
  }
}

/** 서버에 보낼 로그인 토큰(만료되면 새로 받아 온다). 로그인하지 않았으면 null. */
export async function accessToken(): Promise<string | null> {
  if (!state.user) return null;
  try {
    const { data } = await (await getClient()).auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}
