// 운영 화면: 한눈에 보기, 제보(답변·상태·메모), 등록된 가상 물질 관리, 검토 목록, 플레이어 조회, 운영진, 감사 기록.
// 보이는 탭은 서버가 알려 준 내 권한(/api/me)에 따라 정해질 뿐이고, 모든 일은 서버가 요청마다 등급을 다시 확인한다.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { AuthDialog } from "../components/Account";
import { openAuth, useAccount } from "../game/account";
import { call } from "../game/api";
import { hill } from "../game/chem";
import { RELEASES } from "../game/updates";
import { countsOfKey, realOfKey, recheckVirtual } from "../game/engine";
import { ensureExtra } from "../game/extra";
import { can, useMe } from "../game/me";

type Row = Record<string, any>;
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" }) : "—");

function useList<T = Row>(path: string | null) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [extra, setExtra] = useState<Row>({});
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    if (!path) return;
    const r = await call<Row>("GET", path);
    if (r.ok) { setRows(r.data.rows ?? []); setExtra(r.data); setErr(""); } else { setRows([]); setErr(r.error); }
  }, [path]);
  useEffect(() => { setRows(null); void load(); }, [load]);
  return { rows, extra, err, load };
}

function Err({ m }: { m: string }) { return m ? <p role="alert" className="adm-err">{m}</p> : null; }
function Tab({ id, cur, set, children }: { id: string; cur: string; set: (s: string) => void; children: ReactNode }) {
  return <button type="button" role="tab" aria-selected={cur === id} className={`tab ${cur === id ? "tab-on" : ""}`} onClick={() => set(id)}>{children}</button>;
}

function Overview() {
  const { extra, err } = useList("/api/staff/overview");
  const b = extra.bugs ?? {};
  return (
    <div className="adm-cards">
      <Err m={err} />
      <div className="adm-card"><b>새 제보</b><span>{b.new ?? 0}</span></div>
      <div className="adm-card"><b>확인 중</b><span>{b.checking ?? 0}</span></div>
      <div className="adm-card"><b>추가 정보 필요</b><span>{b.need_info ?? 0}</span></div>
      <div className="adm-card"><b>해결</b><span>{b.resolved ?? 0}</span></div>
      {extra.virtual && <div className="adm-card"><b>등록된 가상 물질</b><span>{extra.virtual.total}</span><small>숨김 {extra.virtual.hidden}</small></div>}
      {extra.staff && <div className="adm-card"><b>운영진</b><span>{extra.staff.active}</span><small>초대 대기 {extra.staff.pending}</small></div>}
    </div>
  );
}

const BUG_ST: [string, string][] = [["new", "접수"], ["checking", "확인 중"], ["need_info", "추가 정보 필요"], ["resolved", "해결"]];
function Bugs() {
  const [st, setSt] = useState("");
  const [q, setQ] = useState("");
  const { rows, extra, err, load } = useList(`/api/staff/bugs?status=${st}&q=${encodeURIComponent(q)}`);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="adm-split">
      <div>
        <div className="cdx-bar">
          <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="제보 내용으로 찾기" aria-label="제보 검색" />
          <select className="field cdx-sort" value={st} onChange={(e) => setSt(e.target.value)} aria-label="상태"><option value="">모든 상태</option>{BUG_ST.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>
        <Err m={err} />
        {rows === null ? <p className="cdx-empty" role="status">불러오는 중…</p> : rows.length === 0 ? <p className="cdx-empty">제보가 없어요.</p> : (
          <ul className="cdx-list">{rows.map((r) => (
            <li key={r.id}><button type="button" className={`adm-row ${open === r.id ? "on" : ""}`} onClick={() => setOpen(r.id)}>
              <span><b>#{r.id}</b> {r.preview}</span><small>{r.statusLabel} · {r.nickname || "비로그인"} · {when(r.at)}{r.photos ? ` · 사진 ${r.photos}` : ""}{r.follows ? ` · 추가글 ${r.follows}` : ""}</small>
            </button></li>))}</ul>
        )}
        {extra.more && <p className="cdx-note">더 있어요. 검색이나 상태로 좁혀 보세요.</p>}
      </div>
      {open !== null && <BugDetail id={open} onChanged={load} />}
    </div>
  );
}

