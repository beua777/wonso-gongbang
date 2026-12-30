import { useEffect, useState } from "react";
import { call } from "../game/api";
import { levelOf } from "../game/level";

const CATS = [
  { id: "level", label: "레벨", unit: (v: number) => `Lv ${levelOf(v).level}`, sub: (v: number) => `경험치 ${v.toLocaleString("ko-KR")}` },
  { id: "achv", label: "도전과제", unit: (v: number) => `${v.toLocaleString("ko-KR")}개`, sub: () => "" },
  { id: "disc", label: "발견한 물질", unit: (v: number) => `${v.toLocaleString("ko-KR")}종`, sub: () => "" },
  { id: "first", label: "가상 물질 최초 발견", unit: (v: number) => `${v.toLocaleString("ko-KR")}번`, sub: () => "" },
] as const;
type Row = { nickname: string; value: number; xp: number; me: boolean; blur?: boolean };

export function Ranking({ signedIn }: { signedIn: boolean }) {
  const [cat, setCat] = useState<(typeof CATS)[number]["id"]>("level");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [mine, setMine] = useState<{ rank: number; value: number } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let off = false;
    setRows(null); setErr("");
    void call<{ rows: Row[]; mine: { rank: number; value: number } | null }>("GET", `/api/rank?cat=${cat}`).then((r) => {
      if (off) return;
      if (!r.ok) { setErr(r.error); return; }
      setRows(r.data.rows); setMine(r.data.mine);
    });
    return () => { off = true; };
  }, [cat]);
  const c = CATS.find((x) => x.id === cat)!;
  return (
    <div className="rk">
      <div className="seg rk-tabs" role="group" aria-label="랭킹 부문">
        {CATS.map((x) => <button key={x.id} type="button" aria-pressed={cat === x.id} onClick={() => setCat(x.id)}>{x.label}</button>)}
      </div>
      <p className="cdx-note">
        {cat === "first" ? "가상 물질 구성을 맨 처음 서버에 알려 온 계정이 그 구성의 '최초 발견자'가 돼요. 이미 발견해 둔 기록은 로그인한 뒤 처음 맞춰질 때 올라가요." : "닉네임을 정한 로그인 계정만 순위에 올라요. 몇 초 간격으로 갱신돼요."}
      </p>
      {!signedIn && <p className="cdx-note">로그인하면 내 순위가 올라가요.</p>}
      {mine && <p className="rk-mine" role="status">내 순위 {mine.rank}위 · {c.unit(mine.value)}</p>}
      {err && <p role="alert" className="cdx-note">{err}</p>}
      {!rows && !err && <p className="cdx-empty">불러오는 중…</p>}
      {rows && rows.length === 0 && <p className="cdx-empty">아직 순위에 오른 사람이 없어요.</p>}
      {rows && rows.length > 0 && (
        <ol className="rk-list">
          {rows.map((r, i) => (
            <li key={`${r.nickname}-${i}`} className={r.me ? "rk-row rk-me" : "rk-row"}>
              <span className="rk-n">{i + 1}</span>
              <span className={r.blur ? "rk-name rk-blur" : "rk-name"} aria-label={r.blur ? "이름 가림" : undefined}>{r.nickname}{r.me && <small> (나)</small>}</span>
              <span className="rk-v">{c.unit(cat === "level" ? r.xp : r.value)}{cat === "level" && <small> · 경험치 {r.xp.toLocaleString("ko-KR")}</small>}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
