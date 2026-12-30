// 로그인한 사람의 서버 쪽 정보: 플레이어 번호, 닉네임, 운영 등급(있으면). 화면은 이 값을 '표시'에만 쓰고, 운영 일은 서버가 요청마다 다시 확인한다.
import { useEffect, useSyncExternalStore } from "react";
import { call } from "./api";
import { patchNickname, useAccount } from "./account";

export type Role = "super" | "admin" | "content" | "qa";
export type Staff = { name: string; role: Role; roleLabel: string; perms: string[] };
export type Me = { playerId: string; nickname: string; needNickname: boolean; google: boolean; emailMasked: string; staff: Staff | null; setupOpen: boolean };
type State = { me: Me | null; uid: string | null; loading: boolean; error: string };

let st: State = { me: null, uid: null, loading: false, error: "" };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => {
  st = { ...st, ...p };
  subs.forEach((f) => f());
};
let run = 0;

export async function refreshMe(uid: string) {
  const my = ++run;
  set({ uid, loading: true, error: "" });
  const r = await call<Me>("GET", "/api/me");
  if (my !== run) return;
  if (!r.ok) return set({ loading: false, error: r.error });
  set({ me: r.data, loading: false });
  if (r.data.nickname) patchNickname(r.data.nickname, false);
}

export function clearMe() {
  run++;
  set({ me: null, uid: null, loading: false, error: "" });
}

/** 닉네임을 서버에 저장한다(서버가 검사). 성공하면 null, 아니면 화면에 보일 문장. */
export async function saveNickname(nickname: string): Promise<string | null> {
  const r = await call<{ nickname: string; playerId: string }>("POST", "/api/me/nickname", { nickname });
  if (!r.ok) return r.error;
  patchNickname(r.data.nickname, true);
  set({ me: st.me ? { ...st.me, nickname: r.data.nickname, needNickname: false } : st.me });
  return null;
}

export function useMe() {
  const { user } = useAccount();
  const s = useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => st, () => st);
  const uid = user?.id ?? null;
  useEffect(() => {
    if (uid && s.uid !== uid) void refreshMe(uid);
    if (!uid && (s.me || s.uid)) clearMe();
  }, [uid, s.uid, s.me]);
  return { me: uid ? s.me : null, loading: s.loading, error: s.error, refresh: () => (uid ? refreshMe(uid) : Promise.resolve()) };
}

export const can = (me: Me | null, perm: string) => !!me?.staff?.perms.includes(perm);