function BugDetail({ id, onChanged }: { id: number; onChanged: () => void }) {
  const [d, setD] = useState<Row | null>(null);
  const [body, setBody] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await call<Row>("GET", `/api/staff/bugs/${id}`); if (r.ok) { setD(r.data); setErr(""); } else setErr(r.error); }, [id]);
  useEffect(() => { setD(null); setBody(""); void load(); }, [load]);
  const act = async (path: string, payload: unknown) => {
    setBusy(true);
    const r = await call("POST", path, payload);
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    setErr(""); setBody(""); await load(); onChanged();
  };
  if (!d) return <section className="adm-detail"><Err m={err} />{!err && <p role="status">불러오는 중…</p>}</section>;
  return (
    <section className="adm-detail" aria-label={`제보 ${id}`}>
      <h3>제보 #{id} · {d.statusLabel}</h3>
      <p className="cdx-note">{d.kind} · {when(d.at)} · {d.player ? `${d.player.nickname} (${d.player.playerId})` : "비로그인"}</p>
      <p className="adm-msg">{d.message}</p>
      {d.contact && <p className="cdx-note">연락처: {d.contact}</p>}
      {d.contactHidden && <p className="cdx-note">연락처는 내 등급에서는 보이지 않아요.</p>}
      {d.context && <details><summary>환경 정보</summary><p className="cdx-note">{d.context}</p></details>}
      {d.photos?.length > 0 && <div className="adm-photos">{d.photos.map((p: Row) => <a key={p.token} href={`/api/bug/photo/${p.token}`} target="_blank" rel="noreferrer">사진 열기</a>)}</div>}
      <ul className="adm-thread">{d.messages.map((m: Row) => <li key={m.id} className={`m-${m.kind}`}><small>{m.kind === "reply" ? "답변" : m.kind === "note" ? "내부 메모" : "추가 글"} · {m.name}{m.tag ? ` (${m.tag})` : ""} · {when(m.at)}</small><p>{m.body}</p></li>)}</ul>
      <Err m={err} />
      {d.me.canReply && (
        <div className="seg" role="group" aria-label="상태 바꾸기">{BUG_ST.map(([k, l]) => <button key={k} type="button" aria-pressed={d.status === k} disabled={busy} onClick={() => void act(`/api/staff/bugs/${id}/status`, { status: k })}>{l}</button>)}</div>
      )}
      {(d.me.canReply || d.me.canNote) && (
        <>
          <label htmlFor={`b-${id}`} className="adm-lbl">답변 또는 메모 쓰기</label>
          <textarea id={`b-${id}`} className="field" rows={3} value={body} maxLength={1000} onChange={(e) => setBody(e.target.value)} />
          <div className="adm-btns">
            {d.me.canReply && <button type="button" className="btn-main" disabled={busy || body.trim().length < 2} onClick={() => void act(`/api/staff/bugs/${id}/reply`, { body })}>플레이어에게 답변</button>}
            {d.me.canNote && <button type="button" className="btn-ghost" disabled={busy || body.trim().length < 2} onClick={() => void act(`/api/staff/bugs/${id}/note`, { body })}>내부 메모</button>}
          </div>
          <p className="cdx-note">답변은 제보를 남긴 플레이어가 앱에서 볼 수 있어요. 내부 메모는 운영진만 봐요.</p>
        </>
      )}
    </section>
  );
}

type Audit = { key: string; name?: string; registered: boolean; n: number; at: string; why: string | null };

