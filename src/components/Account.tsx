import { useEffect, useRef, useState } from "react";
import { closeAuth, openAuth, setNickname, signInGoogle, signOut, useAccount, warmUp } from "../game/account";
import { cleanText } from "../game/shared";
import { useSyncState } from "../game/sync";
import { Modal } from "./Panels";

const SYNC_LABEL = { loading: "계정 불러오는 중", saving: "저장 중", saved: "계정에 저장됨", offline: "오프라인", error: "저장 실패" } as const;

/** 진행 상황이 계정에 저장되는 중인지 보여 주는 작은 표시. 휴대폰 머리글에서는 점만 보이고, 메뉴 안에서는 글자도 보인다. */
export function SyncBadge({ full = false }: { full?: boolean }) {
  const { status, error } = useSyncState();
  if (status === "off") return null;
  const bad = status === "error" || status === "offline";
  return (
    <span className={`sync sync-${status}`} role={bad ? "status" : undefined} title={error || SYNC_LABEL[status]}>
      <i aria-hidden="true" />
      <span className={full ? undefined : "sync-t"}>{SYNC_LABEL[status]}</span>
      {full && error && <span className="sync-err">{error}</span>}
    </span>
  );
}

export function AccountBar() {
  const { user } = useAccount();
  if (!user)
    return (
      <button type="button" className="btn-ghost" onClick={() => openAuth("in")}>
        로그인
      </button>
    );
  return (
    <>
      <SyncBadge />
      {user.nickname ? (
        <span className="acct" title="로그인한 계정">
          {user.nickname}님
        </span>
      ) : (
        <button type="button" className="btn-ghost !border-[#2f6fed] !text-[#2f6fed]" onClick={() => openAuth("nick")}>
          닉네임 정하기
        </button>
      )}
      <button type="button" className="btn-ghost max-md:hidden" onClick={() => void signOut()}>
        로그아웃
      </button>
    </>
  );
}

export function AuthDialog() {
  const { dialog, user } = useAccount();
  if (dialog === "nick" && user) return <NickForm key="nick" nick0={user.nickname} />;
  return dialog ? <GoogleLogin key="in" /> : null;
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" />
      <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

function GoogleLogin() {
  const { loginErr } = useAccount();
  const [err, setErr] = useState(loginErr);
  const [busy, setBusy] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    warmUp();
    const t = setTimeout(() => btn.current?.focus(), 30);
    return () => clearTimeout(t);
  }, []);

  const go = async () => {
    if (busy) return;
    setErr("");
    setBusy(true);
    const msg = await signInGoogle();
    if (msg) {
      setErr(msg);
      setBusy(false);
    }
  };

  return (
    <Modal title="로그인" onClose={closeAuth}>
      <p className="mb-4 text-[14px] leading-relaxed text-[#4d5e72]">
        Google 계정으로 로그인해요. 로그인하면 진행 상황(해금한 원소, 완료한 과제, 발견한 물질)이 계정에 저장되어 다른 기기에서도 이어서 할 수 있고, 처음 만든 가상 물질에 이름을 붙여 서버에 등록할 수 있어요. 로그인하지 않아도 게임은 그대로 할 수 있어요.
      </p>
      <button ref={btn} type="button" className="google-btn" disabled={busy} onClick={() => void go()}>
        <GoogleMark />
        {busy ? "Google로 이동하는 중…" : "Google 계정으로 로그인"}
      </button>
      {err && <p role="alert" className="mt-3 text-[13px] text-[#c0392b]">{err}</p>}
      <p className="mt-4 text-[12.5px] leading-relaxed text-[#5b6c7f]">
        비밀번호는 만들지 않아요. 본인 확인은 Google이 해 주고, 이 앱은 비밀번호를 받지도 저장하지도 않아요. 이메일 주소는 계정을 구분하는 데만 쓰고 다른 사람에게 보이지 않아요. 처음이면 계정이 자동으로 만들어져요.
      </p>
    </Modal>
  );
}

const NICK_MSG = "닉네임은 1~20자로 적어 주세요. 이모티콘과 특수문자는 쓸 수 없어요.";

function NickForm({ nick0 }: { nick0: string }) {
  const [nick, setNick] = useState(nick0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 30);
    return () => clearTimeout(t);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const n = cleanText(nick, 1, 20);
    if (!n) return setErr(NICK_MSG);
    setBusy(true);
    const msg = await setNickname(n);
    setBusy(false);
    if (msg) setErr(msg);
    else closeAuth();
  };

  return (
    <Modal title="닉네임 정하기" onClose={closeAuth}>
      <form onSubmit={submit} noValidate className="grid gap-3">
        <p className="text-[14px] leading-relaxed text-[#4d5e72]">
          가상 물질을 등록할 때 '만든 사람' 이름의 기본값으로 써요. Google 이름이나 이메일은 보이지 않고, 여기서 정한 닉네임만 보여요. 등록할 때마다 바꿀 수 있어요.
        </p>
        <label className="block text-[13px] font-semibold text-[#3b4c60]" htmlFor="nick-in">
          닉네임 <span aria-hidden>*</span>
        </label>
        <input id="nick-in" ref={input} className="field -mt-2" maxLength={20} autoComplete="nickname" value={nick} onChange={(e) => { setNick(e.target.value); setErr(""); }} placeholder="예: 화학왕민지" aria-invalid={!!err} aria-describedby={err ? "nick-err" : undefined} />
        {err && <p id="nick-err" role="alert" className="text-[13px] text-[#c0392b]">{err}</p>}
        <div className="flex gap-2">
          <button type="submit" className="btn-main" disabled={busy}>{busy ? "저장하는 중" : "저장"}</button>
          <button type="button" className="btn-ghost" onClick={closeAuth}>나중에</button>
        </div>
      </form>
    </Modal>
  );
}
