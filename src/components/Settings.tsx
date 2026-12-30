import { type ReactNode, useEffect, useState } from "react";
import { call } from "../game/api";
import { openAuth, useAccount } from "../game/account";
import { useMe } from "../game/me";
import { DEFAULT_PREFS, type Prefs, type Theme, resetPrefs, setPrefs, usePrefs } from "../game/prefs";
import { playSfx } from "../game/sound";

function Row({ title, hint, children, id }: { title: string; hint?: string; children: ReactNode; id: string }) {
  return (
    <div className="set-row">
      <label className="set-txt" htmlFor={id}>
        <b>{title}</b>
        {hint && <small>{hint}</small>}
      </label>
      {children}
    </div>
  );
}

function Switch({ id, title, hint, k, p, disabled, note }: { id: string; title: string; hint?: string; k: keyof Prefs; p: Prefs; disabled?: boolean; note?: string }) {
  return (
    <Row id={id} title={title} hint={hint}>
      {note && <span className="set-soon">{note}</span>}
      <input id={id} type="checkbox" role="switch" className="sw" checked={!!p[k]} disabled={disabled} onChange={(e) => setPrefs({ [k]: e.target.checked } as Partial<Prefs>)} />
    </Row>
  );
}

function RankHide({ loggedIn }: { loggedIn: boolean }) {
  const [st, setSt] = useState<{ hide: boolean; forced: boolean } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!loggedIn) { setSt(null); return; }
    let live = true;
    void call<{ hide: boolean; forced: boolean }>("GET", "/api/me/rank-hide").then((r) => { if (live && r.ok) setSt(r.data); });
    return () => { live = false; };
  }, [loggedIn]);
  const toggle = async (hide: boolean) => {
    const r = await call<{ hide: boolean; forced: boolean }>("PUT", "/api/me/rank-hide", { hide });
    if (r.ok) { setSt(r.data); setErr(""); } else setErr(r.error);
  };
  const hint = !loggedIn ? "로그인하면 쓸 수 있어요." : st?.forced ? "운영진이 이름을 가려 둔 상태라 직접 바꿀 수 없어요." : err || "켜면 랭킹에 내 이름 대신 뿌옇게 흐려진 이름으로 보여요. 내 순위는 나에게만 보여요.";
  return (
    <Row id="s-rankhide" title="랭킹에서 내 이름 가리기" hint={hint}>
      <input id="s-rankhide" type="checkbox" role="switch" className="sw" checked={!!st?.hide || !!st?.forced} disabled={!loggedIn || !st || st.forced} onChange={(e) => void toggle(e.target.checked)} />
    </Row>
  );
}

const THEMES: { id: Theme; label: string }[] = [
  { id: "light", label: "라이트" },
  { id: "dark", label: "다크" },
  { id: "system", label: "시스템" },
];