function VirtualAudit({ canDelete }: { canDelete: boolean }) {
  const [rows, setRows] = useState<Audit[] | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [only, setOnly] = useState<"fail" | "unreg" | "all">("all");
  const [done, setDone] = useState(false);
  const listAll = async () => {
    setBusy("가상 물질 목록을 불러오는 중…");
    await call<Row>("POST", "/api/staff/virtual/collect");
    const reg = await call<Row>("GET", "/api/staff/virtual/keys");
    const seen = await call<Row>("GET", "/api/staff/virtual/seen");
    if (!reg.ok || !seen.ok) { setBusy(""); setMsg(reg.ok ? (seen as any).error : (reg as any).error); return; }
    const map = new Map<string, Audit>();
    for (const r of reg.data.rows as Row[]) map.set(r.key, { key: r.key, name: r.name, registered: true, n: 0, at: "", why: null });
    for (const r of seen.data.rows as Row[]) { const x = map.get(r.key) ?? { key: r.key, registered: false, n: 0, at: "", why: null }; x.n = r.n; x.at = r.last_at; map.set(r.key, x); }
    setRows([...map.values()]); setDone(false); setBusy(""); setMsg("");
  };
  useEffect(() => { void listAll(); }, []); // eslint-disable-line
  const removeOne = async (k: string) => {
    if (!confirm("이 구성을 목록에서 지울까요? 등록된 물질이면 등록이 해제되고 등록한 사람에게 알림이 가요. 되돌릴 수 없어요.")) return;
    const r = await call<Row>("POST", "/api/staff/virtual/purge", { keys: [k] });
    if (!r.ok) { setMsg(r.error); return; }
    setRows((rows ?? []).filter((x) => x.key !== k)); setMsg("지웠어요.");
  };
  const collect = async () => {
    setBusy("진행 기록에서 모으는 중…");
    const r = await call<Row>("POST", "/api/staff/virtual/collect");
    setBusy(""); setMsg(r.ok ? `로그인한 플레이어 기록에서 가상 물질 구성 ${r.data.found}개를 모았어요.` : r.error);
  };
  const recheck = async () => {
    setBusy("자료를 불러오는 중…"); setMsg("");
    await ensureExtra();
    const reg = await call<Row>("GET", "/api/staff/virtual/keys");
    const seen = await call<Row>("GET", "/api/staff/virtual/seen");
    if (!reg.ok || !seen.ok) { setBusy(""); setMsg(reg.ok ? (seen as any).error : (reg as any).error); return; }
    const map = new Map<string, Audit>();
    for (const r of reg.data.rows as Row[]) map.set(r.key, { key: r.key, name: r.name, registered: true, n: 0, at: "", why: null });
    for (const r of seen.data.rows as Row[]) { const a = map.get(r.key) ?? { key: r.key, registered: false, n: 0, at: "", why: null }; a.n = r.n; a.at = r.last_at; map.set(r.key, a); }
    const list = [...map.values()];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!realOfKey(a.key)) { try { a.why = recheckVirtual(countsOfKey(a.key)); } catch { a.why = "검사 중 오류"; } }
      if (i % 20 === 0) { setBusy(`재검사 중… ${i + 1}/${list.length}`); await new Promise((r) => setTimeout(r, 0)); }
    }
    setBusy(""); setRows(list); setDone(true); setOnly("fail");
    const fails = list.filter((a) => a.why).length;
    setMsg(`${list.length}개 구성을 다시 검사했어요. 탈락 ${fails}개.`);
  };
  const purge = async () => {
    const keys = (rows ?? []).filter((a) => a.why).map((a) => a.key);
    if (!keys.length || !confirm(`탈락한 ${keys.length}개 구성을 정리할까요? 등록된 것은 등록이 해제되고 등록한 사람에게 알림이 가요. 되돌릴 수 없어요.`)) return;
    setBusy("정리하는 중…");
    let reg = 0;
    for (let i = 0; i < keys.length; i += 500) {
      const r = await call<Row>("POST", "/api/staff/virtual/purge", { keys: keys.slice(i, i + 500) });
      if (!r.ok) { setBusy(""); setMsg(r.error); return; }
      reg += r.data.registered;
    }
    setBusy(""); setMsg(`${keys.length}개 구성을 정리했어요(등록 해제 ${reg}건, 알림 전송). 플레이어 도감은 각자 접속할 때 같은 검사로 정리돼요.`);
    setRows((rows ?? []).filter((a) => !a.why));
  };
  const shown = (rows ?? []).filter((a) => (only === "fail" ? a.why : only === "unreg" ? !a.registered : true)).slice(0, 300);
  return (
    <section className="adm-card" style={{ display: "block", marginBottom: 16 }}>
      <b>플레이어가 발견한 가상 물질</b>
      <p className="cdx-note">열 때마다 로그인한 플레이어 기록에서 모아 전체를 보여 줘요. 목록에서 바로 삭제할 수 있고, 아래 "전체 재검사"로 지금 규칙에 맞는지 확인할 수도 있어요. 플레이어 도감에서 모인 구성(이름을 붙여 등록하지 않은 것 포함)과 등록된 물질을 지금 규칙으로 다시 검사해요. 통과하지 못한 것은 정리해서 알림을 보낼 수 있어요.</p>
      <div className="adm-btns">
        <button type="button" className="btn-sm" disabled={!!busy} onClick={() => void collect()}>진행 기록에서 모으기</button>
        <button type="button" className="btn-main" disabled={!!busy} onClick={() => void recheck()}>전체 재검사</button>
        {canDelete && rows && rows.some((a) => a.why) && <button type="button" className="btn-main set-danger" disabled={!!busy} onClick={() => void purge()}>탈락 구성 정리 + 알림</button>}
      </div>
      {busy && <p role="status" className="cdx-note">{busy}</p>}{msg && <p role="status" className="cdx-note">{msg}</p>}
      {rows && (
        <>
          <div className="cdx-bar"><select className="field cdx-sort" value={only} onChange={(e) => setOnly(e.target.value as any)} aria-label="보기"><option value="fail">탈락만</option><option value="unreg">미등록만</option><option value="all">전체</option></select></div>
          {shown.length === 0 ? <p className="cdx-empty">보여 줄 구성이 없어요.</p> : (
            <ul className="cdx-list">{shown.map((a) => (
              <li key={a.key} className="adm-row2"><span><b>{a.name ?? "이름 없음"}</b> <small>{hill(countsOfKey(a.key))} · {a.registered ? "등록됨" : "미등록"}{a.n ? ` · 발견 ${a.n}회` : ""}{a.at ? ` · ${when(a.at)}` : ""}</small>{a.why ? <small className="adm-hid"> · 탈락: {a.why}</small> : done ? <small> · 통과</small> : null}</span>{canDelete && <button type="button" className="btn-sm set-danger" onClick={() => void removeOne(a.key)}>삭제</button>}</li>))}</ul>
          )}
        </>
      )}
    </section>
  );
}

