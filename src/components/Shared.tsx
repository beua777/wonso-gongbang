import { useMemo, useState } from "react";
import { ELEMENTS, type Substance, fmt, plain } from "../game/chem";
import { substanceList } from "../game/data";
import { realOfKey } from "../game/engine";
import { openAuth, useAccount } from "../game/account";
import { useExtraReady } from "../game/extra";
import { type Shared, cleanText, isMine, loadShared, registerShared, removeShared, sharedOf, sharedRows, updateShared, useSharedStatus, useSharedVersion } from "../game/shared";

export const dayKo = (at: string) => {
  const d = new Date(at);
  return Number.isNaN(+d) ? "" : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
};

const NAME_MSG = "가상 물질 이름은 글자 2~20자로 적어 주세요. 이모티콘과 특수문자는 쓸 수 없어요.";
const CREATOR_MSG = "만든 사람 이름은 1~20자로 적어 주세요. 이모티콘과 특수문자는 쓸 수 없어요.";

function realNameTaken(name: string) {
  const n = name.toLowerCase();
  return ELEMENTS.some((e) => e.name.toLowerCase() === n) || substanceList().some((s) => s.kind !== "virtual" && s.name.toLowerCase() === n);
}

/** 가상 물질의 서버 등록 칸: 등록된 물질이면 이름과 만든 사람, 아니면 로그인 안내 또는 등록 양식. */
export function SharedBox({ s }: { s: Substance }) {
  const { user } = useAccount();
  useSharedVersion();
  const status = useSharedStatus();
  const [notice, setNotice] = useState("");
  const key = s.key ?? s.id.slice(2);
  const reg = sharedOf(key);
  if (reg) return <Registered reg={reg} mine={!!user && isMine(key)} notice={notice} />;
  if (status === "idle" || status === "loading")
    return (
      <div className="shared">
        <p className="shared-note" role="status">서버에 이미 등록된 가상 물질인지 확인하는 중이에요…</p>
      </div>
    );
  if (status === "fail")
    return (
      <div className="shared">
        <p className="shared-h">서버의 등록 정보를 불러오지 못했어요</p>
        <p className="shared-note">연결을 확인한 뒤 다시 불러와 주세요. 불러오기 전에는 등록할 수 없어요.</p>
        <button type="button" className="btn-sm mt-2" onClick={() => void loadShared()}>다시 불러오기</button>
      </div>
    );
  if (!user) return <LoginPrompt />;
  return (
    <div className="shared">
      <p className="shared-h">아직 서버에 등록되지 않은 가상 물질이에요</p>
      <p className="shared-note">지금 이름을 붙여 등록하면 처음 만든 사람으로 모두에게 보여요. 등록한 뒤에도 '가상 물질'로 표시돼요.</p>
      <NameForm
        name0={s.name}
        creator0={user.nickname}
        label="서버에 등록하기"
        onSubmit={async (name, creator) => {
          const r = await registerShared(key, name, creator);
          if (r.ok) setNotice("방금 등록했어요. 이제 모두에게 이 이름으로 보여요.");
          else if (r.code === "key") setNotice("방금 다른 사람이 먼저 등록했어요.");
          return r.ok ? null : r.error;
        }}
      />
    </div>
  );
}

function LoginPrompt() {
  return (
    <div className="shared">
      <p className="shared-h">아직 서버에 등록되지 않은 가상 물질이에요</p>
      <p className="shared-note">로그인하면 처음 만든 사람으로 이름을 붙여 서버에 등록할 수 있어요. 등록하면 다른 사람도 이 이름으로 볼 수 있어요.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn-main" onClick={() => openAuth("in")}>Google로 로그인하고 등록하기</button>
      </div>
    </div>
  );
}

function Registered({ reg, mine, notice }: { reg: Shared; mine: boolean; notice: string }) {
  const [mode, setMode] = useState<"view" | "edit" | "drop">("view");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="shared shared-on">
      <p className="shared-h">서버에 등록된 가상 물질</p>
      {notice && <p role="status" className="mt-1 text-[13px] font-bold text-[#0a6b3a]">{notice}</p>}
      <dl className="shared-dl">
        <div><dt>이름</dt><dd>{reg.name}</dd></div>
        <div><dt>만든 사람</dt><dd>{reg.creator}</dd></div>
        <div><dt>등록한 날</dt><dd>{dayKo(reg.at)}</dd></div>
      </dl>
      <p className="shared-note">가상 물질은 게임 규칙으로 만든 후보예요. 실제로 있는 물질이라는 뜻이 아니에요.</p>
      {mine && mode === "view" && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="btn-sm" onClick={() => setMode("edit")}>이름·만든 사람 고치기</button>
          <button type="button" className="btn-sm" onClick={() => setMode("drop")}>등록 취소</button>
        </div>
      )}
      {mine && mode === "edit" && (
        <NameForm
          name0={reg.name}
          creator0={reg.creator}
          label="고친 내용 저장"
          onCancel={() => setMode("view")}
          onSubmit={async (name, creator) => {
            const r = await updateShared(reg.key, name, creator);
            if (r.ok) setMode("view");
            return r.ok ? null : r.error;
          }}
        />
      )}
      {mine && mode === "drop" && (
        <div className="mt-3">
          <p className="text-[13px] leading-relaxed text-[#4d5e72]">등록을 취소하면 이름과 만든 사람 표시가 사라지고, 다른 사람이 이 구성을 새로 등록할 수 있어요.</p>
          {err && <p role="alert" className="mt-1 text-[13px] text-[#c0392b]">{err}</p>}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className="btn-main"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const r = await removeShared(reg.key);
                setBusy(false);
                if (!r.ok) setErr(r.error);
              }}
            >
              {busy ? "잠시만요…" : "등록 취소하기"}
            </button>
            <button type="button" className="btn-ghost" onClick={() => { setMode("view"); setErr(""); }}>아니요</button>
          </div>
        </div>
      )}
    </div>
  );
}

