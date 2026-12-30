import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { catalog } from "../game/data";
import { type Substance, fmt } from "../game/chem";
import { displayName } from "../game/engine";
import { useExtraReady } from "../game/extra";
import { type CodexSort, type Row, keyOf, peekRows, rowsFor } from "../game/codexList";
import type { Save } from "../game/store";
import { bookmarkIds } from "../game/progress";

export type CodexTab = "all" | "mine" | "marks";

/** 전체 도감 목록(33만 개)은 나눠서 만들고 정렬한다. 아직 안 끝났으면 이전 목록을 그대로 보여 주고 busy로 알린다. */
function useAllRows(on: boolean, sort: CodexSort): { rows: Row[] | null; busy: boolean } {
  const version = catalog.version;
  const [last, setLast] = useState<Row[] | null>(null);
  const have = on ? peekRows(sort) : undefined;
  useEffect(() => {
    if (!on) return;
    let live = true;
    void rowsFor(sort).then((r) => { if (live) setLast(r); });
    return () => { live = false; };
  }, [on, sort, version]);
  return { rows: have ?? last, busy: on && !have };
}

const PAGE = 60;
const SORTS: Record<CodexSort, string> = { recent: "최근 발견순", name: "이름순", formula: "화학식순" };

export function Codex({ tab, onTab, save, get, onOpen, onUse, onMark }: {
  tab: CodexTab; onTab: (t: CodexTab) => void; save: Save; get: (id: string) => Substance | undefined;
  onOpen: (id: string) => void; onUse: (id: string) => void; onMark: (id: string) => void;
}) {
  const ready = useExtraReady();
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const [sort, setSort] = useState<CodexSort>("recent");
  const [limit, setLimit] = useState(PAGE);
  const found = useMemo(() => new Set(save.discovered), [save.discovered]);
  const marks = useMemo(() => new Set(bookmarkIds(save.bm ?? {})), [save.bm]);

  const all = useAllRows(tab === "all" && ready, sort);
  const rows = useMemo(() => {
    const needle = dq.trim().toLowerCase().replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080));
    let base: Row[];
    if (tab === "all") base = all.rows ?? [];
    else {
      const ids = tab === "mine" ? [...save.discovered].reverse() : [...marks];
      base = ids.flatMap((id) => { const s = get(id); return s && s.kind !== "element" ? [{ s, key: keyOf(s) }] : []; });
    }
    let out = needle ? base.filter((r) => r.key.includes(needle)) : base;
    if (tab !== "all") {
      if (sort === "name") out = [...out].sort((a, b) => (displayName(a.s) < displayName(b.s) ? -1 : 1));
      else if (sort === "formula") out = [...out].sort((a, b) => (a.s.formula < b.s.formula ? -1 : 1));
    }
    return out;
  }, [tab, dq, sort, all.rows, save.discovered, marks, get]);

  const shown = rows.slice(0, limit);
  const TABS: [CodexTab, string][] = [["all", "전체 도감"], ["mine", `내 도감 ${save.discovered.length.toLocaleString("ko-KR")}`], ["marks", `책갈피 ${marks.size}`]];
  return (
    <div className="cdx">
      <div className="cdx-tabs" role="tablist" aria-label="도감 종류">
        {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={`tab ${tab === id ? "tab-on" : ""}`} onClick={() => { onTab(id); setLimit(PAGE); }}>{label}</button>)}
      </div>
      <p className="cdx-note">
        {tab === "all" && "아직 발견하지 못한 물질은 이름만 보여요. 직접 합성하면 설명과 모양이 열려요. 책갈피에 담아 두면 목표로 삼을 수 있어요."}
        {tab === "mine" && "직접 합성해서 발견한 물질이에요. 눌러서 자세히 보거나 작업대로 꺼낼 수 있어요."}
        {tab === "marks" && "목표로 담아 둔 물질이에요. 담기만 해서는 발견되거나 꺼낼 수 없어요."}
      </p>
      <div className="cdx-bar">
        <input className="field" type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder="한글 이름·영문 이름·화학식으로 찾기" aria-label="도감 검색" autoComplete="off" spellCheck={false} />
        <select className="field cdx-sort" value={sort} onChange={(e) => setSort(e.target.value as CodexSort)} aria-label="정렬">
          {(Object.keys(SORTS) as CodexSort[]).map((k) => <option key={k} value={k}>{k === "recent" && tab === "all" ? "기본 순서" : SORTS[k]}</option>)}
        </select>
      </div>
      {tab === "all" && !ready ? <p className="cdx-empty" role="status">물질 목록을 불러오는 중이에요…</p> : tab === "all" && !all.rows ? <p className="cdx-empty" role="status">도감 목록을 준비하는 중이에요…</p> : rows.length === 0 ? (
        <p className="cdx-empty">{tab === "marks" ? "책갈피가 비어 있어요. 전체 도감에서 ☆ 를 눌러 담아 보세요." : tab === "mine" ? (q ? "찾는 물질이 내 도감에 없어요." : "아직 발견한 물질이 없어요. 원소를 합쳐 보세요.") : "찾는 물질이 없어요."}</p>
      ) : (
        <>
          <p className="cdx-count" aria-live="polite">{rows.length.toLocaleString("ko-KR")}종{tab === "all" && all.busy ? " · 순서를 바꾸는 중이에요…" : ""}</p>
          <ul className="cdx-list">
            {shown.map(({ s }) => {
              const own = found.has(s.id);
              const on = marks.has(s.id);
              return (
                <li key={s.id} className={`cdx-row ${own ? "own" : "lock"}`}>
                  <button type="button" className="cdx-main" disabled={!own} onClick={() => onOpen(s.id)} aria-label={own ? `${displayName(s)} 자세히 보기` : `${displayName(s)} (아직 발견하지 못했어요)`}>
                    <span className="cdx-name">{displayName(s)}</span>
                    {own ? <span className="cdx-f">{fmt(s.formula)}</span> : <span className="cdx-lock">미발견</span>}
                  </button>
                  {own && <button type="button" className="btn-sm" onClick={() => onUse(s.id)}>꺼내기</button>}
                  <button type="button" className={`cdx-star ${on ? "on" : ""}`} aria-pressed={on} aria-label={`${displayName(s)} 책갈피`} onClick={() => onMark(s.id)}>{on ? "★" : "☆"}</button>
                </li>
              );
            })}
          </ul>
          {rows.length > shown.length && <button type="button" className="btn-ghost cdx-more" onClick={() => setLimit(limit + PAGE * 2)}>더 보기 ({(rows.length - shown.length).toLocaleString("ko-KR")}종 남음)</button>}
        </>
      )}
    </div>
  );
}