function Virtuals() {
  const [q, setQ] = useState("");
  const [state, setState] = useState("");
  const { rows, extra, err, load } = useList(`/api/staff/virtual?q=${encodeURIComponent(q)}&state=${state}`);
  const [msg, setMsg] = useState("");
  const [conf, setConf] = useState<Row | null>(null);
  const [typed, setTyped] = useState("");
  const act = async (fn: () => Promise<{ ok: boolean; error?: string }>) => { const r = await fn(); setMsg(r.ok ? "처리했어요." : r.error ?? ""); if (r.ok) { setConf(null); void load(); } };
  const hide = (key: string) => { const reason = prompt("숨기는 이유를 적어 주세요."); if (reason) void act(() => call("POST", `/api/staff/virtual/${encodeURIComponent(key)}/hide`, { reason }) as any); };
  const openDelete = async (key: string) => { const r = await call<Row>("GET", `/api/staff/virtual/${encodeURIComponent(key)}/impact`); if (r.ok) { setConf(r.data); setTyped(""); } else setMsg(r.error); };
  return (
    <div>
      <VirtualAudit canDelete={!!extra.canDelete} />
      <div className="cdx-bar">
        <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·만든 사람·화학식으로 찾기" aria-label="가상 물질 검색" />
        <select className="field cdx-sort" value={state} onChange={(e) => setState(e.target.value)} aria-label="상태"><option value="">전체</option><option value="shown">보임</option><option value="hidden">숨김</option></select>
      </div>
      <Err m={err} />{msg && <p role="status" className="cdx-note">{msg}</p>}
      {rows === null ? <p className="cdx-empty">불러오는 중…</p> : rows.length === 0 ? <p className="cdx-empty">등록된 가상 물질이 없어요.</p> : (
        <ul className="cdx-list">{rows.map((r) => (
          <li key={r.key} className="adm-row2">
            <span><b>{r.name}</b> <small>{r.formula} · 만든 사람 {r.creator} · {when(r.at)}</small>{r.hidden && <small className="adm-hid"> · 숨김: {r.reason}</small>}</span>
            <span className="adm-btns">
              {r.hidden ? <button type="button" className="btn-sm" onClick={() => void act(() => call("POST", `/api/staff/virtual/${encodeURIComponent(r.key)}/restore`) as any)}>다시 보이기</button> : <button type="button" className="btn-sm" onClick={() => hide(r.key)}>숨기기</button>}
              {extra.canDelete && <button type="button" className="btn-sm set-danger" onClick={() => void openDelete(r.key)}>강제 삭제</button>}
            </span>
          </li>))}</ul>
      )}
      {conf && (
        <div className="adm-confirm" role="alertdialog" aria-label="강제 삭제 확인">
          <p><b>{conf.name}</b>을(를) 완전히 삭제할까요? 알림 {conf.notices}건이 함께 지워지고, 이 물질을 가진 플레이어 기록 {conf.players}건에 이름이 남을 수 있어요. 되돌릴 수 없어요.</p>
          <label htmlFor="del-n" className="adm-lbl">확인을 위해 물질 이름을 그대로 적어 주세요</label>
          <input id="del-n" className="field" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <div className="adm-btns"><button type="button" className="btn-main set-danger" disabled={typed.trim() !== conf.name} onClick={() => void act(() => call("DELETE", `/api/staff/virtual/${encodeURIComponent(conf.key)}`, { confirmName: typed }) as any)}>삭제</button><button type="button" className="btn-ghost" onClick={() => setConf(null)}>취소</button></div>
        </div>
      )}
    </div>
  );
}

function Review() {
  const [all, setAll] = useState(false);
  const { rows, err, load } = useList(`/api/staff/review${all ? "?acked=1" : ""}`);
  return (
    <div>
      <label className="adm-chk"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> 확인한 항목도 보기</label>
      <p className="cdx-note">지금 규칙에 걸리는 예전 이름·닉네임이에요. 자동으로 지우지 않아요. 확인하면 목록에서 빠져요.</p>
      <Err m={err} />
      {rows === null ? <p className="cdx-empty">불러오는 중…</p> : rows.length === 0 ? <p className="cdx-empty">검토할 항목이 없어요.</p> : (
        <ul className="cdx-list">{rows.map((r) => (
          <li key={`${r.kind}:${r.ref}`} className="adm-row2"><span><b>{r.label}</b> <small>{r.kind === "virtual" ? "가상 물질" : "닉네임"} · {r.why.join(", ")}{r.formula ? ` · ${r.formula}` : ""}</small></span>
            <button type="button" className="btn-sm" onClick={async () => { await call("POST", "/api/staff/review/ack", { kind: r.kind, ref: r.ref, undo: r.acked }); void load(); }}>{r.acked ? "확인 취소" : "확인함"}</button></li>))}</ul>
      )}
    </div>
  );
}