export function Settings({ onNewGame, onTutorial }: { onNewGame: () => void; onTutorial: () => void }) {
  const p = usePrefs();
  const { user } = useAccount();
  const { me } = useMe();
  const nick = me?.nickname || user?.nickname || "";
  return (
    <div className="set">
      <section className="set-sec" aria-labelledby="set-screen">
        <h3 id="set-screen" className="set-h">화면</h3>
        <div className="set-row">
          <span className="set-txt" id="theme-l"><b>화면 색</b><small>시스템을 고르면 기기의 설정을 따라가요.</small></span>
          <div className="seg" role="group" aria-labelledby="theme-l">
            {THEMES.map((t) => <button key={t.id} type="button" aria-pressed={p.theme === t.id} onClick={() => setPrefs({ theme: t.id })}>{t.label}</button>)}
          </div>
        </div>
        <Switch id="s-motion" title="애니메이션 줄이기" hint="합쳐지는 연출과 움직임을 최소로 줄여요." k="reduceMotion" p={p} />
      </section>

      <section className="set-sec" aria-labelledby="set-play">
        <h3 id="set-play" className="set-h">플레이</h3>
        <Switch id="s-skip" title="연출 자동 건너뛰기" hint="합쳐지는 연출 없이 바로 결과창을 열어요." k="autoSkip" p={p} />
        <Switch id="s-keep" title="만든 물질을 작업대에 바로 두기" hint="조합이 끝나면 재료를 만든 물질 카드로 바로 바꿔요. 끄면 결과창에서 '작업대에 두기'를 직접 눌러요." k="autoKeep" p={p} />
        <Switch id="s-close" title="결과창 자동 닫기" hint="몇 초 뒤 결과창을 저절로 닫고, 만든 물질을 작업대에 놓아요." k="autoClose" p={p} />
        <Switch id="s-hint" title="도전과제 힌트 보기" hint="도전과제 카드에 '힌트 보기' 버튼을 보여요." k="hints" p={p} />
        <Switch id="s-vhint" title="가상 물질 조건 힌트" hint="가상 물질이 만들어지지 않았을 때 어떤 조건이 모자란지 짐작할 단서를 보여요." k="virtualHints" p={p} />
        <Switch id="s-clear" title="작업대 비우기 전에 묻기" hint="실수로 재료를 모두 치우지 않게 한 번 더 물어봐요." k="confirmClear" p={p} />
      </section>

      <section className="set-sec" aria-labelledby="set-rank">
        <h3 id="set-rank" className="set-h">개인정보</h3>
        <RankHide loggedIn={!!user} />
      </section>

      <section className="set-sec" aria-labelledby="set-sound">
        <h3 id="set-sound" className="set-h">소리</h3>
        <Switch id="s-mute" title="전체 음소거" k="muted" p={p} />
        <Switch id="s-sfx" title="효과음" hint="재료를 놓거나 합칠 때, 새로 발견했을 때 짧은 소리가 나요." k="sfx" p={p} disabled={p.muted} />
        <Switch id="s-bgm" title="배경음악" hint="잔잔한 음악이 천천히 흘러요. 화면을 한 번 누르면 시작해요." k="bgm" p={p} disabled={p.muted} />
        <Row id="s-vol" title="볼륨" hint={`${p.volume}%`}>
          <input id="s-vol" type="range" min={0} max={100} step={5} className="set-range" value={p.volume} disabled={p.muted || (!p.sfx && !p.bgm)} aria-valuetext={`${p.volume}퍼센트`} onChange={(e) => setPrefs({ volume: Number(e.target.value) })} onPointerUp={() => playSfx("tap")} onKeyUp={() => playSfx("tap")} />
        </Row>
        <div className="set-row">
          <span className="set-txt"><b>소리 들어보기</b></span>
          <span className="adm-btns">{([["tap", "놓기"], ["merge", "합치기"], ["discover", "발견"], ["fail", "실패"], ["mark", "책갈피"], ["reward", "보상"], ["level", "레벨 업"]] as const).map(([k, l]) => <button key={k} type="button" className="btn-ghost" disabled={p.muted || !p.sfx} onClick={() => playSfx(k)}>{l}</button>)}</span>
        </div>
      </section>

      <section className="set-sec" aria-labelledby="set-acct">
        <h3 id="set-acct" className="set-h">계정과 알림</h3>
        <div className="set-row">
          <span className="set-txt"><b>닉네임</b><small>{user ? (nick ? `${nick}${me?.playerId ? ` · 플레이어 ID ${me.playerId}` : ""}` : "아직 정하지 않았어요.") : "로그인하면 닉네임을 정할 수 있어요."}</small></span>
          {user ? <button type="button" className="btn-ghost" onClick={() => openAuth("nick")}>{nick ? "바꾸기" : "정하기"}</button> : <button type="button" className="btn-ghost" onClick={() => openAuth("in")}>로그인</button>}
        </div>
        <Row id="s-mail" title="이메일로 답변 알림 받기" hint="제보에 운영팀이 답하면 메일로 알려 주는 기능이에요. 메일 발송을 아직 연결하지 않아서 지금은 켤 수 없어요. 답변은 '버그 제보 > 내 제보'에서 확인해 주세요.">
          <span className="set-soon">준비 중</span>
          <input id="s-mail" type="checkbox" role="switch" className="sw" checked={false} disabled readOnly />
        </Row>
      </section>

      <section className="set-sec" aria-labelledby="set-etc">
        <h3 id="set-etc" className="set-h">그 밖에</h3>
        <div className="set-row">
          <span className="set-txt"><b>튜토리얼 다시 보기</b><small>원소 꺼내기부터 물 만들기까지 처음부터 안내해요.</small></span>
          <button type="button" className="btn-ghost" onClick={onTutorial}>다시 시작</button>
        </div>
        <div className="set-row">
          <span className="set-txt"><b>설정 되돌리기</b><small>설정을 처음 상태로 되돌려요. 진행 상황은 그대로예요.</small></span>
          <button type="button" className="btn-ghost" onClick={() => resetPrefs()} disabled={JSON.stringify(p) === JSON.stringify(DEFAULT_PREFS)}>되돌리기</button>
        </div>
        <div className="set-row">
          <span className="set-txt"><b>새 게임</b><small>해금한 원소, 완료한 과제, 도감을 모두 지우고 처음부터 시작해요.</small></span>
          <button type="button" className="btn-ghost set-danger" onClick={onNewGame}>새 게임 시작</button>
        </div>
      </section>
    </div>
  );
}
