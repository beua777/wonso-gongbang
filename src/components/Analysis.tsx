import { useEffect, useState } from "react";
import { composition, type Substance } from "../game/chem";
import { optimize3D, toXYZ } from "../game/ff3d";
import { toSmiles } from "../game/smiles";

const MASS: Record<string, number> = { H: 1.008, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Na: 22.99, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, K: 39.098, Ca: 40.078, Fe: 55.845, Cu: 63.546, Zn: 65.38, Ge: 72.63, As: 74.922, Se: 78.971, Br: 79.904, Ag: 107.87, I: 126.9, Li: 6.94, Be: 9.012, Sr: 87.62, Ba: 137.33, Rb: 85.468, Cs: 132.91 };

export function useAdvanced() {
  const [on, set] = useState(() => localStorage.getItem("adv") === "1");
  return [on, (v: boolean) => { localStorage.setItem("adv", v ? "1" : "0"); set(v); }] as const;
}

export function Realism({ s }: { s: Substance }) {
  const a = s.assess;
  if (!a) return null;
  const bad = a.checks.filter((c) => !c.ok);
  return (
    <div className="mt-2 text-[14px]">
      <p className={`font-bold ${bad.length ? "text-[#c2410c]" : "text-[#15803d]"}`}>
        {bad.length ? `현실성 낮음 · ${bad.length}개 항목이 어긋나요` : "구조 규칙은 모두 통과했어요"}
      </p>
      <p className="mt-1 text-[#4d5e72]">규칙에 맞는다는 것은 존재 가능성의 ‘후보’라는 뜻이에요. 실제로 만들어지는지, 안정한지는 실험이나 정밀 계산으로 확인해야 해요.</p>
      <ul className="mt-2 space-y-1">
        {a.checks.map((c) => (
          <li key={c.title} className="flex gap-2 text-[13px] text-[#3b4c60]">
            <span aria-hidden>{c.ok ? "✅" : "⚠️"}</span>
            <span><b className="text-[#0f1f30]">{c.title}</b> {c.why}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Hit = { cid: number; title: string; formula: string };

export function AdvancedPanel({ s }: { s: Substance }) {
  const smiles = toSmiles(s.model);
  const comp = composition(s.model);
  const mw = Object.entries(comp).reduce((t, [e, n]) => t + (MASS[e] ?? 0) * n, 0);
  const missing = Object.keys(comp).some((e) => !MASS[e]);
  const geo = optimize3D(s.model);
  const [hits, setHits] = useState<Hit[] | "loading" | "error">("loading");
  useEffect(() => {
    let live = true;
    setHits("loading");
    const u = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/fastidentity/smiles/${encodeURIComponent(smiles)}/property/Title,MolecularFormula,IsomericSMILES/JSON?identity_type=same_connectivity`;
    fetch(u).then((r) => (r.ok ? r.json() : { PropertyTable: { Properties: [] } })).then((j) => {
      if (!live) return;
      const rows = (j.PropertyTable?.Properties ?? []) as { CID: number; Title: string; MolecularFormula: string; IsomericSMILES: string }[];
      setHits(rows.filter((r) => !/\[\d+|\[[DT]/.test(r.IsomericSMILES ?? "") && !/^schembl|-d\d/i.test(r.Title ?? "")).slice(0, 5).map((r) => ({ cid: r.CID, title: r.Title, formula: r.MolecularFormula })));
    }).catch(() => live && setHits("error"));
    return () => { live = false; };
  }, [smiles]);
  const save = (name: string, text: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const row = (k: string, v: string) => <div className="flex justify-between gap-3 border-b border-[#dde5ed] py-1 text-[14px]"><dt className="text-[#5b6c7f]">{k}</dt><dd className="break-all text-right font-mono text-[#0f1f30]">{v}</dd></div>;
  return (
    <div className="mt-4 rounded-lg border border-[#bccadb] bg-[#f3f6fa] p-3">
      <p className="font-bold text-[#0f1f30]">고급 분석</p>
      <dl className="mt-1">
        {row("SMILES", smiles)}
        {row("몰 질량(g/mol)", missing ? "계산 불가" : mw.toFixed(2))}
        {geo && row("3D 변형 에너지(상대값)", `${(geo.energy.bond + geo.energy.angle).toFixed(2)} (무거운 원자당 ${geo.strainPerHeavy.toFixed(2)})`)}
      </dl>
      <p className="mt-2 text-[13px] font-bold text-[#0f1f30]">알려진 물질 대조 (PubChem, 연결 구조 기준)</p>
      {hits === "loading" && <p className="text-[13px] text-[#5b6c7f]">조회하는 중이에요…</p>}
      {hits === "error" && <p className="text-[13px] text-[#5b6c7f]">조회하지 못했어요. 인터넷 연결을 확인해 주세요.</p>}
      {Array.isArray(hits) && (hits.length ? (
        <ul className="text-[13px] text-[#3b4c60]">{hits.map((h) => <li key={h.cid}>· <a className="underline" target="_blank" rel="noreferrer" href={`https://pubchem.ncbi.nlm.nih.gov/compound/${h.cid}`}>{h.title}</a> {h.formula} (CID {h.cid})</li>)}</ul>
      ) : <p className="text-[13px] text-[#c2410c]">PubChem에서 같은 연결 구조를 찾지 못했어요. 새로운 구조이거나 이온·무기 화합물이라 조회가 안 되는 경우예요.</p>)}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn-ghost" onClick={() => save(`${s.formula}.smi`, smiles + "\n")}>SMILES 저장</button>
        {geo && <button type="button" className="btn-ghost" onClick={() => save(`${s.formula}.xyz`, toXYZ(geo, s.formula))}>3D 좌표(XYZ) 저장</button>}
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-[#5b6c7f]">3D 구조와 변형 에너지는 결합 길이·각도만 쓰는 간이 계산이라 정밀 양자화학 결과가 아니에요. 같은 분자식·연결이라도 입체 이성질체나 실제 안정성은 구분하지 못해요.</p>
    </div>
  );
}
