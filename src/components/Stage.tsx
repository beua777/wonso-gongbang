import { useEffect, useMemo, useState } from "react";
import { EL, type Substance, composition } from "../game/chem";
import { displayName, type Outcome } from "../game/engine";
import { elementSubstance } from "../game/data";
import type { Events } from "../game/store";
import { ItemCard } from "./Cards";
import { FocusMorph, Mol, Morph, assemblyAtoms, useTween } from "./Mol";
import { ZoomScene } from "./ZoomScene";

type Notice = { kind: string; title: string; body: string; subs?: Substance[] };

function buildNotices(ev: Events): Notice[] {
  const n: Notice[] = [];
  if (ev.newSubs.length)
    n.push({ kind: "새 발견", title: ev.newSubs.map(displayName).join(", "), body: ev.newSubs[0].kind === "virtual" ? "가상 물질 후보를 도감에 저장했어요" : "도감과 재료함에 추가했어요", subs: ev.newSubs });
  for (const q of ev.doneQuests) n.push({ kind: "도전과제 완료", title: q.name, body: `${q.name} 만들어보기` });
  for (const e of ev.unlocked) n.push({ kind: "원소 해금", title: `${EL[e].name}(${e})`, body: `${EL[e].name}(${e}) 사용 해금`, subs: [elementSubstance(e)] });
  for (const q of ev.revealed) n.push({ kind: "새 도전과제 공개", title: q.name, body: `${q.name} 만들어보기` });
  return n;
}

const itemSub = (id: string, get: (id: string) => Substance | undefined) => get(id);