const SK: Record<string, string> = { warn: "경고", limit: "이용 제한", delete: "계정 삭제" };
function Sanctions({ pid, canDelete, onChanged }: { pid: string; canDelete: boolean; onChanged: () => void }) {
  const [d, setD] = useState<Row | null>(null);
  const [reason, setReason] = useState("");
  const [hours, setHours] = useState("24");
  const [confirmId, setConfirmId] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const load = useCallback(async () => { const r = await call<Row>("GET", `/api/staff/players/${pid}/sanctions`); if (r.ok) setD(r.data); else setErr(r.error); }, [pid]);
  useEffect(() => { void load(); }, [load]);
  const act = async (path: string, body: unknown, done: string, ask?: string) => {
    if (ask && !confirm(ask)) return;
    const r = await call<Row>("POST", `/api/staff/players/${pid}/${path}`, body);
    if (r.ok) { setMsg(done); setErr(""); setReason(""); setConfirmId(""); void load(); onChanged(); } else { setErr(r.error); setMsg(""); }
  };
  return (
    <div className="adm-form">
      <h4>플레이어 관리</h4>
      {d?.gone && <p role="alert" className="adm-err">삭제된 계정이에요.</p>}
      {d?.limitUntil && <p role="status" className="cdx-note">이용 제한 중: {String(d.limitUntil).startsWith("9999") ? "영구" : when(d.limitUntil)}</p>}
      <input className="field" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="사유 (플레이어에게 보여요)" aria-label="제재 사유" />
      <div className="cdx-bar" role="group" aria-label="제재 동작">
        <button type="button" className="btn-sm" onClick={() => void act("warn", { reason }, "경고를 보냈어요. 플레이어가 다음에 접속하면 알림창으로 보여요.")}>경고 주기</button>
        <select className="field" value={hours} onChange={(e) => setHours(e.target.value)} aria-label="제한 기간">
          <option value="1">1시간</option><option value="24">1일</option><option value="72">3일</option><option value="168">7일</option><option value="720">30일</option><option value="0">영구</option>
        </select>
        <button type="button" className="btn-sm" onClick={() => void act("limit", { reason, hours: Number(hours) }, "이용을 제한했어요.", "이 플레이어의 이용을 제한할까요? 제한 중에는 진행 저장·가상 물질 등록·랭킹 반영이 막혀요.")}>이용 제한</button>
        {d?.limitUntil && <button type="button" className="btn-sm" onClick={() => void act("unlimit", {}, "이용 제한을 풀었어요.")}>제한 풀기</button>}
      </div>
      <div className="cdx-bar">
        <span className="cdx-note">랭킹 이름: {d?.rankForced ? `운영진이 가림 (${d.rankReason})` : d?.rankSelf ? "본인이 가림" : "공개"}</span>
        {d?.rankForced
          ? <button type="button" className="btn-sm" onClick={() => void act("rank-hide", { hide: false }, "랭킹 이름을 다시 보이게 했어요.")}>이름 다시 보이기</button>
          : <button type="button" className="btn-sm" onClick={() => void act("rank-hide", { hide: true, reason }, "랭킹에서 이름을 강제로 가렸어요.", "이 플레이어의 이름을 랭킹에서 가릴까요? 본인은 풀 수 없어요.")}>랭킹 이름 강제 가리기</button>}
      </div>
      {canDelete && !d?.gone && (
        <div className="cdx-bar">
          <input className="field" value={confirmId} onChange={(e) => setConfirmId(e.target.value)} placeholder={`확인: ${pid} 입력`} aria-label="계정 삭제 확인" />
          <button type="button" className="btn-sm" onClick={() => void act("delete", { reason, confirm: confirmId }, "계정 기록을 삭제했어요.", "이 계정의 진행·랭킹·등록한 가상 물질을 지우고 더는 저장하지 못하게 해요. 되돌릴 수 없어요. 계속할까요?")}>계정 삭제</button>
        </div>
      )}
      <p className="cdx-note">계정 삭제는 서버에 저장된 기록을 지우고 이 계정의 저장을 막는 것이고, 구글 로그인 자체는 남아요.</p>
      <Err m={err} />{msg && <p role="status" className="cdx-note">{msg}</p>}
      <ul className="cdx-list">{(d?.rows ?? []).map((s: Row) => <li key={s.id}><b>{SK[s.kind] ?? s.kind}</b>{s.kind === "limit" ? ` (${String(s.until).startsWith("9999") ? "영구" : `~${when(s.until)}`}${s.revoked ? ", 해제됨" : ""})` : ""} · {s.reason} <small>{s.by_name} · {when(s.created_at)}</small></li>)}</ul>
    </div>
  );
}

function Players() {
  const { me } = useMe();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("seen");
  const [review, setReview] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [more, setMore] = useState(false);
  const [need, setNeed] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<Row | null>(null);
  const load = async (off: number, keep = false) => {
    setBusy(true);
    const r = await call<Row>("GET", `/api/staff/players?q=${encodeURIComponent(q)}&sort=${sort}&review=${review ? 1 : 0}&off=${off}`);
    setBusy(false);
    if (r.ok) { setRows((cur) => (off ? [...cur, ...r.data.rows] : r.data.rows)); setMore(!!r.data.more); setNeed(r.data.need ?? ""); setErr(""); } else setErr(r.error);
    if (!off && !keep) setInfo(null);
  };
  useEffect(() => { void load(0); }, [sort, review]); // eslint-disable-line
  const search = (e: React.FormEvent) => { e.preventDefault(); void load(0); };
  const open = async (pid: string) => {
    const reason = prompt("플레이어 정보를 여는 이유를 5자 이상 적어 주세요. 연 기록이 남아요.");
    if (!reason) return;
    const r = await call<Row>("POST", `/api/staff/players/${pid}/open`, { reason });
    if (r.ok) { setInfo(r.data); setErr(""); } else setErr(r.error);
  };
  return (
    <div>
      <form onSubmit={search} className="cdx-bar"><input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="닉네임이나 플레이어 ID (비우면 전체 목록)" aria-label="플레이어 검색" /><button className="btn-main" type="submit">검색</button></form>
      <div className="cdx-bar" role="group" aria-label="목록 보기 설정">
        <label>정렬 <select className="field" value={sort} onChange={(e) => setSort(e.target.value)}><option value="seen">최근 접속 순</option><option value="joined">가입 최신 순</option><option value="name">닉네임 순</option></select></label>
        <label className="cdx-check"><input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} /> 닉네임 검토 필요만</label>
      </div>
      <Err m={err} />{need && <p className="cdx-note">{need}</p>}
      <p className="cdx-note">{rows.length}명{more ? " 이상" : ""} · 이름 옆 정보 열기는 이유를 적어야 열리고, 연 기록이 남아요.</p>
      <div className="adm-table" role="table" aria-label="플레이어 목록">
        <div className="adm-trow adm-thead" role="row"><span role="columnheader">닉네임</span><span role="columnheader">플레이어 ID</span><span role="columnheader">가입</span><span role="columnheader">마지막 접속</span><span role="columnheader">상태</span><span role="columnheader" /></div>
        {rows.map((r) => (
          <div key={r.playerId} className="adm-trow" role="row">
            <span role="cell"><b>{r.nickname}</b></span><span role="cell"><small>{r.playerId}</small></span><span role="cell">{when(r.joinedAt)}</span><span role="cell">{when(r.lastSeen)}</span>
            <span role="cell">{r.status}</span><span role="cell"><button type="button" className="btn-sm" onClick={() => void open(r.playerId)}>정보 열기</button></span>
          </div>
        ))}
        {!rows.length && !busy && !need && <p className="cdx-note">조건에 맞는 플레이어가 없어요.</p>}
      </div>
      {more && <button type="button" className="btn-ghost" disabled={busy} onClick={() => void load(rows.length)}>{busy ? "불러오는 중…" : "더 보기"}</button>}
      {info && <div className="adm-detail"><h3>{info.nickname} · {info.playerId}</h3><p className="cdx-note">상태 {info.status} · 가입 {when(info.joinedAt)} · 마지막 접속 {when(info.lastSeen)} · 등록한 가상 물질 {info.virtualCount}개 · 제보 {info.reportIds.length ? info.reportIds.map((x: number) => `#${x}`).join(", ") : "없음"}</p>{can(me, "player.sanction") && <Sanctions pid={info.playerId} canDelete={can(me, "player.delete")} onChanged={() => void load(0, true)} />}</div>}
    </div>
  );
}

