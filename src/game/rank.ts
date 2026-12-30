import { useEffect, useRef } from "react";
import { call } from "./api";

/** 로그인한 계정의 레벨(경험치)과 도전과제 수를 서버 랭킹에 알린다. 진행 기록이 먼저 계정에 저장되도록 몇 초 뒤에 보낸다. */
export function useRankReport(signedIn: boolean, ready: boolean, xp: number, achieved: number) {
  const last = useRef("");
  useEffect(() => {
    if (!signedIn || !ready) return;
    const sig = `${xp}|${achieved}`;
    if (sig === last.current) return;
    const t = setTimeout(() => {
      void call("POST", "/api/rank/report", { xp, achieved }).then((r) => { if (r.ok) last.current = sig; });
    }, 6000);
    return () => clearTimeout(t);
  }, [signedIn, ready, xp, achieved]);
}
