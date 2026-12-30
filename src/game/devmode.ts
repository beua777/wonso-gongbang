// 개발자 모드(모든 원소를 열린 것으로 보여 주고 이름으로도 물질을 놓는 테스트 도구).
// 이제는 비밀번호가 아니라 '운영 등급'으로 연다: 서버가 /api/me 로 알려 준 등급에 테스트 작업대 권한(tools.bench)이 있는 계정만 켤 수 있다.
// 켜 둔 상태는 이 브라우저의 표시일 뿐이고 진행 상황·도감·업적에는 반영되지 않는다.
import { useCallback, useSyncExternalStore } from "react";
import { can, useMe } from "./me";

const KEY = "wonso-gongbang:dev-on";
const read = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
let on = read();
const subs = new Set<() => void>();
const set = (v: boolean) => {
  on = v;
  try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* 저장소를 못 쓰면 이번 탭에서만 */ }
  subs.forEach((f) => f());
};

export function useDevMode() {
  const { me } = useMe();
  const flag = useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => on, () => false);
  const allowed = can(me, "tools.bench");
  const toggle = useCallback(() => set(!on), []);
  return { dev: allowed && flag, allowed, toggle };
}
