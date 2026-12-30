import { type Substance, fmt } from "../game/chem";
import { displayName, type Outcome } from "../game/engine";
import type { Events } from "../game/store";
import { ItemCard } from "./Cards";
import { Realism } from "./Analysis";
import { SharedBox } from "./Shared";
import { totalOfInputs, tipsFor, nearby } from "../game/advice";
import { useMemo } from "react";
import { Reading } from "./Reading";

export type Result = { outcome: Outcome; events: Events };

function FailHelp({ o, get }: { o: Extract<Outcome, { type: "fail" }>; get: (id: string) => Substance | undefined }) {
  const { tips, tries } = useMemo(() => {
    const c = totalOfInputs(o.inputs, get);
    if (!c) return { tips: [] as string[], tries: [] as ReturnType<typeof nearby> };
    const t = nearby(c, 6).filter((x) => x.kind === "virtual" || /[가-힣]/.test(x.name)).slice(0, 3);
    return { tips: tipsFor(o, c), tries: t };
  }, [o, get]);
  if (!tips.length && !tries.length) return null;
  return (
    <div className="mt-3 rounded-lg border border-[#e6c9a8] bg-[#fff8ee] p-3 text-[14px] leading-relaxed text-[#5a3410]">
      <p className="font-bold">다음에 이렇게 해 보세요</p>
      {tips.map((t) => <p key={t} className="mt-1">{t}</p>)}
      {tries.length > 0 && (
        <ul className="mt-2 list-disc pl-5">
          {tries.map((t) => <li key={t.formula}>{t.change} → {fmt(t.formula)} ({t.kind === "real" ? t.name : "가상 물질 후보"})</li>)}
        </ul>
      )}
    </div>
  );
}

export function ResultPanel({ r, get, onReplay, onOpen }: { r: Result; get: (id: string) => Substance | undefined; onReplay: () => void; onOpen: (id: string) => void }) {
  const o = r.outcome;
  if (o.type === "fail")
    return (
      <div className="result result-fail" role="status">
        <p className="badge badge-fail">조합 불발</p>
        <p className="mt-2 text-lg font-extrabold">이 게임의 현재 규칙에서는 새 물질이 만들어지지 않았어요</p>
        <p className="mt-2 text-[15px] leading-relaxed text-[#7a3b12]">{o.reason}</p>
        <p className="mt-1 text-[14px] text-[#4d5e72]">실제 자연에서 절대 불가능하다는 뜻은 아니에요. 재료나 개수를 바꿔 다시 해 보세요.</p>
        <FailHelp o={o} get={get} />
      </div>
    );
  const label = (i: { id: string; qty: number }) => `${get(i.id) ? displayName(get(i.id)!) : i.id} ×${i.qty}`;
  const lhs = o.inputs.map(label).join(" + ");
  if (o.type === "real") {
    const asm = o.recipe.kind === "assembly";
    const flat = asm && !o.products[0].model.atoms.length;
    return (
      <div className="result result-real" role="status">
        <div className="flex flex-wrap items-center gap-2">
          <p className="badge badge-real">실제 물질</p>
          {asm && <p className="badge badge-model">{flat ? "원자 구성 일치" : "분자 모형 조립"}</p>}
          {!asm && <p className="badge badge-model">검증된 반응</p>}
          {r.events.newSubs.length > 0 && <p className="chip-new">새 발견</p>}
        </div>
        <div className="mt-3 flex flex-wrap gap-3">
          {o.products.map((s) => (
            <div key={s.id} className="text-center">
              <ItemCard s={s} drag={false} onClick={() => onOpen(s.id)} />
              {!asm && <p className="mt-1 text-[13px] text-[#4d5e72]">자세히 보기</p>}
            </div>
          ))}
        </div>
        <p className="mt-3 text-[15px] text-[#2a3a4d]">{lhs} → {o.products.map((p) => `${displayName(p)}${o.recipe.products.find((x) => x.id === p.id)!.qty > 1 ? ` ×${o.recipe.products.find((x) => x.id === p.id)!.qty}` : ""}`).join(" + ")}</p>
        {asm && <Reading s={o.products[0]} />}
        {asm ? (
          <p className="mt-2 text-[14px] leading-relaxed text-[#4d5e72]">원자를 모아 {displayName(o.products[0])}({fmt(o.products[0].formula)}){flat ? "의 원자 구성을 맞춰 본 거예요. 이 물질은 이 앱은 분자식과 원자 구성만 제공하고 구조 그림은 없어요." : " 모형을 맞춰 본 거예요."} 이 분자식의 대표 예예요. 이 게임은 원자 구성이 같으면 같은 물질로 보고, 같은 분자식의 다른 물질(이성질체)은 구분하지 않아요. 현실에서 원소를 섞기만 하면 생기는 물질이라는 뜻은 아니에요.</p>
        ) : (
          <div className="mt-2 rounded-lg bg-[#f3f6fa] p-3 text-[14px] leading-relaxed text-[#2a3a4d]">
            <p className="text-base font-bold text-[#0f1f30]">{fmt(o.recipe.equation ?? "")}</p>
            <p className="mt-1"><b>조건</b> {o.recipe.conditions}</p>
            {o.recipe.note && <p className="mt-1 text-[#4d5e72]">{o.recipe.note}</p>}
          </div>
        )}
        {o.products.map((p) => p.caveat && <p key={p.id} className="mt-3 rounded-lg border border-[#e2b75a] bg-[#fff8e6] p-3 text-[14px] leading-relaxed text-[#6a4a00]"><b>알아 두세요</b> · {p.caveat}</p>)}
        <button type="button" className="btn-ghost mt-3" onClick={onReplay}>합쳐지는 모습 다시 보기</button>
      </div>
    );
  }
  const s = get(o.substance.id) ?? o.substance;
  return (
    <div className="result result-virtual" role="status">
      <div className="flex flex-wrap items-center gap-2">
        <p className="badge badge-virtual">가상 물질</p>
        {r.events.newSubs.length > 0 ? <p className="chip-new">새 발견</p> : <p className="text-[13px] text-[#4d5e72]">이미 저장한 가상 물질이에요</p>}
      </div>
      <div className="mt-3 flex flex-wrap items-start gap-4">
        <ItemCard s={s} drag={false} onClick={() => onOpen(s.id)} />
        <div className="min-w-[200px] flex-1">
          <p className="text-[15px] font-bold text-[#4a2fb0]">가상 물질 · 실제 존재와 안정성은 확인되지 않았어요</p>
          <p className="mt-1 text-[14px] text-[#4d5e72]">{s.ionic ? `${lhs}의 원자를 이온으로 나누어, 양이온과 음이온의 전하가 맞도록 모은 이온 화합물 후보예요. 실제 반응으로 설명하지 않아요.` : `${lhs}의 원자를 모아, 원자가 규칙에 맞게 서로 이어진(고리 포함) 구조 후보예요. 실제 반응으로 설명하지 않아요.`}</p>
          <SharedBox key={s.id} s={s} />
          <Realism s={s} />
          <Reading s={s} />
        </div>
      </div>
      <button type="button" className="btn-ghost mt-3" onClick={onReplay}>합쳐지는 모습 다시 보기</button>
    </div>
  );
}