function NameForm({ name0, creator0, label, onSubmit, onCancel }: { name0: string; creator0: string; label: string; onSubmit: (name: string, creator: string) => Promise<string | null>; onCancel?: () => void }) {
  const [name, setName] = useState(name0);
  const [creator, setCreator] = useState(creator0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const n = cleanText(name, 2, 20);
    const c = cleanText(creator, 1, 20);
    if (!n) return setErr(NAME_MSG);
    if (!c) return setErr(CREATOR_MSG);
    if (n !== name0 && realNameTaken(n)) return setErr("실제 물질이나 원소의 이름과 같아서 쓸 수 없어요. 다른 이름을 지어 주세요.");
    setErr("");
    setBusy(true);
    const m = await onSubmit(n, c);
    setBusy(false);
    if (m) setErr(m);
  };
  return (
    <form onSubmit={submit} noValidate className="mt-3 grid gap-2">
      <label className="block text-[13px] font-semibold text-[#3b4c60]">
        가상 물질 이름 <span aria-hidden>*</span>
        <input className="field mt-1" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="예: 슈퍼에탄" autoComplete="off" />
      </label>
      <label className="block text-[13px] font-semibold text-[#3b4c60]">
        만든 사람 이름 <span aria-hidden>*</span>
        <input className="field mt-1" value={creator} maxLength={20} onChange={(e) => setCreator(e.target.value)} autoComplete="off" />
      </label>
      {err && <p role="alert" className="text-[13px] text-[#c0392b]">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-main" disabled={busy}>{busy ? "잠시만요…" : label}</button>
        {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>취소</button>}
      </div>
    </form>
  );
}

/** 서버에 등록된 가상 물질 모음. */
export function SharedList({ onOpen }: { onOpen: (id: string) => void }) {
  const version = useSharedVersion();
  const status = useSharedStatus();
  const ready = useExtraReady();
  const [q, setQ] = useState("");
  const query = plain(q.trim().toLowerCase());
  const all = useMemo(() => sharedRows().filter((r) => !realOfKey(r.key)).sort((a, b) => b.at.localeCompare(a.at)), [version, ready]);
  const shown = useMemo(
    () => all.filter((r) => !query || [r.name, r.creator, r.formula, plain(fmt(r.formula))].some((t) => t.toLowerCase().includes(query))),
    [all, query],
  );
  return (
    <div>
      <p className="text-[14px] leading-relaxed text-[#3b4c60]">
        게임 규칙으로 만든 <b>가상 물질</b> 후보 가운데, 처음 만든 사람이 이름을 붙여 서버에 등록한 것들이에요. 실제로 존재하거나 안정하다는 뜻이 아니에요.
      </p>
      <label className="mt-3 block">
        <span className="sr-only">이름, 만든 사람, 화학식으로 검색</span>
        <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·만든 사람·화학식 검색" />
      </label>
      {(status === "ok" || all.length > 0) && (
        <p className="mt-2 text-[13px] text-[#5b6c7f]" role="status">
          등록된 가상 물질 {all.length.toLocaleString("ko-KR")}개{query ? ` · 검색 결과 ${shown.length.toLocaleString("ko-KR")}개` : ""}
        </p>
      )}
      {status === "fail" && all.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-[#bccadb] p-4 text-[15px] text-[#4d5e72]">
          <p>등록된 가상 물질 목록을 불러오지 못했어요.</p>
          <button type="button" className="btn-sm mt-2" onClick={() => void loadShared()}>다시 불러오기</button>
        </div>
      ) : status !== "ok" && all.length === 0 ? (
        <p className="mt-4 text-[15px] text-[#4d5e72]" role="status">목록을 불러오는 중이에요…</p>
      ) : all.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-[#bccadb] p-4 text-[15px] text-[#4d5e72]">아직 등록된 가상 물질이 없어요. 가상 물질을 만들고 로그인해서 처음으로 등록해 보세요.</p>
      ) : (
        <ul className="mt-2 grid gap-2">
          {shown.slice(0, 200).map((r) => (
            <li key={r.key}>
              <button type="button" className="shared-row" onClick={() => onOpen(`v:${r.key}`)}>
                <span className="badge badge-virtual">가상 물질</span>
                <span className="shared-row-name">{r.name}</span>
                <span className="shared-row-formula">{fmt(r.formula)}</span>
                <span className="shared-row-by">만든 사람 {r.creator} · {dayKo(r.at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {shown.length > 200 && <p className="mt-2 text-[13px] text-[#5b6c7f]">처음 200개만 보여요. 검색해서 더 찾아보세요.</p>}
    </div>
  );
}
