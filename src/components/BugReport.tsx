import { type ClipboardEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { call } from "../game/api";
import { useAccount } from "../game/account";
import { IS_TEST, RELEASES } from "../game/updates";
import { type Photo, shrinkPhoto } from "../lib/shrinkPhoto";

export const KINDS = [
  ["screen", "화면이 이상해요"],
  ["judge", "조합 결과가 이상해요"],
  ["data", "물질 정보가 틀렸어요"],
  ["account", "로그인·등록 문제"],
  ["other", "그 밖의 문제"],
] as const;

const MAX_PHOTOS = 3;

const contextText = () =>
  [`${window.innerWidth}x${window.innerHeight}`, IS_TEST ? "테스트 서버" : "본서버", `v${RELEASES[0]?.version ?? "?"}`, navigator.userAgent.slice(0, 160)].join(" · ");

function Form({ onClose, onMine }: { onClose: () => void; onMine: () => void }) {
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("screen");
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState("");
  const [drag, setDrag] = useState(false);
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [kept, setKept] = useState(0);
  const [sentCount, setSentCount] = useState(0);
  const [err, setErr] = useState("");
  const [code, setCode] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  const addFiles = async (list: ArrayLike<File> | null | undefined) => {
    const all = Array.from(list ?? []);
    const files = all.filter((f) => f.type.startsWith("image/"));
    if (busy || !all.length) return;
    if (!files.length) return setPhotoErr("사진 파일만 붙일 수 있어요. JPG나 PNG 사진을 골라 주세요.");
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) return setPhotoErr(`사진은 ${MAX_PHOTOS}장까지 붙일 수 있어요.`);
    setBusy(true);
    setPhotoErr("");
    const added: Photo[] = [];
    let failed = 0;
    for (const f of files.slice(0, room)) {
      try {
        added.push({ ...(await shrinkPhoto(f)), id: ++seq.current });
      } catch {
        failed++;
      }
    }
    setPhotos((p) => [...p, ...added]);
    setPhotoErr(failed ? "읽지 못한 사진이 있어요. JPG나 PNG 사진을 골라 주세요." : files.length > room ? `사진은 ${MAX_PHOTOS}장까지 붙일 수 있어요.` : "");
    setBusy(false);
  };

  const onPaste = (e: ClipboardEvent<HTMLFormElement>) => {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    void addFiles(files);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (state === "sending" || busy) return;
    if (message.trim().length < 5) {
      setErr("어떤 문제인지 조금만 더 적어 주세요.");
      area.current?.focus();
      return;
    }
    setState("sending");
    setErr("");
    try {
      const r = await call<{ photos?: number; code?: string }>("POST", "/api/bug", { kind, message, contact, context: contextText(), photos: photos.map((p) => p.data) });
      if (r.ok) {
        setSentCount(photos.length);
        setKept(r.data.photos ?? 0);
        setCode(r.data.code ?? "");
        return setState("done");
      }
      setErr(r.error);
    } catch {
      setErr("인터넷 연결을 확인하고 다시 해 주세요.");
    }
    setState("idle");
  };

  if (state === "done")
    return (
      <div>
        <p className="text-[16px] font-semibold text-[#0f1f30]">제보해 주셔서 고마워요.</p>
        <p className="mt-2 text-[14px] leading-relaxed text-[#2a3a4d]">
          보내 주신 내용은 만든 사람이 읽고 고쳐 나갈게요. 고쳐지면 '업데이트 내역'에 적혀요.
          {sentCount > 0 && kept === sentCount && ` 사진 ${kept}장도 함께 받았어요.`}
        </p>
        {sentCount > 0 && kept < sentCount && (
          <p className="mt-2 text-[14px] leading-relaxed text-[#9a3412]">글은 받았지만 사진은 지금 저장하지 못했어요. 나중에 사진만 다시 보내 주세요.</p>
        )}
        {code && <p className="mt-3 rounded-xl bg-[#eef4ff] p-3 text-[14px] leading-relaxed text-[#1f3f8f]">로그인하지 않고 보내서 조회 코드를 드려요. 답변을 보려면 꼭 적어 두세요: <b className="font-mono tracking-wider">{code}</b></p>}
        <div className="mt-4 flex gap-2"><button type="button" className="btn-main" onClick={onClose}>닫기</button><button type="button" className="btn-ghost" onClick={onMine}>내 제보 보기</button></div>
      </div>
    );

  return (
    <form onSubmit={submit} onPaste={onPaste}>
      <fieldset className="bug-kinds">
        <legend className="text-[13px] font-semibold text-[#3b4c60]">어떤 문제인가요?</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {KINDS.map(([k, label]) => (
            <label key={k} className={`bug-kind ${kind === k ? "bug-kind-on" : ""}`}>
              <input type="radio" name="bug-kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="mt-4 block text-[13px] font-semibold text-[#3b4c60]" htmlFor="bug-msg">자세히 알려 주세요 <span aria-hidden="true">*</span></label>
      <textarea
        id="bug-msg"
        ref={area}
        className="field mt-1 min-h-[120px]"
        value={message}
        maxLength={2000}
        onChange={(e) => { setMessage(e.target.value); setErr(""); }}
        placeholder="예: 반코마이신 자세히 보기에서 수소 원자가 다른 원자와 겹쳐 보여요."
        aria-invalid={!!err}
        aria-describedby={err ? "bug-err" : undefined}
        required
      />
      <p className="mt-3 text-[13px] font-semibold text-[#3b4c60]" id="bug-photo-label">사진 (선택)</p>
      <div
        className={`bug-drop ${drag ? "bug-drop-on" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); }}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void addFiles(e.dataTransfer.files); }}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <button type="button" className="btn-ghost" onClick={() => fileRef.current?.click()} disabled={busy || photos.length >= MAX_PHOTOS} aria-describedby="bug-photo-help">사진 추가</button>
          <p id="bug-photo-help" className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-[#5b6c7f]">
            {MAX_PHOTOS}장까지 붙일 수 있어요. 컴퓨터에서는 사진을 끌어다 놓거나 붙여 넣어도 돼요.
          </p>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }}
        />
        {(photos.length > 0 || busy) && (
          <ul className="bug-photos" aria-labelledby="bug-photo-label">
            {photos.map((p, i) => (
              <li key={p.id} className="bug-photo">
                <img src={`data:image/jpeg;base64,${p.data}`} alt={`붙인 사진 ${i + 1}`} width={p.w} height={p.h} />
                <button type="button" className="bug-photo-x" aria-label={`사진 ${i + 1} 지우기`} onClick={() => { setPhotos((l) => l.filter((x) => x.id !== p.id)); setPhotoErr(""); }}>×</button>
              </li>
            ))}
            {busy && <li className="bug-photo bug-photo-wait" role="status">줄이는 중</li>}
          </ul>
        )}
        {photoErr && <p role="alert" className="mt-2 text-[13px] text-[#c0392b]">{photoErr}</p>}
      </div>
      <label className="mt-3 block text-[13px] font-semibold text-[#3b4c60]" htmlFor="bug-contact">연락처 (선택)</label>
      <input id="bug-contact" className="field mt-1" value={contact} maxLength={100} onChange={(e) => setContact(e.target.value)} placeholder="답을 받을 이메일이나 닉네임" autoComplete="off" />
      <p className="mt-3 text-[12.5px] leading-relaxed text-[#5b6c7f]">
        화면 크기와 브라우저 종류, 앱 버전이 함께 전해져요. 비밀번호나 개인정보는 적지 마세요. 사진에 이름이나 이메일이 보이면 가리고 올려 주세요. 사진은 보내기 전에 크기를 줄이고, 찍은 위치 같은 정보는 지워요.
      </p>
      {err && <p id="bug-err" role="alert" className="mt-2 text-[13px] text-[#c0392b]">{err}</p>}
      <div className="mt-4 flex gap-2">
        <button type="submit" className="btn-main" disabled={state === "sending" || busy}>{state === "sending" ? "보내는 중" : busy ? "사진 줄이는 중" : "제보 보내기"}</button>
        <button type="button" className="btn-ghost" onClick={onClose}>취소</button>
      </div>
    </form>
  );
}

type Msg = { id: number; kind: string; body: string; at: string; name: string; tag: string };
type Thread = { id: number; message: string; statusLabel: string; messages: Msg[] };
const when = (iso: string) => new Date(iso).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });

function Mine() {
  const { user } = useAccount();
  const [rows, setRows] = useState<{ id: number; preview: string; statusLabel: string; at: string; lastReply: number }[] | null>(null);
  const [t, setT] = useState<Thread | null>(null);
  const [code, setCode] = useState("");
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (user) void call<{ rows: any[] }>("GET", "/api/bug/mine").then((r) => (r.ok ? setRows(r.data.rows) : (setRows([]), setErr(r.error)))); }, [user]);
  const openId = async (id: number) => { const r = await call<Thread>("GET", `/api/bug/${id}/thread`); if (r.ok) { setT(r.data); setErr(""); } else setErr(r.error); };
  const lookup = async (e: FormEvent) => { e.preventDefault(); const r = await call<Thread>("POST", "/api/bug/lookup", { code }); if (r.ok) { setT(r.data); setErr(""); } else setErr(r.error); };
  const follow = async () => {
    if (!t) return;
    setBusy(true);
    const r = await call("POST", `/api/bug/${t.id}/follow`, { body: text, code: user ? undefined : code });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    setText(""); setErr("");
    const n = user ? await call<Thread>("GET", `/api/bug/${t.id}/thread`) : await call<Thread>("POST", "/api/bug/lookup", { code });
    if (n.ok) setT(n.data);
  };
  if (t)
    return (
      <div className="mine">
        <button type="button" className="btn-ghost" onClick={() => { setT(null); setErr(""); }}>목록으로</button>
        <h3 className="mt-3 text-[15px] font-bold">제보 #{t.id} · {t.statusLabel}</h3>
        <p className="mine-msg">{t.message}</p>
        <ul className="mine-thread" aria-label="주고받은 글">
          {t.messages.length === 0 && <li className="mine-wait">아직 답변이 없어요. 답이 달리면 여기에 보여요.</li>}
          {t.messages.map((m) => <li key={m.id} className={m.kind === "reply" ? "mine-reply" : ""}><small>{m.kind === "reply" ? `운영팀 답변${m.tag ? ` (${m.tag})` : ""}` : "내가 보낸 글"} · {m.name} · {when(m.at)}</small><p>{m.body}</p></li>)}
        </ul>
        <label htmlFor="mine-f" className="mt-3 block text-[13px] font-semibold text-[#3b4c60]">글 더 보내기</label>
        <textarea id="mine-f" className="field mt-1" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
        {err && <p role="alert" className="mt-1 text-[13px] text-[#c0392b]">{err}</p>}
        <button type="button" className="btn-main mt-2" disabled={busy || text.trim().length < 2} onClick={() => void follow()}>보내기</button>
      </div>
    );
  return (
    <div className="mine">
      {user ? (
        rows === null ? <p role="status">불러오는 중…</p> : rows.length === 0 ? <p className="text-[14px] text-[#5b6c7f]">로그인한 상태로 보낸 제보가 아직 없어요.</p> : (
          <ul className="mine-list">{rows.map((r) => <li key={r.id}><button type="button" onClick={() => void openId(r.id)}><b>#{r.id}</b> {r.preview}<small>{r.statusLabel}{r.lastReply ? " · 답변 있음" : ""} · {when(r.at)}</small></button></li>)}</ul>
        )
      ) : (
        <form onSubmit={lookup}>
          <p className="text-[14px] leading-relaxed text-[#2a3a4d]">로그인하지 않고 제보했다면, 제보 때 받은 조회 코드(영문·숫자 12자리)로 답변을 볼 수 있어요. 로그인하면 내 제보가 저절로 모여요.</p>
          <label htmlFor="mine-c" className="mt-3 block text-[13px] font-semibold text-[#3b4c60]">조회 코드</label>
          <div className="mt-1 flex gap-2"><input id="mine-c" className="field min-w-0 flex-1" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} /><button type="submit" className="btn-main">찾기</button></div>
        </form>
      )}
      {err && !t && <p role="alert" className="mt-2 text-[13px] text-[#c0392b]">{err}</p>}
    </div>
  );
}

export function BugReport({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<"new" | "mine">("new");
  return (
    <div>
      <div className="cdx-tabs" role="tablist" aria-label="제보 메뉴">
        <button type="button" role="tab" aria-selected={tab === "new"} className={`tab ${tab === "new" ? "tab-on" : ""}`} onClick={() => setTab("new")}>제보하기</button>
        <button type="button" role="tab" aria-selected={tab === "mine"} className={`tab ${tab === "mine" ? "tab-on" : ""}`} onClick={() => setTab("mine")}>내 제보와 답변</button>
      </div>
      <div className="mt-3">{tab === "new" ? <Form onClose={onClose} onMine={() => setTab("mine")} /> : <Mine />}</div>
    </div>
  );
}
