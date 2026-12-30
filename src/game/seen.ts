import { useEffect } from "react";
import { call } from "./api";

const SENT = "wonso-gongbang:seen-sent";

/** 이 브라우저 도감의 가상 물질 구성을 서버에 알린다(운영 화면의 '미등록 가상 물질' 목록용). 한 번 알린 구성은 다시 보내지 않는다. */
export function useReportVirtuals(discovered: string[], ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    let sent: string[] = [];
    try { sent = JSON.parse(localStorage.getItem(SENT) ?? "[]"); } catch { sent = []; }
    const have = new Set(sent);
    const fresh = discovered.filter((id) => id.startsWith("v:")).map((id) => id.slice(2)).filter((k) => !have.has(k)).slice(0, 100);
    if (!fresh.length) return;
    void call("POST", "/api/virtual/seen", { keys: fresh }).then((r) => {
      if (!r.ok) return;
      try { localStorage.setItem(SENT, JSON.stringify([...sent, ...fresh].slice(-5000))); } catch { /* 저장소가 꽉 차도 앱은 동작 */ }
    });
  }, [discovered, ready]);
}
