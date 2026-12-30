import type { Model } from "./chem";

/** 모형을 SMILES 로 바꾼다. 모든 원자를 대괄호로 쓰고 수소 개수를 명시해서 해석이 갈리지 않게 한다. */
export function toSmiles(m: Model): string {
  const heavy = m.atoms.filter((a) => a.el !== "H");
  if (!heavy.length) return m.atoms.length === 2 ? "[H][H]" : "[H]";
  const byId = new Map(m.atoms.map((a) => [a.id, a]));
  const nb = new Map<string, { to: string; o: number }[]>();
  const hs = new Map<string, number>();
  for (const a of heavy) { nb.set(a.id, []); hs.set(a.id, 0); }
  for (const b of m.bonds) {
    if (b.ionic) continue;
    const A = byId.get(b.a)!, B = byId.get(b.b)!;
    if (A.el === "H" && B.el !== "H") hs.set(B.id, (hs.get(B.id) ?? 0) + 1);
    else if (B.el === "H" && A.el !== "H") hs.set(A.id, (hs.get(A.id) ?? 0) + 1);
    else if (A.el !== "H" && B.el !== "H") { nb.get(A.id)!.push({ to: B.id, o: b.order }); nb.get(B.id)!.push({ to: A.id, o: b.order }); }
  }
  const seen = new Set<string>();
  const closure = new Map<string, { n: number; o: number }[]>();
  const order: string[] = [];
  let ring = 0;
  const tree = new Map<string, string>();
  const dfs1 = (id: string, from: string | null) => {
    seen.add(id); order.push(id);
    for (const { to, o } of nb.get(id)!) {
      if (to === from) continue;
      if (seen.has(to)) {
        if (order.indexOf(to) < order.indexOf(id) && !(closure.get(id) ?? []).some((c) => c.n < 0)) {
          const n = ++ring;
          (closure.get(to) ?? closure.set(to, []).get(to)!).push({ n, o });
          (closure.get(id) ?? closure.set(id, []).get(id)!).push({ n, o: 0 });
        }
      } else { tree.set(to, id); dfs1(to, id); }
    }
  };
  const done = new Set<string>();
  const sym = ["", "", "=", "#"];
  const atomStr = (id: string) => {
    const a = byId.get(id)!;
    const h = hs.get(id)!;
    const trip = nb.get(id)!.some((e) => e.o === 3 && byId.get(e.to)!.el !== a.el);
    const co = a.el === "O" && trip && nb.get(id)!.length === 1 ? 1 : a.el === "C" && trip && nb.get(id)!.length === 1 && h === 0 && byId.get(nb.get(id)![0].to)!.el === "O" ? -1 : 0;
    const qq = a.q ?? co;
    const q = qq ? (qq > 0 ? "+" : "-") + (Math.abs(qq) > 1 ? Math.abs(qq) : "") : "";
    return `[${a.el}${h ? (h > 1 ? `H${h}` : "H") : ""}${q}]`;
  };
  const emit = (id: string, from: string | null): string => {
    done.add(id);
    let out = atomStr(id);
    for (const c of closure.get(id) ?? []) out += (c.o ? sym[c.o] : "") + (c.n > 9 ? `%${c.n}` : c.n);
    const kids = nb.get(id)!.filter((e) => e.to !== from && tree.get(e.to) === id && !done.has(e.to));
    kids.forEach((e, i) => {
      const part = sym[e.o] + emit(e.to, id);
      out += i < kids.length - 1 ? `(${part})` : part;
    });
    return out;
  };
  const parts: string[] = [];
  for (const a of heavy) if (!seen.has(a.id)) { dfs1(a.id, null); parts.push(emit(a.id, null)); }
  return parts.join(".");
}
