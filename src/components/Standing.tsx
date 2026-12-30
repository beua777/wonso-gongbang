import { useEffect, useState } from "react";
import { useAccount } from "../game/account";
import { call } from "../game/api";

type S = { gone: boolean; limitText: string; reason: string; warnings: { id: number; reason: string; at: string }[]; warnTotal: number };

/** 로그인한 플레이어에게 운영진의 경고, 이용 제한, 계정 삭제를 알려 준다. */
export function StandingNotice() {
  const { user } = useAccount();
  const [s, setS] = useState<S | null>(null);
  const [hide, setHide] = useState(false);
  const uid = user?.id;
  useEffect(() => {
    setS(null); setHide(false);
    if (!uid) return;
    let live = true;
    void call<S>("GET", "/api/me/standing").then((r) => { if (live && r.ok) setS(r.data); });
    return () => { live = false; };
  }, [uid]);
  if (!s || hide) return null;
  const warn = s.warnings.length > 0;
  if (!warn && !s.limitText && !s.gone) return null;
  const close = () => { setHide(true); if (warn) void call("POST", "/api/me/standing/seen"); };
  return (
    <div className="site-pop-back" onClick={close}>
      <div className="site-pop" role="alertdialog" aria-modal="true" aria-labelledby="stand-h" onClick={(e) => e.stopPropagation()}>
        <h2 id="stand-h">{s.gone ? "삭제된 계정" : warn ? "⚠️ 운영진 경고" : "이용 제한 안내"}</h2>
        {s.gone && <p>이 계정의 서버 기록은 삭제되었고 더는 저장할 수 없어요. 게임은 이 브라우저에서 계속 할 수 있어요.</p>}
        {!s.gone && s.limitText && <p>이용이 제한되어 진행 저장, 가상 물질 등록, 랭킹 반영이 막혀 있어요. ({s.limitText}) {s.reason && `사유: ${s.reason}`}</p>}
        {warn && s.warnings.map((w) => <p key={w.id}>경고 사유: {w.reason}</p>)}
        {warn && <p>누적 경고 {s.warnTotal}회예요. 같은 일이 반복되면 이용이 제한될 수 있어요.</p>}
        <button type="button" className="btn-main" autoFocus onClick={close}>확인</button>
      </div>
    </div>
  );
}
