import { ionUnit, ionLabel } from "../game/ionunit";
import { sourceLink } from "../game/sourceLink";
import { koBlurb, koDesc } from "../game/ko-names";
import { playSfx } from "../game/sound";
import { AdvancedPanel, Realism, useAdvanced } from "./Analysis";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { ELEMENTS, EL, type Substance, atomStyle as atomStyleOf, composition, fmt, plain } from "../game/chem";
import { QUESTS } from "../game/data";
import { displayName, getSubstance } from "../game/engine";
import { elementSubstance } from "../game/data";
import { isRevealed, type Save } from "../game/store";
import { elementInfo } from "../game/elements";
import { questHints } from "../game/hint";
import { VALENCES } from "../game/chem";
import { useExtraReady } from "../game/extra";
import { useSharedVersion } from "../game/shared";
import { ItemCard } from "./Cards";
import { Mol } from "./Mol";
import { MolViewer } from "./MolViewer";
import { SharedBox } from "./Shared";
import { MacroInfo } from "./MacroArt";
import { Reading } from "./Reading";

const openModals: object[] = [];

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const me = {};
    openModals.push(me);
    playSfx("open");
    ref.current?.focus();
    const k = (e: KeyboardEvent) => e.key === "Escape" && openModals[openModals.length - 1] === me && closeRef.current();
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("keydown", k);
      openModals.splice(openModals.indexOf(me), 1);
      playSfx("close");
    };
  }, []);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`modal ${wide ? "modal-wide" : ""}`}>
        <div className="flex items-center justify-between gap-3 border-b border-[#d6dfe8] px-5 py-3">
          <h2 className="text-lg font-extrabold">{title}</h2>
          <button ref={ref} type="button" className="btn-ghost" onClick={onClose}>닫기</button>
        </div>
        <div className="overflow-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function Inventory({ save, onPick, onPickMany, onOpenDetail, onOpenTable }: { save: Save; onPick: (id: string) => void; onPickMany: (items: [string, number][]) => void; onOpenDetail: (id: string) => void; onOpenTable: () => void }) {
  const [tab, setTab] = useState<"el" | "sub">("el");
  const [q, setQ] = useState("");
  const extraReady = useExtraReady();
  const query = plain(q.trim().toLowerCase());
  const match = (s: Substance) =>
    !query || [displayName(s), s.formula, plain(fmt(s.formula)), s.kind === "element" ? String(EL[s.id].n) : ""].some((t) => t.toLowerCase().includes(query));
  const [hidden, setHidden] = useState<string[]>(() => {
    try { const v = JSON.parse(localStorage.getItem("wonso-gongbang:hidden-el") ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
  });
  const [hiding, setHiding] = useState(false);
  const saveHidden = (h: string[]) => { setHidden(h); try { localStorage.setItem("wonso-gongbang:hidden-el", JSON.stringify(h)); } catch { /* 이번 탭에서만 유지 */ } };
  const els = useMemo(() => ELEMENTS.filter((e) => save.unlocked.includes(e.sym) && (hiding || !hidden.includes(e.sym))).map((e) => elementSubstance(e.sym)).filter(match), [save.unlocked, query, hidden, hiding]);
  const sharedVer = useSharedVersion();
  const subs = useMemo(() => save.discovered.map((id) => getSubstance(id, save.virtuals)).filter((s): s is Substance => !!s).filter(match), [save.discovered, save.virtuals, query, extraReady, sharedVer]);
  const list = tab === "el" ? els : subs;
  const [multi, setMulti] = useState(false);
  const [sel, setSel] = useState<Record<string, number>>({});
  const toggle = (id: string) => setSel((c) => { const { [id]: had, ...rest } = c; return had ? rest : { ...c, [id]: 1 }; });
  const setQty = (id: string, n: number) => setSel((c) => ({ ...c, [id]: Math.max(1, Math.min(1e12, n)) }));
  const picked = Object.entries(sel);
  return (
    <section aria-label="재료함" className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-[#f3f6fa] p-1">
        <button role="tab" aria-selected={tab === "el"} className={`tab ${tab === "el" ? "tab-on" : ""}`} onClick={() => setTab("el")}>원소 {save.unlocked.length}</button>
        <button role="tab" aria-selected={tab === "sub"} className={`tab ${tab === "sub" ? "tab-on" : ""}`} onClick={() => setTab("sub")}>발견한 물질 {save.discovered.length}</button>
      </div>
      <div className="inv-find mt-2 flex gap-2 md:mt-3 md:block">
        <label className="block min-w-0 flex-1">
          <span className="sr-only">이름, 기호, 화학식으로 검색</span>
          <input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·기호·화학식 검색" />
        </label>
        {tab === "el" && <button type="button" className="btn-ghost shrink-0 md:hidden" onClick={onOpenTable}>주기율표</button>}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <label className="inv-multi flex items-center gap-2 text-[14px] text-[#3b4c60]"><input type="checkbox" checked={multi} onChange={(e) => { setMulti(e.target.checked); setSel({}); }} /> <span className="max-md:hidden">여러 종류 한꺼번에 고르기</span><span className="md:hidden">여러 종류 고르기</span></label>
        {multi && <button type="button" className="btn-main ml-auto" disabled={!picked.length} onClick={() => { onPickMany(picked); setSel({}); }}>{picked.length}종 놓기</button>}
      </div>
      {tab === "el" && <button type="button" className="btn-ghost mt-2 w-full max-md:hidden" onClick={onOpenTable}>주기율표 118개 보기</button>}
      {tab === "el" && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className={hiding ? "btn-main" : "btn-ghost"} aria-pressed={hiding} onClick={() => { setHiding((v) => !v); setMulti(false); setSel({}); }}>{hiding ? "가리기 끝내기" : "원소 가리기"}</button>
          {hidden.length > 0 && <button type="button" className="btn-ghost" onClick={() => saveHidden([])}>가린 {hidden.length}개 모두 보이기</button>}
          {hiding && <p className="w-full text-[13px] text-[#5b6c7f]">가릴 원소를 눌러요. 흐린 원소는 재료함에서 숨겨져요(이 브라우저에만 적용).</p>}
        </div>
      )}
      <div className="-ml-[3px] mt-2 min-h-0 flex-1 overflow-y-auto py-[3px] pl-[3px] pr-1 md:mt-3">
        {list.length === 0 ? (
          <p className="p-4 text-center text-[15px] leading-relaxed text-[#5b6c7f]">
            {query ? (tab === "el" ? "원소 중에는 없어요. 물질(물·소금 등)은 '발견한 물질' 탭에서 찾아요." : "검색 결과가 없어요.") : tab === "sub" ? "아직 발견한 물질이 없어요. 원소를 실험대에서 붙여 보세요." : ""}
          </p>
        ) : (
          <div className="card-grid">
            {list.map((s) => (
              <div key={s.id} className={`relative rounded-xl ${multi && sel[s.id] ? "ring-2 ring-[#16a34a]" : ""}`}>
                <div className={hiding && hidden.includes(s.id) ? "opacity-40" : ""}>
                  <ItemCard s={s} onClick={() => (hiding && tab === "el" ? saveHidden(hidden.includes(s.id) ? hidden.filter((x) => x !== s.id) : [...hidden, s.id]) : multi ? toggle(s.id) : onPick(s.id))} />
                </div>
                {multi && sel[s.id] && (
                  <div className="mt-1 flex items-center justify-center gap-1" role="group" aria-label={`${displayName(s)} 개수`}>
                    <button type="button" className="btn-sm" aria-label="하나 줄이기" onClick={() => setQty(s.id, sel[s.id] - 1)}>−</button>
                    <input type="number" min={1} max={1000000000000} className="field !w-16 min-w-0 !px-1 !py-0.5 text-center" aria-label={`${displayName(s)} 놓을 개수`} value={sel[s.id]} onChange={(e) => setQty(s.id, Math.floor(Number(e.target.value)) || 1)} />
                    <button type="button" className="btn-sm" aria-label="하나 늘리기" onClick={() => setQty(s.id, sel[s.id] + 1)}>＋</button>
                  </div>
                )}
                <button type="button" className="info-btn" aria-label={`${displayName(s)} 자세히 보기`} onClick={() => onOpenDetail(s.id)}>i</button>
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="mt-2 text-[13px] text-[#5b6c7f] max-md:hidden">재료는 줄어들지 않아요. 눌러서 실험대에 놓거나 끌어 놓아요. 여러 종류는 위 체크로 고르고 종류마다 개수를 정해 한 번에 놓아요.</p>
    </section>
  );
}

export function QuestPanel({ save, fresh, onHint, hints = true }: { save: Save; fresh: string[]; onHint: (id: string) => void; hints?: boolean }) {
  const total = QUESTS.length;
  const finished = QUESTS.filter((q) => save.completed.includes(q.id)).reverse();
  const open = QUESTS.filter((q) => isRevealed(q, save.unlocked) && !save.completed.includes(q.id));
  const hidden = total - finished.length - open.length;
  const elements = Math.min(save.unlocked.length, ELEMENTS.length);
  const rewardText = (sym: string) => `${EL[sym].name}(${sym})`;
  return (
    <section aria-label="도전과제" className="flex min-h-0 flex-1 flex-col">
      <div className="mb-3 rounded-xl border border-[#d6dfe8] bg-[#f3f6fa] p-3">
        <p className="flex items-baseline justify-between gap-2 text-[15px] font-extrabold text-[#0f1f30]">
          <span>원소 {elements} / {ELEMENTS.length}개 해금</span>
          <span className="text-[13px] font-bold text-[#4d5e72]">원소 해금 과제 {finished.length} / {total}</span>
        </p>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#dfe7f0]" role="progressbar" aria-label="원소 해금 진행" aria-valuemin={0} aria-valuemax={ELEMENTS.length} aria-valuenow={elements}>
          <div className="h-full rounded-full bg-[#2352e8]" style={{ width: `${(elements / ELEMENTS.length) * 100}%` }} />
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-[#4d5e72]">과제를 하나 마칠 때마다 원소가 하나씩 열려요. 다음 과제는 방금 연 원소가 들어간 물질이에요.</p>
      </div>
      <div className="min-h-0 space-y-3 overflow-y-auto">
        {elements >= ELEMENTS.length && finished.length >= total && (
          <p className="rounded-xl border border-[#3fae7c] bg-[#eaf8f1] p-3 text-[15px] font-bold text-[#17603f]">모든 도전과제를 마쳤어요. 원소 118개를 다 쓸 수 있어요.</p>
        )}
        <ul className="space-y-3">
          {open.map((q) => {
            const steps = questHints(q);
            const shown = Math.min(Number(save.hints[q.id]) || 0, steps.length);
            const btn = shown === 0 ? "힌트 보기" : shown === steps.length - 1 ? "마지막 힌트: 정답 구성" : "다음 힌트";
            return (
              <li key={q.id} className="quest">
                <span aria-hidden className="text-xl">⚗</span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-lg font-extrabold">
                    {q.name}
                    {fresh.includes(q.id) && <span className="chip-new">NEW</span>}
                  </p>
                  <p className="mt-0.5 text-[15px] text-[#3b4c60]">{q.name} 만들어보기</p>
                  <p className="mt-1 text-[15px] font-bold text-[#2352e8]">보상: {rewardText(q.reward)}</p>
                  <div aria-live="polite">
                    {shown > 0 && (
                      <ol className="qhint space-y-1.5" aria-label={`${q.name} 힌트`}>
                        {steps.slice(0, shown).map((t, i) => (
                          <li key={i} className="flex gap-2">
                            <b className="shrink-0 text-[#2352e8]">힌트 {i + 1}</b>
                            <span className="min-w-0">{t}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                  {hints && steps.length > 0 &&
                    (shown < steps.length ? (
                      <button type="button" className="btn-ghost mt-2.5 min-h-11" aria-label={`${q.name} ${btn}`} onClick={() => onHint(q.id)}>
                        {btn} ({shown + 1}/{steps.length})
                      </button>
                    ) : (
                      <p className="mt-2 text-[13px] text-[#4d5e72]">힌트를 모두 봤어요.</p>
                    ))}
                </div>
              </li>
            );
          })}
          {hidden > 0 && (
            <li className="quest quest-locked">
              <span aria-hidden className="text-xl">🔒</span>
              <div>
                <p className="text-[15px] font-extrabold">잠긴 과제 {hidden}개</p>
                <p className="text-[13px] text-[#4d5e72]">{open.length ? "지금 과제를 마치면 다음 과제가 열려요." : "앞의 과제를 마치면 열려요."}</p>
              </div>
            </li>
          )}
        </ul>
        {finished.length > 0 && (
          <details className="rounded-xl border border-[#d6dfe8] bg-[#ffffff] p-3" open={finished.length <= 3}>
            <summary className="cursor-pointer text-[15px] font-bold text-[#0f1f30]">마친 과제 {finished.length}개</summary>
            <ul className="mt-2 space-y-1.5">
              {finished.map((q) => (
                <li key={q.id} className="flex items-baseline gap-2 text-[14px] text-[#3b4c60]">
                  <span aria-hidden className="text-[#3fae7c]">✔</span>
                  <span className="min-w-0 flex-1 font-bold text-[#0f1f30]">{q.name}</span>
                  <span className="shrink-0 text-[13px] text-[#17603f]">{rewardText(q.reward)} 사용 해금</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}

export function PeriodicTable({ save, onPick }: { save: Save; onPick: (id: string) => void }) {
  return (
    <div>
      <p className="mb-3 text-[15px] text-[#3b4c60]">원소 칸을 누르면 설명이 열려요. 밝은 칸은 쓸 수 있는 원소이고, 어두운 칸은 아직 잠겨 있어요.</p>
      <div className="overflow-x-auto pb-2">
        <div className="ptable" role="list">
          {ELEMENTS.map((e) => {
            const open = save.unlocked.includes(e.sym);
            return (
              <button
                key={e.n}
                role="listitem"
                type="button"
                className={`pcell ${open ? "pcell-open" : ""}`}
                style={{ gridRow: e.row, gridColumn: e.col }}
                onClick={() => onPick(e.sym)}
                aria-label={`${e.n}번 ${e.name} ${e.sym} ${open ? "사용 가능" : "잠김"}`}
              >
                <span className="pn">{e.n}</span>
                <span className="ps">{e.sym}</span>
                <span className="pk">{e.name}</span>
                {!open && <span className="pl" aria-hidden>🔒</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function fullTitle(s: Substance): string {
  const n = displayName(s);
  if (!/[…]|\.\.\./.test(n)) return n;
  const m = /전체 이름: (.+?)(?:\. |\.$|$)/.exec(s.blurb ?? "");
  return m ? m[1] : n;
}

export function Detail({ s, owned = true, onUse, onReplay }: { s: Substance; owned?: boolean; onUse: (id: string) => void; onReplay?: (s: Substance) => void }) {
  const c = composition(s.model);
  const total = Object.values(c).reduce((x, y) => x + y, 0);
  const virtual = s.kind === "virtual";
  const [adv, setAdv] = useAdvanced();
  const art = s.model.art?.kind;
  const kindWord = s.model.tag ?? (art === "protein" ? "단백질" : art === "nucleic" ? "핵산" : total > 120 ? "거대 분자" : "구조 그림 없는 물질");
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="rounded-2xl border border-[#d6dfe8] bg-[#f3f6fa] p-3">
        {s.macro || s.model.comp ? <Mol model={s.model} className="mx-auto aspect-square w-full max-w-[380px]" label={`${displayName(s)} ${s.macro ? "그림" : "전체 원자 모형"}`} large={s.macro} /> : <MolViewer model={s.model} label={`${displayName(s)} 전체 원자 모형`} />}
      </div>
      <div>
        <p className="font-extrabold" style={fullTitle(s).length > 30 ? { fontSize: "1.15rem", lineHeight: 1.35, overflowWrap: "anywhere" } : { fontSize: "1.5rem" }}>{fullTitle(s)}{virtual && <span className="badge badge-virtual ml-2 align-middle">가상 물질</span>}</p>
        {s.name && <p className="mt-1 text-xl text-[#2a3a4d]">{fmt(s.formula)}</p>}
        {(() => { const u = ionUnit(s); return u && <p className="mt-1 text-[14px] font-bold text-[#2a3a4d]">{ionLabel(s, u)} <span className="font-normal text-[#5b6c7f]">({u.detail}{u.water ? ` · ${u.water}` : ""}) · 공유 결합 분자가 아니라 이온이 쌓인 결정이에요</span></p>; })()}
        <p className="mt-2 text-[15px] text-[#3b4c60]">
          {s.macro ? `${kindWord} · 원자 ${total.toLocaleString("ko-KR")}개 (` : `원자 ${s.model.atoms.length}개 · 결합 ${s.model.bonds.length}개 (`}{Object.entries(c).map(([k, v]) => `${k} ${v}`).join(" · ")})
        </p>
        {s.macro && <MacroInfo s={s} />}
        <label className="mt-2 flex items-center gap-2 text-[14px] text-[#3b4c60]"><input type="checkbox" checked={adv} onChange={(e) => setAdv(e.target.checked)} /> 고급 모드 (연구자용 분석)</label>
        {adv && (s.macro ? <p className="mt-2 text-[14px] text-[#5b6c7f]">구조 자료가 없는 물질이라 SMILES·3D 분석을 하지 않아요.</p> : <AdvancedPanel s={s} />)}
        {virtual ? (
          <>
            <p className="mt-3 rounded-lg border border-[#9a86e0] bg-[#f3efff] p-3 text-[15px] font-bold text-[#4a2fb0]">가상 물질 · 실제 존재와 안정성은 확인되지 않았어요</p>
            <p className="mt-2 text-[14px] text-[#4d5e72]">{s.ionic ? "원자 개수에 맞는 이온 조합을 찾아 그린 후보예요." : "원자 개수와 연결 구조를 게임의 원자가 규칙에 맞춰 만든 후보예요."} 이름은 조합 결과에 영향을 주지 않아요.</p>
            <SharedBox key={s.id} s={s} />
            <Realism s={s} />
          </>
        ) : (
          <>
            {s.caveat && <p className="mt-3 rounded-lg border border-[#e2b75a] bg-[#fff8e6] p-3 text-[14px] leading-relaxed text-[#6a4a00]"><b>알아 두세요</b> · {s.caveat}</p>}
            {koDesc(s.id) && <p className="mt-3 text-[15px] font-semibold leading-relaxed text-[#2a3b50]">{koDesc(s.id)}</p>}
            <p className="mt-3 text-[15px] leading-relaxed text-[#3b4c60]">{koBlurb(s)}</p>
            {(() => { const L = sourceLink(s); return L && (
              <a className="btn-ghost mt-3 inline-block no-underline" href={L.url} target="_blank" rel="noreferrer">자료 출처 보기 ↗ <span className="text-[12px] font-normal">{L.label}</span></a>
            ); })()}
            {s.source && (
              <p className="mt-2 text-[13px] leading-relaxed text-[#5b6c7f]">
                자료 출처: <a className="underline" href={s.source.url} target="_blank" rel="noreferrer">{s.source.label}</a>
                {s.source.license && <> · <a className="underline" href={s.source.license.url} target="_blank" rel="noreferrer">{s.source.license.label}</a></>}
                {s.source.changes && <> · {s.source.changes}</>}
              </p>
            )}
          </>
        )}
        <Reading s={s} open />
        {onReplay && s.kind !== "element" && <button type="button" className="btn-ghost mt-4 mr-2" onClick={() => onReplay(s)}>▶ 합쳐지는 모습 다시 보기</button>}
        {owned || !virtual ? (
          <button type="button" className="btn-ghost mt-4" onClick={() => onUse(s.id)}>재료로 쓰기</button>
        ) : (
          <p className="mt-4 text-[13px] leading-relaxed text-[#5b6c7f]">아직 내 도감에 없는 가상 물질이에요. 직접 조합해서 만들면 도감에 담기고 재료로 쓸 수 있어요.</p>
        )}
      </div>
    </div>
  );
}

export function Help() {
  return (
    <div className="space-y-4 text-[15px] leading-relaxed text-[#2a3a4d]">
      <p>재료함에서 원소나 물질을 눌러(또는 끌어서) <b>실험대</b>에 놓아요. 재료를 다른 재료 가까이 끌어가면 서로 붙어 한 덩어리가 돼요. 덩어리의 <b>조합하기</b>를 누르면 결과를 알려 줘요. 덩어리 안의 재료를 끌어내면 다시 떼어낼 수 있고, 재료는 줄어들지 않아요.</p>
      <ul className="list-disc space-y-2 pl-5">
        <li><b>실제 물질</b>: 미리 검증한 데이터와 원자 구성이 같을 때예요. 아스피린 같은 약 성분도 있어요. 이 게임은 원자 구성이 같으면 같은 물질로 보고, 같은 구성의 다른 구조는 구분하지 않아요. 원소를 섞기만 한다고 현실에서 그 물질이 생기는 것은 아니에요.</li>
        <li><b>가상 물질</b>: 알려진 물질은 아니지만 결합 자리와 현실성 규칙(결합 종류, 산소·질소 비율, 고리 크기 등)을 모두 통과한 구성이에요. 누가 봐도 어색한 구성은 만들어지지 않고 이유를 알려 줘요. 실제로 있는지, 안정한지는 확인되지 않았어요.</li>
        <li><b>조합 불발</b>: 결합 자리가 남거나 짝이 안 맞아 새 물질이 만들어지지 않았다는 뜻이에요. 자연에서 불가능하다는 뜻은 아니에요. 한 덩어리는 원자 60개까지 판정해요.</li>
      </ul>
      <div className="rounded-xl border border-[#d6dfe8] bg-[#f3f6fa] p-4">
        <p className="font-bold text-[#0f1f30]">이런 실험도 해 보세요</p>
        <ul className="mt-2 list-disc space-y-1.5 pl-5">
          <li>수소 ×2 + 산소 ×1을 놓고 붙여서 물 만들기 (&lsquo;한 번에 놓을 개수&rsquo;로 한꺼번에 놓을 수 있어요)</li>
          <li>탄소 ×9 + 수소 ×8 + 산소 ×4로 아스피린 모형 만들기</li>
          <li>조합이 불발되면 결과 창의 &lsquo;다음에 이렇게 해 보세요&rsquo;를 따라 재료 개수를 바꿔 보기</li>
          <li>가상 물질은 탄소·수소가 있는 구성 중 알려진 물질이 아닌 것에서만 나와요. 작은 분자는 대부분 이미 알려진 물질이라 실제 물질로 판정돼요</li>
        </ul>
      </div>
      <p>막히면 도전과제 카드의 <b>힌트 보기</b>를 눌러 보세요. 힌트는 세 단계로, 누를 때마다 하나씩 열려요. 마지막 힌트에는 정답 구성이 나와요.</p>
      <p className="text-[14px] text-[#5b6c7f]">진행 상황(도감, 가상 물질, 해금)은 이 브라우저에 저장돼요. 로그인해서 서버에 등록한 가상 물질의 이름과 만든 사람은 서버에 저장돼서 다른 사람에게도 보여요. 실험대 배치는 새로고침하면 비워져요. 약 분자는 구조 공부용 모형이며 복용 정보가 아니에요.</p>
    </div>
  );
}

export function ElementCard({ sym, unlocked, onUse }: { sym: string; unlocked: boolean; onUse: (id: string) => void }) {
  const i = elementInfo(sym);
  const st = atomStyleOf(sym);
  const val = VALENCES[sym];
  const row = (k: string, v: string) => (<div className="flex justify-between gap-3 border-b border-[#dde5ed] py-1.5 text-[15px]"><dt className="text-[#5b6c7f]">{k}</dt><dd className="text-right font-semibold text-[#0f1f30]">{v}</dd></div>);
  return (
    <div className="grid gap-5 md:grid-cols-[200px_minmax(0,1fr)]">
      <div className="flex flex-col items-center gap-2">
        <span className="grid h-32 w-32 place-items-center rounded-full text-5xl font-extrabold" style={{ background: st.fill, color: st.text }}>{sym}</span>
        <p className="text-sm text-[#5b6c7f]">원자번호 {i.n}</p>
      </div>
      <div>
        <p className="text-2xl font-extrabold">{i.name} <span className="text-[#5b6c7f]">({sym})</span></p>
        <p className="mt-1 text-[15px] leading-relaxed text-[#2a3a4d]">{i.about}</p>
        <dl className="mt-3">
          {row("분류", i.category)}
          {row("상온 상태", i.state)}
          {row("주기 · 족", `${i.period}주기${i.group ? ` · ${i.group}족` : ""}`)}
          {row("전기 음성도(폴링)", i.en ? String(i.en) : "알려지지 않았어요")}
          {row("이 게임의 결합 자리", val ? val.join(" · ") + "개" : "아직 결합 규칙이 없어요")}
        </dl>
        <p className="mt-3 text-[15px] leading-relaxed text-[#3b4c60]"><b className="text-[#0f1f30]">쓰임</b> {i.uses}</p>
        {!i.detailed && <p className="mt-1 text-[13px] text-[#5b6c7f]">이 원소는 기본 정보만 담았어요. 자세한 설명은 앞으로 채울 예정이에요.</p>}
        <p className="mt-2 text-[12px] text-[#5b6c7f]">전기 음성도 값은 폴링 척도 기준이고, 문헌마다 조금 다를 수 있어요.</p>
        {unlocked ? <button type="button" className="btn-main mt-4" onClick={() => onUse(sym)}>실험대에 놓기</button> : <p className="mt-4 rounded-lg border border-[#bccadb] bg-[#f3f6fa] p-3 text-[14px] text-[#3b4c60]">🔒 아직 잠겨 있어요. 도전과제를 완료하면 쓸 수 있는 원소가 늘어나요.</p>}
      </div>
    </div>
  );
}
