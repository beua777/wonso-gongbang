import { useEffect, useState } from "react";
import released from "./updates.json";

export type Kind = "new" | "better" | "fix";
export type UpdateNote = { kind: Kind; text: string };
export type Release = { version: string; date: string; title: string; items: UpdateNote[] };

/** 본서버에 올라간 업데이트 기록(최신이 앞). 사용자가 '업데이트'라고 할 때만 늘어난다. */
export const RELEASES = released as Release[];

/** 미리보기(개발 서버)가 테스트 서버, 게시된 앱(빌드 결과)이 본서버다. */
export const IS_TEST = import.meta.env.DEV;

/** 테스트 서버에서만 읽는다. 화면 코드가 이 파일을 가져오지 않아 본서버 묶음에는 들어가지 않는다. */
async function loadPending(): Promise<UpdateNote[]> {
  try {
    const r = await fetch("/__test/updates", { cache: "no-store" });
    const v: unknown = await r.json();
    return Array.isArray(v) ? (v as UpdateNote[]) : [];
  } catch {
    return [];
  }
}

/** 아직 본서버에 올리지 않은 변경. 본서버에서는 늘 빈 목록이고, 테스트 서버에서 불러오는 동안은 null. */
export function usePending(refresh?: unknown): UpdateNote[] | null {
  const [items, setItems] = useState<UpdateNote[] | null>(IS_TEST ? null : []);
  useEffect(() => {
    if (!IS_TEST) return;
    let live = true;
    const load = () => void loadPending().then((v) => { if (live) setItems(v); });
    load();
    window.addEventListener("focus", load);
    return () => { live = false; window.removeEventListener("focus", load); };
  }, [refresh]);
  return items;
}

type Edit = { version: string; deleted: boolean; title: string; items: UpdateNote[] };

/** 앱에 들어 있는 기록 위에 운영진이 고치거나 지운 내용을 덮어 보여 준다. */
export function mergeReleases(edits: Edit[]): Release[] {
  const m = new Map(edits.map((e) => [e.version, e]));
  return RELEASES.filter((r) => !m.get(r.version)?.deleted).map((r) => {
    const e = m.get(r.version);
    return e ? { ...r, title: e.title || r.title, items: e.items.length ? e.items : r.items } : r;
  });
}

export function useReleases(): Release[] {
  const [edits, setEdits] = useState<Edit[]>([]);
  useEffect(() => {
    let live = true;
    fetch("/api/update-edits").then((r) => r.json()).then((d) => live && Array.isArray(d.edits) && setEdits(d.edits)).catch(() => {});
    return () => { live = false; };
  }, []);
  return mergeReleases(edits);
}
