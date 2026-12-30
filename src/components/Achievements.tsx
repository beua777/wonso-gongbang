import { useDeferredValue, useMemo, useState } from "react";
import { progressOf } from "../game/achievements";
import { useExtraReady } from "../game/extra";
import type { Save } from "../game/store";

const PAGE = 60;
type F = "all" | "done" | "doing" | "todo";
const FILTERS: [F, string][] = [["all", "전체"], ["done", "달성"], ["doing", "진행 중"], ["todo", "아직"]];

export function AchievementCenter({ save }: { save: Save }) {
  const ready = useExtraReady();
  const [cat, setCat] = useState("전체");
  const [f, setF] = useState<F>("all");
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q);
  const [limit, setLimit] = useState(PAGE);
  const prog = useMemo(() => (ready ? progressOf(save) : null), [ready, save.discovered, save.completed, save.unlocked, save.bm, save.tut, save.virtuals]);
  const cats = useMemo(() => {
    const m = new Map<string, { n: number; d: number }>();
    for (const r of prog?.rows ?? []) { const c = m.get(r.a.cat) ?? { n: 0, d: 0 }; c.n++; if (r.done) c.d++; m.set(r.a.cat, c); }
    return m;
  }, [prog]);
  const rows = useMemo(() => {
    const needle = dq.trim().toLowerCase();
    return (prog?.rows ?? []).filter((r) => (cat === "전체" || r.a.cat === cat) && (f === "all" || (f === "done" ? r.done : f === "doing" ? !r.done && r.val > 0 : !r.done && r.val === 0)) && (!needle || r.a.title.toLowerCase().includes(needle)));
  }, [prog, cat, f, dq]);
  if (!prog) return <p className="cdx-empty" role="status">도전과제를 불러오는 중이에요…</p>;
  const total = prog.rows.length;
  return (
    <div className="ach">
      <div className="ach-sum">
        <span><b>{prog.done.toLocaleString("ko-KR")} / {total.toLocaleString("ko-KR")}</b> 달성</span>
        <div className="ach-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={prog.done} aria-label="전체 달성 진행도"><i style={{ width: `${(prog.done / total) * 100}%` }} /></div>
      </div>
      <div className="ach-cats" role="group" aria-label="분류">
        {["전체", ...cats.keys()].map((c) => <button key={c} type="button" aria-pressed={cat === c} className="chipq" onClick={() => { setCat(c); setLimit(PAGE); }}>{c}{c !== "전체" && <small> {cats.get(c)!.d}/{cats.get(c)!.n}</small>}</button>)}
      </div>
      <div className="cdx-bar">
        <input className="field" type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder="도전과제 이름으로 찾기" aria-label="도전과제 검색" />
        <div className="seg" role="group" aria-label="달성 여부">{FILTERS.map(([id, l]) => <button key={id} type="button" aria-pressed={f === id} onClick={() => { setF(id); setLimit(PAGE); }}>{l}</button>)}</div>
      </div>
      <p className="cdx-count" aria-live="polite">{rows.length.toLocaleString("ko-KR")}개</p>
      {rows.length === 0 ? <p className="cdx-empty">조건에 맞는 도전과제가 없어요.</p> : (
        <ul className="ach-list">
          {rows.slice(0, limit).map(({ a, val, done }) => (
            <li key={a.id} className={`ach-row ${done ? "done" : ""}`}>
              <span className="ach-ic" aria-hidden="true">{done ? "✓" : ""}</span>
              <div className="ach-t"><b>{a.title}</b><small>{a.desc}</small>
                {a.goal > 1 && <div className="ach-bar sm"><i style={{ width: `${(val / a.goal) * 100}%` }} /></div>}
              </div>
              <span className="ach-n">{done ? "달성" : a.goal > 1 ? `${val.toLocaleString("ko-KR")}/${a.goal.toLocaleString("ko-KR")}` : "아직"}</span>
            </li>
          ))}
        </ul>
      )}
      {rows.length > limit && <button type="button" className="btn-ghost cdx-more" onClick={() => setLimit(limit + PAGE * 2)}>더 보기 ({(rows.length - limit).toLocaleString("ko-KR")}개 남음)</button>}
    </div>
  );
}