function Site() {
  const [f, setF] = useState({ notice: "", noticeOn: false, lockOn: false, lockMsg: "" });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => { void call<Row>("GET", "/api/staff/site").then((r) => { if (r.ok) setF({ notice: r.data.notice, noticeOn: r.data.noticeOn, lockOn: r.data.lockOn, lockMsg: r.data.lockMsg }); else setErr(r.error); }); }, []);
  const [pop, setPop] = useState("");
  useEffect(() => { void call<Row>("GET", "/api/staff/site/popup").then((r) => { if (r.ok) setPop(r.data.text); }); }, []);
  const sendPop = async () => {
    const r = await call<Row>("PUT", "/api/staff/site/popup", { text: pop });
    if (r.ok) { setMsg(pop.trim() ? "알림창을 보냈어요. 접속 중인 플레이어에게 1분 안에 한 번씩 떠요." : "알림창을 내렸어요."); setErr(""); } else { setErr(r.error); setMsg(""); }
  };
  const delNotice = async () => {
    if (!confirm("공지(맨 위 띠와 알림창)를 모두 지울까요?")) return;
    const r = await call<Row>("DELETE", "/api/staff/site/notice");
    if (r.ok) { setF((x) => ({ ...x, notice: "", noticeOn: false })); setPop(""); setMsg("공지를 지웠어요."); setErr(""); } else { setErr(r.error); setMsg(""); }
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.lockOn && !confirm("접속 막기를 켜면 운영 화면을 뺀 모든 화면이 점검 안내로 바뀌어요. 저장할까요?")) return;
    const r = await call<Row>("PUT", "/api/staff/site", f);
    if (r.ok) { setMsg("저장했어요. 플레이어 화면에는 1분 안에 반영돼요."); setErr(""); } else { setErr(r.error); setMsg(""); }
  };
  return (
    <form onSubmit={save} className="adm-form">
      <h3>공지사항</h3>
      <label className="cdx-check"><input type="checkbox" checked={f.noticeOn} onChange={(e) => setF({ ...f, noticeOn: e.target.checked })} /> 화면 맨 위에 공지 보이기</label>
      <textarea className="field" rows={3} maxLength={300} value={f.notice} onChange={(e) => setF({ ...f, notice: e.target.value })} placeholder="예: 오늘 밤 12시에 점검이 있어요." aria-label="공지 내용" />
      <button type="button" className="btn-ghost" onClick={() => void delNotice()}>공지 모두 지우기</button>
      <h3>공지 알림창</h3>
      <textarea className="field" rows={3} maxLength={500} value={pop} onChange={(e) => setPop(e.target.value)} placeholder="플레이어 화면 가운데에 한 번 뜨는 알림이에요. 비우고 보내면 내려요." aria-label="알림창 내용" />
      <button type="button" className="btn-ghost" onClick={() => void sendPop()}>알림창 보내기</button>
      <h3>접속 막기(점검)</h3>
      <label className="cdx-check"><input type="checkbox" checked={f.lockOn} onChange={(e) => setF({ ...f, lockOn: e.target.checked })} /> 플레이어 접속 막기</label>
      <textarea className="field" rows={3} maxLength={300} value={f.lockMsg} onChange={(e) => setF({ ...f, lockMsg: e.target.value })} placeholder="점검 안내 문구 (비우면 기본 문구)" aria-label="점검 안내 문구" />
      <p className="cdx-note">접속을 막아도 이 운영 화면은 그대로 열려요. 켜고 끈 기록은 감사 기록에 남아요.</p>
      <Err m={err} />{msg && <p role="status" className="cdx-note">{msg}</p>}
      <button className="btn-main" type="submit">저장</button>
    </form>
  );
}

