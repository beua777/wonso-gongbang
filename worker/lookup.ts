import type { Hono } from "hono";
import type { Bindings } from "./lib";
import { dirty } from "./real";

const PUG = "https://pubchem.ncbi.nlm.nih.gov/rest/pug";
const VALENCE: Record<string, number[]> = {
  H: [1], B: [3], C: [4], N: [3], O: [2], F: [1], Si: [4], P: [3, 5], S: [2, 4, 6], Cl: [1], Br: [1], I: [1, 3, 5], Se: [2, 4, 6], As: [3, 5], Ge: [4], Sn: [4, 2], Te: [2, 4, 6],
};
const CHARGED: Record<string, number[]> = { "N+1": [4], "O+1": [3], "O-1": [1], "N-1": [2], "C-1": [3], "B-1": [4], "S+1": [3], "P+1": [4] };

type Row = { cid: number; name: string; formula: string; atoms: string; bonds: string };

async function pug(path: string): Promise<any> {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(PUG + path, { signal: AbortSignal.timeout(15000), headers: { accept: "application/json" } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`pubchem ${r.status}`);
    const j: any = await r.json();
    if (j.Waiting?.ListKey) {
      await new Promise(res => setTimeout(res, 1200));
      const k = await fetch(`${PUG}/compound/listkey/${j.Waiting.ListKey}/cids/JSON`, { signal: AbortSignal.timeout(15000) });
      if (k.ok) { const kj: any = await k.json(); if (!kj.Waiting) return kj; }
      continue;
    }
    return j;
  }
  throw new Error("pubchem waiting");
}