export function Stage({ outcome, events, get, onDone, onClose, withNotices = true }: { outcome: Outcome; events: Events; get: (id: string) => Substance | undefined; onDone: () => void; onClose?: () => void; withNotices?: boolean }) {
  const notices = useMemo(() => (withNotices ? buildNotices(events) : []), [events, withNotices]);
  const [phase, setPhase] = useState(-1); // -1: 연출, 0..: 알림
  const kind = outcome.type === "fail" ? "fail" : outcome.type === "real" && (outcome.products[0]?.macro || !outcome.products[0]?.model.atoms.length) ? "cards" : outcome.type === "real" && outcome.recipe.kind === "reaction" ? (outcome.recipe.focus ? "focus" : "cards") : outcome.type === "virtual" && !outcome.fromAtomsOnly ? "cards" : "assembly";
  const bigN = kind === "assembly" ? (outcome.type === "real" ? outcome.products[0]?.model.atoms.length : outcome.type === "virtual" ? outcome.substance.model.atoms.length : 0) ?? 0 : 0;
  const zoomed = bigN > 30;
  const dur = kind === "fail" ? 1700 : kind === "assembly" ? (zoomed ? Math.min(9000, 5500 + bigN * 25) : 3200) : kind === "focus" ? 4200 : 2600;
  const t = useTween(dur, phase === -1);
  const next = () => (phase + 1 >= notices.length ? onDone() : setPhase(phase + 1));

  const played = t >= 1;
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onDone();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onDone]);

  const inputs = outcome.inputs;
  const products = outcome.type === "real" ? outcome.products : outcome.type === "virtual" ? [outcome.substance] : [];

  let scene: React.ReactNode = null;
  let caption = "";
  if (kind === "fail") {
    const a = itemSub(inputs[0].id, get), b = itemSub((inputs[1] ?? inputs[0]).id, get);
    scene = (
      <div className="fail-scene" key="fail">
        <div className="fail-a">{a && <ItemCard s={a} drag={false} compact />}</div>
        <div className="fail-b">{b && <ItemCard s={b} drag={false} compact />}</div>
      </div>
    );
    caption = outcome.type === "fail" ? `재료가 가까워졌다가 다시 떨어졌어요. ${outcome.reason}` : "";
  } else if (kind === "assembly") {
    const model = products[0].model;
    const first = inputs.length > 1 ? inputs[0] : null;
    const leftEls = first ? Object.entries(composition((get(first.id) ?? products[0]).model)).flatMap(([e, n]) => Array<string>(n * first.qty).fill(e)) : Array<string>(Math.ceil(model.atoms.length / 2)).fill(model.atoms[0].el);
    const m = assemblyAtoms(model, leftEls);
    scene = zoomed ? <ZoomScene {...m} t={t} /> : <Morph {...m} t={t} className="stage-svg" />;
    caption = outcome.type === "real" ? "분자 모형 조립 · 원자를 골라 모형을 만드는 장면이에요. 원소를 섞기만 하면 이 물질이 생긴다는 뜻은 아니에요." : outcome.type === "virtual" && outcome.substance.ionic ? "가상 이온 화합물 후보 · 양이온과 음이온의 전하가 맞도록 놓이는 모형이에요. 점선은 이온끼리 끌어당기는 힘을 뜻해요." : "가상 구조 후보 · 원자가 규칙에 맞게 연결되는 모형이에요.";
  } else if (kind === "focus" && outcome.type === "real" && outcome.recipe.focus) {
    scene = (
      <div className="flex w-full items-center gap-4">
        <div className="hidden w-28 shrink-0 flex-col gap-2 sm:flex">
          <p className="text-[12px] text-[#9db0c4]">전체 구조(옅게)</p>
          {inputs.map((i) => { const s = get(i.id); return s ? <Mol key={i.id} model={s.model} faint className="h-20 w-full" /> : null; })}
        </div>
        <FocusMorph focus={outcome.recipe.focus} t={t} className="stage-svg flex-1" />
      </div>
    );
    caption = "결합이 바뀌는 부분만 확대했어요. 옅은 그림은 재료의 전체 구조예요.";
  } else {
    const ease = Math.min(1, t / 0.5);
    const out = Math.max(0, (t - 0.5) / 0.5);
    scene = (
      <div className="relative flex h-48 w-full items-center justify-center">
        {inputs.slice(0, 3).map((i, k, arr) => { const s = get(i.id); return s && (
          <div key={i.id} className="absolute" style={{ transform: `translateX(${(k - (arr.length - 1) / 2) * 2 * (170 - 120 * ease)}px) scale(${1 - out * 0.3})`, opacity: 1 - Math.min(1, out * 2.5) }}>
            <ItemCard s={s} drag={false} compact />
          </div>
        ); })}
        <div className="absolute flex gap-3" style={{ opacity: Math.max(0, out * 2 - 0.8), transform: `scale(${0.7 + 0.3 * out})` }}>
          {products.map((s) => <ItemCard key={s.id} s={s} drag={false} compact />)}
        </div>
      </div>
    );
    caption = outcome.type === "real" && !outcome.products[0]?.model.atoms.length ? "이 물질은 원자 구성만 알려져 있어 구조 그림이 없어요. 재료가 물질 카드로 바뀌는 모습으로 보여 줘요." : "구조가 바뀌는 위치 데이터가 없어서 카드 전환으로 보여 줘요.";
  }

  const cur = phase >= 0 ? notices[phase] : null;
  return (
    <div className="modal-back stage-back" role="dialog" aria-modal="true" aria-label="조합 결과 연출">
      <div className="stage">
        {cur ? (
          <div className="notice" key={phase} aria-live="polite">
            <p className="notice-kind">{cur.kind}</p>
            <p className="notice-title" style={cur.title.length > 28 ? { fontSize: cur.title.length > 60 ? "1.05rem" : "1.4rem", overflowWrap: "anywhere", wordBreak: "break-all", lineHeight: 1.3 } : undefined}>{cur.title}</p>
            {cur.subs && <div className="my-4 flex flex-wrap justify-center gap-3">{cur.subs.map((s) => <ItemCard key={s.id} s={s} drag={false} compact />)}</div>}
            <p className="text-lg text-[#d6e2ef]">{cur.body}</p>
          </div>
        ) : (
          <>
            <div className="stage-scene">{scene}</div>
            <p className="mt-3 text-center text-[15px] font-semibold text-white">{caption}</p>
            <p className="mt-1 text-center text-[13px] text-[#9db0c4]">이 연출은 분자 모형을 이해하기 위한 시각화예요. 실제 반응 경로를 그대로 보여 주지는 않아요.</p>
          </>
        )}
        <div className="mt-5 flex justify-center gap-3">
          {cur && <button type="button" className="btn-main" onClick={next}>다음</button>}
          {!cur && played && <button type="button" className="btn-main" autoFocus onClick={() => (notices.length ? setPhase(0) : onDone())}>{notices.length ? "다음" : "결과 보기"}</button>}
          <button type="button" className="btn-ghost" onClick={cur || played ? (onClose ?? onDone) : onDone}>{cur || played ? "닫기" : "건너뛰기"}</button>
        </div>
      </div>
    </div>
  );
}