function UpdateEdit() {
  const { extra, err, load } = useList("/api/update-edits");
  const edits = (extra.edits ?? []) as { version: string; deleted: boolean; title: string; items: { kind: string; text: string }[] }[];
  const [open, setOpen] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const [e2, setE2] = useState("");
  const shown = RELEASES.map((r) => { const e = edits.find((x) => x.version === r.version); return { ...r, title: e?.title || r.title, items: e?.items.length ? e.items : r.items, deleted: !!e?.deleted, edited: !!e }; });
  const begin = (r: (typeof shown)[number]) => { setOpen(r.version); setTitle(r.title); setText(r.items.map((n) => `${n.kind === "new" ? "새" : n.kind === "fix" ? "고침" : "개선"}: ${n.text}`).join("\n")); setMsg(""); setE2(""); };
  const parse = () => text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const m = /^(새|고침|개선)\s*[:：]\s*(.*)$/.exec(l); return { kind: m ? (m[1] === "새" ? "new" : m[1] === "고침" ? "fix" : "better") : "better", text: m ? m[2] : l }; });
  const put = async (v: string, body: unknown, done: string) => { const r = await call<Row>("PUT", `/api/staff/updates/${v}`, body); if (r.ok) { setMsg(done); setE2(""); setOpen(""); void load(); } else setE2(r.error); };
  const restore = async (v: string) => { const r = await call<Row>("DELETE", `/api/staff/updates/${v}`); if (r.ok) { setMsg("원래 기록으로 되돌렸어요."); void load(); } else setE2(r.error); };
  return (
    <div>
      <p className="cdx-note">앱에 들어 있는 업데이트 기록을 고치거나 숨겨요. 고친 내용은 플레이어의 '업데이트 내역'에 바로 보이고, 언제든 원래대로 되돌릴 수 있어요.</p>
      <Err m={err || e2} />{msg && <p role="status" className="cdx-note">{msg}</p>}
      <ul className="cdx-list">
        {shown.map((r) => (
          <li key={r.version} className="adm-row2">
            <span><b>v{r.version}</b> {r.title}{r.deleted && " (숨김)"}{r.edited && !r.deleted && " (고침)"} <small>{r.date}</small></span>
            <span>
              <button type="button" className="btn-sm" onClick={() => begin(r)}>고치기</button>{" "}
              {r.deleted ? null : <button type="button" className="btn-sm" onClick={() => { if (confirm(`v${r.version} 기록을 플레이어 화면에서 숨길까요?`)) void put(r.version, { deleted: true }, "기록을 숨겼어요."); }}>삭제</button>}{" "}
              {r.edited && <button type="button" className="btn-sm" onClick={() => void restore(r.version)}>되돌리기</button>}
            </span>
          </li>
        ))}
      </ul>
      {open && (
        <div className="adm-detail">
          <h3>v{open} 고치기</h3>
          <input className="field" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} aria-label="제목" />
          <textarea className="field" rows={8} value={text} onChange={(e) => setText(e.target.value)} aria-label="내용" />
          <p className="cdx-note">한 줄에 항목 하나예요. 줄 앞에 '새:', '개선:', '고침:'을 붙이면 종류가 정해져요.</p>
          <button type="button" className="btn-main" onClick={() => void put(open, { title, items: parse() }, "저장했어요.")}>저장</button>{" "}
          <button type="button" className="btn-ghost" onClick={() => setOpen("")}>닫기</button>
        </div>
      )}
    </div>
  );
}

const ROLES: [string, string][] = [["super", "총관리자"], ["admin", "운영 관리자"], ["content", "콘텐츠 개발자"], ["qa", "QA 테스터"]];
function Members() {
  const { rows, err, load } = useList("/api/staff/members");
  const [f, setF] = useState({ name: "", email: "", role: "qa" });
  const [msg, setMsg] = useState("");
  const [link, setLink] = useState("");
  const act = async (p: Promise<any>) => { const r = await p; setMsg(r.ok ? "처리했어요." : r.error); if (r.ok) void load(); return r; };
  const invite = async (e: React.FormEvent) => { e.preventDefault(); const r = await act(call<Row>("POST", "/api/staff/invites", f)); if (r.ok) { setLink(`${location.origin}/admin?invite=${r.data.token}`); setF({ ...f, name: "", email: "" }); } };
  return (
    <div>
      <form onSubmit={invite} className="adm-form">
        <label>이름<input className="field" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
        <label>구글 이메일<input className="field" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></label>
        <label>등급<select className="field" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <button className="btn-main" type="submit">초대 링크 만들기</button>
      </form>
      {link && <p className="adm-link" role="status">초대 링크(7일 안에 한 번만 쓸 수 있어요. 지금 복사해 전해 주세요): <code>{link}</code> <button type="button" className="btn-sm" onClick={() => void navigator.clipboard?.writeText(link)}>복사</button></p>}
      <Err m={err} />{msg && <p role="status" className="cdx-note">{msg}</p>}
      {rows === null ? <p className="cdx-empty">불러오는 중…</p> : (
        <ul className="cdx-list">{rows.map((r) => (
          <li key={`${r.kind}${r.id}`} className="adm-row2"><span><b>{r.name}</b> <small>{r.roleLabel} · {r.statusLabel} · {r.emailMasked} · {when(r.at)}</small></span>
            <span className="adm-btns">
              {r.kind === "member" && r.status === "active" && <>
                <select className="field" aria-label={`${r.name} 등급`} value={r.role} onChange={(e) => void act(call("POST", `/api/staff/members/${r.id}/role`, { role: e.target.value }))}>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <button type="button" className="btn-sm set-danger" onClick={() => confirm(`${r.name}님의 운영 권한을 회수할까요?`) && void act(call("POST", `/api/staff/members/${r.id}/revoke`))}>회수</button></>}
              {r.kind === "invite" && r.status === "pending" && <button type="button" className="btn-sm" onClick={() => void act(call("POST", `/api/staff/invites/${r.id}/cancel`))}>초대 취소</button>}
              {r.kind === "invite" && r.status !== "pending" && <button type="button" className="btn-sm" onClick={async () => { const x = await act(call<Row>("POST", `/api/staff/invites/${r.id}/reissue`)); if (x.ok) setLink(`${location.origin}/admin?invite=${x.data.token}`); }}>다시 초대</button>}
            </span></li>))}</ul>
      )}
    </div>
  );
}