export function parseSdf(sdf: string, formula: Record<string, number>): { atoms: string; bonds: string } | null {
  const L = sdf.split("\n");
  const na = +L[3].slice(0, 3), nb = +L[3].slice(3, 6);
  if (!na) return null;
  let el: string[] = [], xy: [number, number][] = [], ch: number[] = new Array(na).fill(0);
  for (let k = 0; k < na; k++) { const l = L[4 + k]; el.push(l.slice(31, 34).trim()); xy.push([+l.slice(0, 10), +l.slice(10, 20)]); }
  let bonds: [number, number, number][] = [];
  for (let k = 0; k < nb; k++) { const l = L[4 + na + k]; bonds.push([+l.slice(0, 3) - 1, +l.slice(3, 6) - 1, +l.slice(6, 9)]); }
  for (const l of L) if (l.startsWith("M  CHG")) { const t = l.trim().split(/\s+/).slice(3); for (let j = 0; j + 1 < t.length; j += 2) ch[+t[j] - 1] = +t[j + 1]; }
  if (bonds.some(b => b[2] < 1 || b[2] > 3)) return null;
  const explicit = new Array(na).fill(0);
  const drop = new Set<number>();
  for (const [a, b] of bonds) {
    if (el[a] === "H" && el[b] !== "H") { explicit[b]++; drop.add(a); }
    else if (el[b] === "H" && el[a] !== "H") { explicit[a]++; drop.add(b); }
  }
  const map = new Map<number, number>(); const keep: number[] = [];
  el.forEach((_, i) => { if (!drop.has(i)) { map.set(i, keep.length); keep.push(i); } });
  const heavy = keep.length;
  const sum = new Array(na).fill(0);
  for (const [a, b, o] of bonds) if (!drop.has(a) && !drop.has(b)) { sum[a] += o; sum[b] += o; }
  const h: number[] = []; const comp: Record<string, number> = {};
  for (const i of keep) {
    const e = el[i], q = ch[i];
    const allowed = q ? CHARGED[`${e}${q > 0 ? "+" : ""}${q}`] : VALENCE[e];
    let hh = explicit[i];
    if (allowed && !explicit[i]) { const t = allowed.find(v => v >= sum[i]); hh = t === undefined ? 0 : t - sum[i]; }
    h.push(hh);
    comp[e] = (comp[e] ?? 0) + 1;
    if (hh) comp.H = (comp.H ?? 0) + hh;
  }
  const want = Object.entries(formula), got = Object.entries(comp);
  if (want.length !== got.length || want.some(([e, n]) => comp[e] !== n)) return null;
  const xs = keep.map(i => xy[i][0]), ys = keep.map(i => xy[i][1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const hb = bonds.filter(([a, b]) => map.has(a) && map.has(b));
  const len = hb.length ? hb.reduce((s, [a, b]) => s + Math.hypot(xy[a][0] - xy[b][0], xy[a][1] - xy[b][1]), 0) / hb.length : 1;
  const k = len > 0 ? 1.2 / len : 1.2;
  const r2 = (v: number) => String(+v.toFixed(2));
  const atoms = keep.map((i, n) => {
    let t = `${el[i]},${r2((xy[i][0] - cx) * k)},${r2(-(xy[i][1] - cy) * k)}`;
    if (h[n] || ch[i]) t += `,${h[n]}`;
    if (ch[i]) t += `,${ch[i]}`;
    return t;
  }).join(" ");
  const bs = hb.map(([a, b, o]) => `${map.get(a)}${o === 3 ? "#" : o === 2 ? "=" : "-"}${map.get(b)}`).join(" ");
  void heavy;
  return { atoms, bonds: bs };
}

async function search(hill: string, comp: Record<string, number>): Promise<Row | null> {
  const ids = await pug(`/compound/fastformula/${hill}/cids/JSON?MaxRecords=25`);
  const cids: number[] = ids?.IdentifierList?.CID ?? [];
  if (!cids.length) return null;
  const props = await pug(`/compound/cid/${cids.join(",")}/property/Title,MolecularFormula,Charge,CanonicalSMILES,IsotopeAtomCount/JSON`);
  const list: any[] = props?.PropertyTable?.Properties ?? [];
  const ok = list.filter(p => p.MolecularFormula === hill && !p.Charge && !p.IsotopeAtomCount && saltOk(String(p.CanonicalSMILES ?? p.ConnectivitySMILES ?? "")));
  for (const p of ok.sort((a, b) => cids.indexOf(a.CID) - cids.indexOf(b.CID)).slice(0, 5)) {
    const r = await fetch(`${PUG}/compound/cid/${p.CID}/record/SDF?record_type=2d`, { signal: AbortSignal.timeout(15000) });
    if (r.status === 404) continue;
    if (!r.ok) throw new Error(`pubchem sdf ${r.status}`);
    const parsed = parseSdf(await r.text(), comp);
    if (parsed) return { cid: p.CID, name: String(p.Title ?? "").trim(), formula: hill, ...parsed };
  }
  return null;
}

const ION = /^\[[A-Z][a-z]?(?:H\d?)?[+-]\d?\]$/;
const saltOk = (smi: string) => {
  const parts = smi.split(".");
  if (parts.length === 1) return true;
  const many = new Set(parts.filter((x) => !ION.test(x) && x !== "O"));
  return many.size <= 1;
};
const RECHECK_DAYS = 30;
const UA = { "user-agent": "wonso-gongbang/1.0 (chemistry sandbox)" };
const SUBD = "₀₁₂₃₄₅₆₇₈₉";
const norm = (f: string) => f.replace(/[₀-₉]/g, (c) => String(SUBD.indexOf(c))).replace(/\s/g, "");

/** PubChem에 구조가 없을 때, 위키데이터에 같은 분자식(P274)의 항목이 있으면 이름만 가져온다. */
async function wikidata(hill: string): Promise<Row | null> {
  const s = await fetch(`https://www.wikidata.org/w/api.php?action=query&list=search&format=json&srlimit=8&srsearch=${encodeURIComponent("haswbstatement:P274=" + hill)}`, { headers: UA, signal: AbortSignal.timeout(15000) });
  if (!s.ok) throw new Error(`wikidata ${s.status}`);
  const ids: string[] = ((await s.json()) as any).query?.search?.map((x: any) => x.title) ?? [];
  if (!ids.length) return null;
  const e = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels|claims&languages=ko|en&ids=${ids.join("|")}`, { headers: UA, signal: AbortSignal.timeout(15000) });
  if (!e.ok) throw new Error(`wikidata ${e.status}`);
  const ents: any = ((await e.json()) as any).entities ?? {};
  for (const id of ids) {
    const en = ents[id];
    const vals: string[] = (en?.claims?.P274 ?? []).map((c: any) => norm(String(c.mainsnak?.datavalue?.value ?? "")));
    if (!vals.includes(hill)) continue;
    const name = en.labels?.ko?.value ?? en.labels?.en?.value;
    if (!name || /^Q\d+$/.test(name)) continue;
    return { cid: -Number(id.slice(1)), name, formula: hill, atoms: "", bonds: "" };
  }
  return null;
}

const SYMS = /^(?:[A-Z][a-z]?\d{0,3})+$/;
function parse(f: string): Record<string, number> | null {
  if (!SYMS.test(f)) return null;
  const c: Record<string, number> = {};
  for (const m of f.matchAll(/([A-Z][a-z]?)(\d*)/g)) c[m[1]] = (c[m[1]] ?? 0) + (m[2] ? +m[2] : 1);
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  return total <= 10_000_000 && Object.keys(c).length >= 2 && Object.keys(c).length <= 10 ? c : null;
}

export function mountLookup(app: Hono<{ Bindings: Bindings }>) {
  app.get("/found", async c => {
    const { results } = await c.env.DB.prepare("SELECT cid, name, formula, atoms, bonds FROM found_substance WHERE found = 1 ORDER BY created_at LIMIT 3000").all();
    return c.json({ rows: results });
  });

  app.get("/lookup", async c => {
    const f = c.req.query("f") ?? "";
    const comp = parse(f);
    if (!comp) return c.json({ found: false });
    const hit = await c.env.DB.prepare("SELECT * FROM found_substance WHERE key = ?").bind(f).first<any>();
    const stale = hit && !hit.found && Date.now() - Date.parse(hit.created_at) > RECHECK_DAYS * 864e5; // 못 찾았던 조합은 한 달 뒤 다시 찾아 본다
    if (hit && !stale) return c.json(hit.found ? { found: true, row: { cid: hit.cid, name: hit.name, formula: hit.formula, atoms: hit.atoms, bonds: hit.bonds } } : { found: false });
    let row: Row | null;
    try {
      const work = (async () => (await search(f, comp)) ?? (await wikidata(f)))();
      work.catch(() => {});
      row = await Promise.race([work, new Promise<never>((_, no) => setTimeout(() => no(new Error("시간 초과")), 20000))]);
    } catch (e) { console.error("[lookup]", String(e)); return c.json({ found: false, retry: true }); }
    if (row) {
      await c.env.DB.prepare("INSERT OR REPLACE INTO found_substance (key, found, cid, name, formula, atoms, bonds) VALUES (?, 1, ?, ?, ?, ?, ?)").bind(f, row.cid, row.name, row.formula, row.atoms, row.bonds).run();
      dirty();
    } else await c.env.DB.prepare("INSERT OR REPLACE INTO found_substance (key, found) VALUES (?, 0)").bind(f).run();
    return c.json(row ? { found: true, row } : { found: false });
  });
}