function Audit() {
  const { rows, extra, err } = useList("/api/staff/audit");
  return (
    <div><Err m={err} />
      {rows === null ? <p className="cdx-empty">불러오는 중…</p> : rows.length === 0 ? <p className="cdx-empty">기록이 없어요.</p> : (
        <ul className="cdx-list">{rows.map((r) => <li key={r.id} className="adm-row2"><span><b>{r.action}</b> <small>{r.actor} ({r.roleThen}{r.roleNow && r.roleNow !== r.roleThen ? ` → 지금 ${r.roleNow}` : ""}) · {r.target} {r.detail && `· ${r.detail}`} · {when(r.at)}</small></span></li>)}</ul>
      )}
      {extra.more && <p className="cdx-note">최근 40건만 보여요.</p>}
    </div>
  );
}

function Setup({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  return (
    <form className="adm-form" onSubmit={async (e) => { e.preventDefault(); const r = await call("POST", "/api/staff/bootstrap", { password: pw, name }); if (r.ok) onDone(); else setErr(r.error); }}>
      <p>아직 총관리자가 없어요. 설정 &gt; 환경 변수에 넣어 둔 비밀번호를 알면, 지금 로그인한 구글 계정을 최초 총관리자로 지정할 수 있어요. 한 번만 할 수 있어요.</p>
      <label>표시 이름<input className="field" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>비밀번호<input className="field" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" /></label>
      <Err m={err} /><button className="btn-main" type="submit">총관리자로 지정</button>
    </form>
  );
}

function Invite({ token, onDone }: { token: string; onDone: () => void }) {
  const [info, setInfo] = useState<Row | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { void call<Row>("POST", "/api/staff/invites/peek", { token }).then((r) => (r.ok ? setInfo(r.data) : setErr(r.error))); }, [token]);
  const accept = async () => { const r = await call("POST", "/api/staff/invites/accept", { token }); if (r.ok) { history.replaceState(null, "", "/admin"); onDone(); } else setErr(r.error); };
  return (
    <div className="adm-form"><Err m={err} />
      {info && <><p><b>{info.name}</b>님을 <b>{info.roleLabel}</b>로 초대했어요. ({info.emailMasked})</p>
        {info.status === "pending" ? <button className="btn-main" onClick={() => void accept()}>초대 수락</button> : <p>이 초대는 쓸 수 없어요 ({info.status === "expired" ? "만료됨" : info.status === "accepted" ? "이미 사용함" : "취소됨"}).</p>}</>}
    </div>
  );
}

export default function Admin() {
  const { user } = useAccount();
  const { me, loading, refresh } = useMe();
  const [tab, setTab] = useState("overview");
  const token = new URLSearchParams(location.search).get("invite") ?? "";
  const TABS: [string, string, string | null][] = [["overview", "한눈에 보기", "bug.read"], ["bugs", "제보", "bug.read"], ["virtual", "가상 물질", "virtual.review"], ["review", "검토 목록", "virtual.review"], ["players", "플레이어", "player.search"], ["site", "공지·점검", "site.manage"], ["upd", "업데이트 기록", "update.edit"], ["staff", "운영진", "staff.manage"], ["audit", "감사 기록", "audit.read"]];
  const shown = TABS.filter(([, , p]) => !p || can(me, p));
  let body: ReactNode;
  if (!user) body = <div className="adm-form"><p>운영 화면은 로그인한 운영진만 열 수 있어요.</p><button className="btn-main" onClick={() => openAuth("in")}>구글로 로그인</button></div>;
  else if (loading && !me) body = <p role="status">불러오는 중…</p>;
  else if (token) body = <Invite token={token} onDone={() => { void refresh(); }} />;
  else if (!me?.staff) body = me?.setupOpen ? <Setup onDone={() => void refresh()} /> : <p>이 계정에는 운영 권한이 없어요. 운영진에게 초대를 요청해 주세요.</p>;
  else {
    const cur = shown.some(([id]) => id === tab) ? tab : shown[0]?.[0];
    body = (
      <>
        <div className="cdx-tabs adm-tabs" role="tablist" aria-label="운영 메뉴">{shown.map(([id, l]) => <Tab key={id} id={id} cur={cur} set={setTab}>{l}</Tab>)}</div>
        {cur === "overview" && <Overview />}{cur === "bugs" && <Bugs />}{cur === "virtual" && <Virtuals />}{cur === "review" && <Review />}
        {cur === "players" && <Players />}{cur === "staff" && <Members />}{cur === "audit" && <Audit />}{cur === "site" && <Site />}{cur === "upd" && <UpdateEdit />}
      </>
    );
  }
  return (
    <div className="adm">
      <header className="adm-hdr"><h1>원소공방 운영</h1>{me?.staff && <span className="cdx-note">{me.staff.name} · {me.staff.roleLabel}</span>}<a className="btn-ghost" href="/">게임으로 돌아가기</a></header>
      {body}
      <AuthDialog />
    </div>
  );
}
