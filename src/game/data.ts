import { declutter } from "./declutter";
import known from "./known.json";
import { type Atom, type Bond, type Model, type Substance, VALENCE, composition, singleAtom, ELEMENTS, compKey } from "./chem";

const A = (id: string, el: string, x: number, y: number): Atom => ({ id, el, x, y });
const B = (a: string, b: string, order: 1 | 2 | 3 = 1): Bond => ({ a, b, order });

const polar = (x: number, y: number, deg: number, len: number): [number, number] => {
  const r = (deg * Math.PI) / 180;
  return [x + len * Math.cos(r), y + len * Math.sin(r)];
};

function glucose(): Model {
  const atoms: Atom[] = [];
  const bonds: Bond[] = [];
  const R = 1.3;
  const ring = ["O5", "C1", "C2", "C3", "C4", "C5"];
  const ang: Record<string, number> = {};
  ring.forEach((id, k) => {
    const deg = -90 + 60 * k;
    ang[id] = deg;
    const [x, y] = polar(0, 0, deg, R);
    atoms.push(A(id, id === "O5" ? "O" : "C", x, y));
    if (k > 0) bonds.push(B(ring[k - 1], id));
  });
  bonds.push(B("C5", "O5"));
  const find = (id: string) => atoms.find((a) => a.id === id)!;
  const sub = (from: string, id: string, el: string, deg: number, len: number) => {
    const f = find(from);
    const [x, y] = polar(f.x, f.y, deg, len);
    atoms.push(A(id, el, x, y));
    bonds.push(B(from, id));
  };
  for (const c of ["C1", "C2", "C3", "C4"]) {
    sub(c, `O${c[1]}`, "O", ang[c], 1.15);
    sub(`O${c[1]}`, `HO${c[1]}`, "H", ang[c] - 50, 0.85);
    sub(c, `H${c[1]}`, "H", ang[c] + 55, 0.85);
  }
  sub("C5", "C6", "C", ang.C5, 1.15);
  sub("C5", "H5", "H", ang.C5 + 55, 0.85);
  sub("C6", "O6", "O", 175, 1.15);
  sub("O6", "HO6", "H", 120, 0.85);
  sub("C6", "H6a", "H", 250, 0.85);
  sub("C6", "H6b", "H", 90, 0.85);
  return { atoms, bonds };
}

const real = (id: string, name: string, formula: string, atoms: Atom[], bonds: Bond[], blurb: string, cardIds?: string[]): Substance => ({
  id, name, formula, kind: "real", model: { atoms, bonds }, blurb, cardIds,
});

const bent = (c: string, h = c === "S" ? 0.95 : 0.79) => [A("c", c, 0, 0), A("h1", "H", -h, 0.61), A("h2", "H", h, 0.61)];

const REAL: Substance[] = [
  real("water", "물", "H2O", bent("O").map((a) => (a.id === "c" ? { ...a, id: "o" } : a)), [B("o", "h1"), B("o", "h2")], "수소 원자 2개가 산소 원자 1개에 붙은 굽은 모양 분자예요. 생명체에게 꼭 필요한 용매예요."),
  real("water_dimer", "물 이합체", "H4O2", [A("o1", "O", -1.1, 0), A("h1", "H", -1.9, 0.6), A("hd", "H", -0.2, 0.25), A("o2", "O", 1.8, 0.4), A("h2", "H", 2.5, 1.0), A("h3", "H", 2.5, -0.2)], [B("o1", "h1"), B("o1", "hd"), B("o2", "h2"), B("o2", "h3"), { a: "hd", b: "o2", order: 1, ionic: true }], "물 분자 두 개가 수소 결합으로 짝을 이룬 구조예요(영어 이름 Water dimer). 실선은 분자 안의 O–H 결합, 점선은 두 분자 사이의 수소 결합이에요. 기체 상태에서 분광학으로 연구된 가장 작은 물 덩어리예요."),
  real("carbon_dioxide", "이산화탄소", "CO2", [A("o1", "O", -1.2, 0), A("c", "C", 0, 0), A("o2", "O", 1.2, 0)], [B("c", "o1", 2), B("c", "o2", 2)], "탄소 원자 1개 양쪽에 산소 원자가 이중 결합한 직선 모양 분자예요. 탄산음료의 기포와 식물의 광합성 재료예요."),
  real("ammonia", "암모니아", "NH3", [A("n", "N", 0, 0), A("h1", "H", 0, -1), A("h2", "H", -0.87, 0.5), A("h3", "H", 0.87, 0.5)], [B("n", "h1"), B("n", "h2"), B("n", "h3")], "질소 원자 1개에 수소 원자 3개가 붙은 삼각뿔 모양 분자예요(그림은 평면으로 단순화했어요). 비료 원료로 널리 쓰여요."),
  real("methane", "메테인", "CH4", [A("c", "C", 0, 0), A("h1", "H", -0.8, -0.8), A("h2", "H", 0.8, -0.8), A("h3", "H", -0.8, 0.8), A("h4", "H", 0.8, 0.8)], [B("c", "h1"), B("c", "h2"), B("c", "h3"), B("c", "h4")], "탄소 원자 1개에 수소 원자 4개가 붙은 가장 단순한 탄화수소예요. 천연가스의 주성분이에요."),
  real("carbon_monoxide", "일산화탄소", "CO", [A("c", "C", -0.6, 0), A("o", "O", 0.6, 0)], [B("c", "o", 3)], "탄소와 산소가 삼중 결합으로 묶인 분자예요. 독성이 있는 기체라 환기가 중요해요."),
  real("hydrogen_peroxide", "과산화 수소", "H2O2", [A("o1", "O", -0.45, 0), A("o2", "O", 0.45, 0), A("h1", "H", -1.0, 0.65), A("h2", "H", 1.0, -0.65)], [B("o1", "o2"), B("o1", "h1"), B("o2", "h2")], "산소 원자끼리 이어진 분자예요. 묽은 수용액은 소독이나 표백에 쓰여요."),
  real("hydrogen_sulfide", "황화 수소", "H2S", bent("S").map((a) => (a.id === "c" ? { ...a, id: "s" } : a)), [B("s", "h1"), B("s", "h2")], "황 원자 1개에 수소 원자 2개가 붙은 굽은 모양 분자예요. 달걀 썩는 냄새가 나는 독성 기체예요."),
  real("hydrogen_chloride", "염화 수소", "HCl", [A("h", "H", -0.65, 0), A("cl", "Cl", 0.65, 0)], [B("h", "cl")], "수소와 염소가 하나씩 결합한 분자예요. 물에 녹으면 염산이 돼요."),
  real("sulfur_dioxide", "이산화황", "SO2", [A("s", "S", 0, 0), A("o1", "O", -0.95, 0.65), A("o2", "O", 0.95, 0.65)], [B("s", "o1", 2), B("s", "o2", 2)], "황 원자 1개에 산소 원자 2개가 붙은 굽은 모양 분자예요. 자극적인 냄새가 나는 기체예요."),
  real("hydrogen_gas", "수소 기체", "H2", [A("h1", "H", -0.4, 0), A("h2", "H", 0.4, 0)], [B("h1", "h2")], "수소 원자 2개가 결합한 가장 가벼운 기체 분자예요."),
  real("oxygen_gas", "산소 기체", "O2", [A("o1", "O", -0.6, 0), A("o2", "O", 0.6, 0)], [B("o1", "o2", 2)], "산소 원자 2개가 이중 결합한 분자예요. 우리가 호흡할 때 쓰는 기체예요."),
  real("nitrogen_gas", "질소 기체", "N2", [A("n1", "N", -0.55, 0), A("n2", "N", 0.55, 0)], [B("n1", "n2", 3)], "질소 원자 2개가 삼중 결합한 분자예요. 공기의 약 78%를 차지해요."),
  real("carbonic_acid", "탄산", "H2CO3", [A("c", "C", 0, 0), A("o1", "O", 0, -1.2), A("o2", "O", -1.05, 0.65), A("o3", "O", 1.05, 0.65), A("h1", "H", -1.7, 1.2), A("h2", "H", 1.7, 1.2)], [B("c", "o1", 2), B("c", "o2"), B("c", "o3"), B("o2", "h1"), B("o3", "h2")], "이산화탄소가 물에 녹을 때 아주 조금 생기는 약한 산이에요."),
];
const acid = (id: string, name: string, formula: string, center: string, oxo: number, hyd: number, blurb: string): Substance => {
  const atoms: Atom[] = [A("c", center, 0, 0)];
  const bonds: Bond[] = [];
  const total = oxo + hyd;
  const angs = total === 4 ? [-135, -45, 45, 135] : [-90, 30, 150];
  const list = [...Array<string>(oxo).fill("="), ...Array<string>(hyd).fill("-")];
  list.forEach((t, i) => {
    const [x, y] = polar(0, 0, angs[i], 1.25);
    atoms.push(A(`o${i}`, "O", x, y));
    bonds.push(B("c", `o${i}`, t === "=" ? 2 : 1));
    if (t === "-") {
      const [hx, hy] = polar(x, y, angs[i] + (x < 0 ? -40 : 40), 0.85);
      atoms.push(A(`h${i}`, "H", hx, hy));
      bonds.push(B(`o${i}`, `h${i}`));
    }
  });
  return real(id, name, formula, atoms, bonds, blurb);
};
const salt = (id: string, name: string, formula: string, ions: [string, number][], blurb: string): Substance => {
  const atoms = ions.map(([el, q], i) => ({ ...A(`i${i}`, el, (i - (ions.length - 1) / 2) * 1.6, 0), q }));
  const mid = ions.findIndex(([, q]) => Math.abs(q) === Math.max(...ions.map(([, z]) => Math.abs(z))));
  const bonds = atoms.filter((_, i) => i !== mid).map((a) => ({ ...B(`i${mid}`, a.id), ionic: true }));
  return { ...real(id, name, formula, atoms, bonds, blurb), ionic: true };
};
REAL.push(
  real("ozone", "오존", "O3", [A("o1", "O", -1.1, 0.5), { ...A("o2", "O", 0, -0.2), q: 1 }, { ...A("o3", "O", 1.1, 0.5), q: -1 }], [B("o1", "o2", 2), B("o2", "o3")], "산소 원자 3개가 굽은 모양으로 이어진 분자예요. 산소 기체(O2)보다 반응성이 커서 살균과 정수에 쓰고, 높은 하늘의 오존층은 자외선을 막아 줘요. 사람이 많이 마시면 해로워요."),
  real("hypothiocyanous_acid", "하이포티오시안산", "HOSCN", [A("h", "H", -2.4, 0.5), A("o", "O", -1.2, 0), A("s", "S", 0, 0.5), A("c", "C", 1.3, 0), A("n", "N", 2.5, 0)], [B("h", "o"), B("o", "s"), B("s", "c"), B("c", "n", 3)], "H-O-S-C≡N 구조의 산이에요. 침과 눈물 속 효소가 만들어 세균을 막는 데 쓰여요."),
  real("thionyl_imide", "티오닐 이미드", "HNSO", [A("n", "N", -1.2, 0.5), A("s", "S", 0, 0), A("o", "O", 1.25, 0.5), A("h", "H", -2.0, -0.1)], [B("n", "s", 2), B("s", "o", 2), B("n", "h")], "HN=S=O 구조의 무기 화합물이에요. 황 원자가 질소와 산소에 각각 이중 결합하고, 질소에 수소가 붙어 있어요. 반응성이 커서 보통 다른 물질을 합성하는 중간 재료로 다뤄요."),
  real("thionyl_chloride", "염화 티오닐", "SOCl2", [A("s", "S", 0, 0), A("o", "O", 0, -1.3), A("c1", "Cl", -1.3, 0.8), A("c2", "Cl", 1.3, 0.8)], [B("s", "o", 2), B("s", "c1"), B("s", "c2")], "황에 산소 1개와 염소 2개가 붙은 액체예요. 물과 격렬하게 반응하며, 유기 합성에서 카복실산을 산 염화물로 바꾸는 데 써요. 독성과 부식성이 있어요."),
  real("sulfur_trioxide", "삼산화황", "SO3", [A("s", "S", 0, 0), A("o1", "O", 0, -1.3), A("o2", "O", -1.15, 0.65), A("o3", "O", 1.15, 0.65)], [B("s", "o1", 2), B("s", "o2", 2), B("s", "o3", 2)], "황 1개에 산소 3개가 붙은 평면 삼각형 분자예요. 물과 만나면 황산이 돼서 황산 공업의 중간 물질이에요."),
  real("sulfurous_acid", "아황산", "H2SO3", [A("s", "S", 0, 0), A("o1", "O", 0, -1.3), A("o2", "O", -1.15, 0.7), A("o3", "O", 1.15, 0.7), A("h2", "H", -1.9, 1.3), A("h3", "H", 1.9, 1.3)], [B("s", "o1", 2), B("s", "o2"), B("s", "o3"), B("o2", "h2"), B("o3", "h3")], "이산화황이 물에 녹을 때 생기는 약한 산이에요. 순수한 상태로는 거의 얻기 어렵고 수용액에서만 존재해요."),
  acid("sulfuric_acid", "황산", "H2SO4", "S", 2, 2, "황 원자에 산소 4개가 붙은 강한 산이에요. 황이 결합 자리를 6개 쓰는 대표 예이고, 배터리와 비료 공업에 많이 써요. 물에 녹을 때 열이 많이 나서 다루기 위험해요."),
  acid("phosphoric_acid", "인산", "H3PO4", "P", 1, 3, "인 원자에 산소 4개가 붙은 산이에요. 인이 결합 자리를 5개 쓰는 예이고, 콜라의 신맛과 비료에 쓰여요. DNA의 뼈대에도 인산기가 있어요."),
  salt("sodium_chloride", "염화 나트륨", "NaCl", [["Na", 1], ["Cl", -1]], "소금의 주성분이에요. 나트륨이 전자를 하나 내주고 염소가 받아서 서로 반대 전하의 이온이 되어 끌어당기는 이온 결합 화합물이에요. 실제로는 이온이 규칙적으로 쌓인 결정이고, 그림은 한 쌍만 간단히 나타냈어요."),
  salt("magnesium_oxide", "산화 마그네슘", "MgO", [["Mg", 2], ["O", -2]], "마그네슘이 산소와 만나 생기는 흰색 고체예요. 높은 온도에서도 잘 견뎌서 내열 재료로 써요. 2+ 이온과 2− 이온이 이온 결합해요."),
  salt("calcium_chloride", "염화 칼슘", "CaCl2", [["Cl", -1], ["Ca", 2], ["Cl", -1]], "칼슘 이온 1개와 염화 이온 2개로 이루어진 소금이에요. 겨울철 제설제와 제습제로 써요."),
);

const g = glucose();
REAL.push({
  id: "glucose", name: "포도당", formula: "C6H12O6", kind: "real", model: g,
  cardIds: ["O5", "C1", "C2", "C3", "C4", "C5", "C6", "O6"],
  blurb: "탄소 6개로 된 고리 구조의 당이에요. 생물의 중요한 에너지원이에요. 모형은 입체 배치를 생략한 2차원 단순화예요.",
});


// ---- 큰 분자(약 등): 뼈대만 좌표로 적고 수소는 빈 결합 자리에 자동으로 붙인다 ----
const LEN = 1.2;
function withHydrogens(m: Model): Model {
  const atoms = [...m.atoms];
  const bonds = [...m.bonds];
  for (const a of m.atoms) {
    const used = m.bonds.filter((b) => b.a === a.id || b.b === a.id);
    const need = (VALENCE[a.el] ?? 0) - used.reduce((t, b) => t + b.order, 0);
    if (need <= 0) continue;
    const angs = used
      .map((b) => m.atoms.find((x) => x.id === (b.a === a.id ? b.b : b.a))!)
      .map((o) => (Math.atan2(o.y - a.y, o.x - a.x) * 180) / Math.PI)
      .sort((x, y) => x - y);
    let start = angs.length ? angs[angs.length - 1] : -90;
    let gap = 360;
    if (angs.length) {
      gap = 0;
      for (let i = 0; i < angs.length; i++) {
        const from = angs[i];
        const to = i + 1 < angs.length ? angs[i + 1] : angs[0] + 360;
        if (to - from > gap) { gap = to - from; start = from; }
      }
    }
    for (let k = 1; k <= need; k++) {
      const [x, y] = polar(a.x, a.y, start + (gap * k) / (need + 1), 0.85);
      const id = `${a.id}h${k}`;
      atoms.push(A(id, "H", x, y));
      bonds.push(B(a.id, id));
    }
  }
  return { atoms, bonds };
}

function drawn() {
  const atoms: Atom[] = [];
  const bonds: Bond[] = [];
  const get = (id: string) => atoms.find((a) => a.id === id)!;
  const api = {
    add: (id: string, el: string, x: number, y: number) => { atoms.push(A(id, el, x, y)); return api; },
    bond: (a: string, b: string, o: 1 | 2 | 3 = 1) => { bonds.push(B(a, b, o)); return api; },
    sub: (from: string, id: string, el: string, deg: number, o: 1 | 2 | 3 = 1) => {
      const f = get(from);
      const [x, y] = polar(f.x, f.y, deg, LEN);
      atoms.push(A(id, el, x, y));
      bonds.push(B(from, id, o));
      return api;
    },
    ring: (prefix: string) => {
      for (let k = 0; k < 6; k++) {
        const [x, y] = polar(0, 0, -90 + 60 * k, LEN);
        atoms.push(A(`${prefix}${k}`, "C", x, y));
      }
      for (let k = 0; k < 6; k++) bonds.push(B(`${prefix}${k}`, `${prefix}${(k + 1) % 6}`, k % 2 ? 1 : 2));
      return api;
    },
    done: (): { model: Model; heavy: string[] } => ({ model: withHydrogens({ atoms, bonds }), heavy: atoms.map((a) => a.id) }),
  };
  return api;
}

const big = (id: string, name: string, formula: string, d: ReturnType<ReturnType<typeof drawn>["done"]>, blurb: string): Substance => ({
  id, name, formula, kind: "real", model: d.model, cardIds: d.heavy, blurb: `${blurb} 수소 원자는 결합 자리에 맞게 자동으로 붙여 그렸어요.`,
});

const MED = " 약은 반드시 의사·약사의 안내에 따라 써야 해요. 이 모형은 구조를 공부하기 위한 거예요.";

REAL.push(
  big("benzene", "벤젠", "C6H6", drawn().ring("r").done(), "탄소 6개가 육각 고리를 이루는 분자예요. 많은 약과 플라스틱 재료의 기본 뼈대지만, 그 자체는 독성이 있어요."),
  big("ethanol", "에탄올", "C2H6O", drawn().add("c1", "C", 0, 0).sub("c1", "c2", "C", 30).sub("c2", "o", "O", -30).done(), "탄소 2개에 하이드록시기(-OH)가 붙은 알코올이에요. 소독용 알코올과 술의 성분이에요."),
  big("acetic_acid", "아세트산", "C2H4O2", drawn().add("c1", "C", 0, 0).sub("c1", "c2", "C", 30).sub("c2", "o1", "O", 90, 2).sub("c2", "o2", "O", -30).done(), "카복실기(-COOH)가 있는 산이에요. 식초의 신맛을 내요."),
  big("aspirin", "아스피린", "C9H8O4", drawn().ring("r").sub("r1", "c7", "C", -30).sub("c7", "o8", "O", -90, 2).sub("c7", "o9", "O", 30).sub("r2", "o10", "O", 30).sub("o10", "c11", "C", 90).sub("c11", "o12", "O", 30, 2).sub("c11", "c13", "C", 150).done(), `아세틸살리실산이라는 약 성분이에요. 해열·진통·소염에 쓰여요.${MED}`),
  big("acetaminophen", "아세트아미노펜", "C8H9NO2", drawn().ring("r").sub("r0", "o1", "O", -90).sub("r3", "n", "N", 90).sub("n", "c", "C", 30).sub("c", "o2", "O", -30, 2).sub("c", "m", "C", 90).done(), `해열·진통제에 들어가는 약 성분이에요.${MED}`),
  big("ibuprofen", "이부프로펜", "C13H18O2", drawn().ring("r").sub("r0", "c1", "C", -90).sub("c1", "c2", "C", -30).sub("c2", "c3", "C", -90).sub("c2", "c4", "C", 30).sub("r3", "d1", "C", 90).sub("d1", "d2", "C", 150).sub("d1", "d3", "C", 30).sub("d3", "o1", "O", -30, 2).sub("d3", "o2", "O", 90).done(), `소염·진통제에 들어가는 약 성분이에요.${MED}`),
  big("caffeine", "카페인", "C8H10N4O2", drawn()
    .add("c6", "C", 0, -1.2).add("c5", "C", 1.04, -0.6).add("c4", "C", 1.04, 0.6).add("n3", "N", 0, 1.2).add("c2", "C", -1.04, 0.6).add("n1", "N", -1.04, -0.6)
    .add("n7", "N", 2.18, -0.97).add("n9", "N", 2.18, 0.97).add("c8", "C", 2.89, 0)
    .bond("c6", "c5").bond("c5", "c4", 2).bond("c4", "n3").bond("n3", "c2").bond("c2", "n1").bond("n1", "c6")
    .bond("c5", "n7").bond("n7", "c8").bond("c8", "n9", 2).bond("n9", "c4")
    .sub("c6", "o6", "O", -90, 2).sub("c2", "o2", "O", 150, 2).sub("n1", "m1", "C", 210).sub("n3", "m3", "C", 90).sub("n7", "m7", "C", -50)
    .done(), "커피와 차에 들어 있는 각성 성분이에요. 퓨린 고리가 이어진 구조예요."),
);

type KnownRow = { id: string; name: string; formula: string; blurb: string; atoms: (string | number)[][]; bonds: number[][] };
{
  const seen = new Set(REAL.map((s) => compKey(composition(s.model))));
  const ids = new Set(REAL.map((s) => s.id));
  for (const k of known as KnownRow[]) {
    const raw: Atom[] = k.atoms.map((a, i) => ({ id: `a${i}`, el: a[0] as string, x: a[1] as number, y: a[2] as number, ...(a[3] ? { q: a[3] as number } : {}) }));
    const bonds: Bond[] = k.bonds.map(([a, b, o]) => ({ a: `a${a}`, b: `a${b}`, order: o as 1 | 2 | 3 }));
    const atoms = declutter(raw, bonds);
    const key = compKey(composition({ atoms, bonds }));
    if (seen.has(key) || ids.has(k.id)) continue;
    seen.add(key);
    ids.add(k.id);
    REAL.push(real(k.id, k.name, k.formula, atoms, bonds, k.blurb));
  }
}

export const SUBSTANCES: Record<string, Substance> = Object.fromEntries(REAL.map((s) => [s.id, s]));

/**
 * 물질 목록에 더해진 차례대로 담은 배열(Object.values(SUBSTANCES)와 같은 순서)과, 더해질 때마다 올라가는 번호.
 * 수십만 개의 키를 매번 세거나 모으지 않고도 목록 전체를 훑는 값(도전과제 목록, 도감 목록)이 아직 맞는지 알아보는 데 쓴다.
 * 물질을 더할 때는 SUBSTANCES에 직접 쓰지 말고 putSubstance를 부른다.
 */
const ORDER: Substance[] = Object.values(SUBSTANCES);
export const catalog = { version: 0 };
export function putSubstance(id: string, s: Substance) {
  const old = SUBSTANCES[id];
  SUBSTANCES[id] = s;
  if (old === undefined) ORDER.push(s);
  else ORDER[ORDER.indexOf(old)] = s;
  catalog.version++;
}
/** 물질 전체(읽기 전용). 더하는 중에도 같은 배열을 이어서 쓰므로, 훑는 동안 길이가 늘 수 있으면 처음 길이를 따로 적어 둔다. */
export const substanceList = (): readonly Substance[] => ORDER;

export const elementSubstance = (sym: string): Substance => {
  const e = ELEMENTS.find((x) => x.sym === sym)!;
  return { id: sym, name: e.name, formula: sym, kind: "element", model: singleAtom(sym) };
};

export type Focus = {
  atoms: { id: string; el: string; from: [number, number]; to: [number, number] }[];
  before: Bond[];
  after: Bond[];
};

export type Recipe = {
  id: string;
  kind: "assembly" | "reaction";
  inputs: Record<string, number>;
  products: { id: string; qty: number }[];
  equation?: string;
  conditions?: string;
  note?: string;
  focus?: Focus;
};

const asm = (id: string, inputs: Record<string, number>, product: string): Recipe => ({
  id, kind: "assembly", inputs, products: [{ id: product, qty: 1 }],
});

export const RECIPES: Recipe[] = [
  asm("asm-water", { H: 2, O: 1 }, "water"),
  asm("asm-co2", { C: 1, O: 2 }, "carbon_dioxide"),
  asm("asm-nh3", { N: 1, H: 3 }, "ammonia"),
  asm("asm-ch4", { C: 1, H: 4 }, "methane"),
  asm("asm-co", { C: 1, O: 1 }, "carbon_monoxide"),
  asm("asm-h2o2", { H: 2, O: 2 }, "hydrogen_peroxide"),
  asm("asm-h2s", { H: 2, S: 1 }, "hydrogen_sulfide"),
  asm("asm-hcl", { H: 1, Cl: 1 }, "hydrogen_chloride"),
  asm("asm-so2", { S: 1, O: 2 }, "sulfur_dioxide"),
  asm("asm-h2", { H: 2 }, "hydrogen_gas"),
  asm("asm-o2", { O: 2 }, "oxygen_gas"),
  asm("asm-o3", { O: 3 }, "ozone"),
  asm("asm-n2", { N: 2 }, "nitrogen_gas"),
  {
    id: "rx-carbonic", kind: "reaction",
    inputs: { carbon_dioxide: 1, water: 1 },
    products: [{ id: "carbonic_acid", qty: 1 }],
    equation: "CO2 + H2O ⇌ H2CO3",
    conditions: "이산화탄소가 물에 녹을 때 일어나는 가역 반응이에요. 녹은 이산화탄소의 대부분은 그대로 있고 탄산은 아주 조금만 생겨요.",
    note: "확대 화면은 결합이 바뀌는 자리만 단순화해서 보여 줘요.",
    focus: {
      atoms: [
        { id: "C", el: "C", from: [0, 0], to: [0, 0] },
        { id: "O1", el: "O", from: [-1.3, 0], to: [0, -1.3] },
        { id: "O2", el: "O", from: [1.3, 0], to: [-1.15, 0.8] },
        { id: "Ow", el: "O", from: [2.5, 1.7], to: [1.15, 0.8] },
        { id: "Hw1", el: "H", from: [1.7, 1.2], to: [-1.85, 1.4] },
        { id: "Hw2", el: "H", from: [3.3, 1.2], to: [1.85, 1.4] },
      ],
      before: [B("C", "O1", 2), B("C", "O2", 2), B("Ow", "Hw1"), B("Ow", "Hw2")],
      after: [B("C", "O1", 2), B("C", "O2"), B("C", "Ow"), B("O2", "Hw1"), B("Ow", "Hw2")],
    },
  },
  {
    id: "rx-photosynthesis", kind: "reaction",
    inputs: { carbon_dioxide: 6, water: 6 },
    products: [{ id: "glucose", qty: 1 }, { id: "oxygen_gas", qty: 6 }],
    equation: "6 CO2 + 6 H2O → C6H12O6 + 6 O2",
    conditions: "빛 에너지가 필요하고, 엽록체가 있는 식물·조류의 세포 안에서 일어나요.",
    note: "실제로는 수많은 효소 반응 단계를 거쳐요. 여기서는 전체 결과만 간추렸어요. 포도당과 함께 산소도 생겨요.",
  },
  {
    id: "rx-combustion", kind: "reaction",
    inputs: { methane: 1, oxygen_gas: 2 },
    products: [{ id: "carbon_dioxide", qty: 1 }, { id: "water", qty: 2 }],
    equation: "CH4 + 2 O2 → CO2 + 2 H2O",
    conditions: "불꽃 같은 점화가 필요하고, 산소가 충분할 때(완전 연소)의 결과예요. 산소가 모자라면 일산화탄소 등 다른 물질이 생길 수 있어요.",
  },
  {
    id: "rx-water", kind: "reaction",
    inputs: { hydrogen_gas: 2, oxygen_gas: 1 },
    products: [{ id: "water", qty: 2 }],
    equation: "2 H2 + O2 → 2 H2O",
    conditions: "불꽃이나 촉매로 점화해야 하고 매우 격렬하게 반응해요. 직접 시도하면 위험해요.",
  },
  {
    id: "rx-haber", kind: "reaction",
    inputs: { nitrogen_gas: 1, hydrogen_gas: 3 },
    products: [{ id: "ammonia", qty: 2 }],
    equation: "N2 + 3 H2 ⇌ 2 NH3",
    conditions: "높은 온도와 높은 압력, 철 계열 촉매가 필요한 공업 공정(하버-보슈)이에요. 가역 반응이라 일부만 암모니아로 바뀌어요.",
  },
];

export const recipeKey = (inputs: Record<string, number>) =>
  Object.keys(inputs).sort().map((k) => `${k}:${inputs[k]}`).join("|");
export const RECIPE_INDEX = new Map(RECIPES.map((r) => [recipeKey(r.inputs), r]));

export type Quest = { id: string; name: string; target: string; formula: string; reward: string };
/**
 * 도전과제는 위에서 아래로 한 줄씩 이어져요. 과제를 마치면 reward 원소가 열리고, 다음 과제는 그 원소가 들어간 물질이에요.
 * 마지막 28개는 새 원소와 상관없이 점점 큰 분자에 도전하는 과제예요. 새 과제는 맨 뒤에 한 줄 더하면 돼요.
 * formula는 목표 물질의 원자 구성이에요(그 물질이 SUBSTANCES에 있어야 하고, 원자 구성이 같아야 해요).
 * 118개 원소를 모두 여는 경로: 처음 3개 + 과제 115개의 보상 = 118개.
 */
export const QUESTS: Quest[] = [
  { id: "q-water", name: "물", target: "water", formula: "H2O", reward: "N" },
  { id: "q-co2", name: "이산화탄소", target: "carbon_dioxide", formula: "CO2", reward: "S" },
  { id: "q-nh3", name: "암모니아", target: "ammonia", formula: "NH3", reward: "Cl" },
  { id: "q-hcl", name: "염화 수소", target: "hydrogen_chloride", formula: "HCl", reward: "Na" },
  { id: "q-nacl", name: "염화 나트륨", target: "sodium_chloride", formula: "NaCl", reward: "Mg" },
  { id: "q-mgo", name: "산화 마그네슘", target: "magnesium_oxide", formula: "MgO", reward: "Ca" },
  { id: "q-h2so4", name: "황산", target: "sulfuric_acid", formula: "H2SO4", reward: "P" },
  { id: "q-h3po4", name: "인산", target: "phosphoric_acid", formula: "H3PO4", reward: "B" },
  { id: "q-boric_acid", name: "붕산", target: "boric_acid", formula: "H3BO3", reward: "F" },
  { id: "q-hydrogen_fluoride", name: "플루오린화 수소", target: "hydrogen_fluoride", formula: "HF", reward: "Br" },
  { id: "q-w15768", name: "브로민화 나트륨", target: "w15768", formula: "NaBr", reward: "I" },
  { id: "q-hydrogen_iodide", name: "아이오딘화 수소", target: "hydrogen_iodide", formula: "HI", reward: "Li" },
  { id: "q-w422930", name: "염화 리튬", target: "w422930", formula: "LiCl", reward: "Be" },
  { id: "q-w422714", name: "산화 베릴륨", target: "w422714", formula: "BeO", reward: "Al" },
  { id: "q-w177342", name: "산화 알루미늄", target: "w177342", formula: "Al2O3", reward: "Si" },
  { id: "q-w116269", name: "이산화 규소", target: "w116269", formula: "SiO2", reward: "K" },
  { id: "q-w184630", name: "염화 칼륨", target: "w184630", formula: "KCl", reward: "Sc" },
  { id: "q-w418024", name: "산화 스칸듐(III)", target: "w418024", formula: "Sc2O3", reward: "Ti" },
  { id: "q-w193521", name: "이산화 타이타늄", target: "w193521", formula: "TiO2", reward: "V" },
  { id: "q-w409173", name: "산화 바나듐(V)", target: "w409173", formula: "V2O5", reward: "Cr" },
  { id: "q-w407905", name: "산화 크로뮴(III)", target: "w407905", formula: "Cr2O3", reward: "Mn" },
  { id: "q-w407674", name: "이산화 망가니즈", target: "w407674", formula: "MnO2", reward: "Fe" },
  { id: "q-w419170", name: "산화 철(III)", target: "w419170", formula: "Fe2O3", reward: "Co" },
  { id: "q-w407849", name: "염화 코발트(II)", target: "w407849", formula: "CoCl2", reward: "Ni" },
  { id: "q-w29397", name: "염화 니켈(II)", target: "w29397", formula: "NiCl2", reward: "Cu" },
  { id: "q-w421787", name: "산화 구리(II)", target: "w421787", formula: "CuO", reward: "Zn" },
  { id: "q-w190077", name: "산화 아연", target: "w190077", formula: "ZnO", reward: "Ga" },
  { id: "q-w411713", name: "질화 갈륨", target: "w411713", formula: "GaN", reward: "Ge" },
  { id: "q-w419133", name: "이산화 저마늄", target: "w419133", formula: "GeO2", reward: "As" },
  { id: "q-w7739", name: "삼산화 이비소", target: "w7739", formula: "As2O3", reward: "Se" },
  { id: "q-w411386", name: "이산화 셀레늄", target: "w411386", formula: "SeO2", reward: "Kr" },
  { id: "q-w411652", name: "이플루오린화 크립톤", target: "w411652", formula: "KrF2", reward: "Rb" },
  { id: "q-w418909", name: "염화 루비듐", target: "w418909", formula: "RbCl", reward: "Sr" },
  { id: "q-w418413", name: "산화 스트론튬", target: "w418413", formula: "SrO", reward: "Y" },
  { id: "q-w414685", name: "산화 이트륨(III)", target: "w414685", formula: "Y2O3", reward: "Zr" },
  { id: "q-w36200", name: "이산화 지르코늄", target: "w36200", formula: "ZrO2", reward: "Nb" },
  { id: "q-w419787", name: "산화 나이오븀(V)", target: "w419787", formula: "Nb2O5", reward: "Mo" },
  { id: "q-w424257", name: "이황화 몰리브데넘", target: "w424257", formula: "MoS2", reward: "Tc" },
  { id: "q-w4332870", name: "산화 테크네튬(IV)", target: "w4332870", formula: "TcO2", reward: "Ru" },
  { id: "q-w303472", name: "염화 루테늄(III)", target: "w303472", formula: "RuCl3", reward: "Rh" },
  { id: "q-w417410", name: "염화 로듐(III)", target: "w417410", formula: "RhCl3", reward: "Pd" },
  { id: "q-w419904", name: "염화 팔라듐(II)", target: "w419904", formula: "PdCl2", reward: "Ag" },
  { id: "q-w216918", name: "염화 은", target: "w216918", formula: "AgCl", reward: "Cd" },
  { id: "q-w179619", name: "황화 카드뮴", target: "w179619", formula: "CdS", reward: "In" },
  { id: "q-w424955", name: "산화 인듐", target: "w424955", formula: "In2O3", reward: "Sn" },
  { id: "q-w129163", name: "산화 주석(IV)", target: "w129163", formula: "SnO2", reward: "Sb" },
  { id: "q-w409035", name: "삼산화 안티모니", target: "w409035", formula: "Sb2O3", reward: "Te" },
  { id: "q-w425220", name: "이산화 텔루륨", target: "w425220", formula: "TeO2", reward: "Xe" },
  { id: "q-w411225", name: "다이플루오린화 제논", target: "w411225", formula: "XeF2", reward: "Cs" },
  { id: "q-w296694", name: "염화 세슘", target: "w296694", formula: "CsCl", reward: "Ba" },
  { id: "q-w408892", name: "산화 바륨", target: "w408892", formula: "BaO", reward: "La" },
  { id: "q-w417250", name: "산화 란타넘(III)", target: "w417250", formula: "La2O3", reward: "Ce" },
  { id: "q-w411844", name: "산화 세륨(IV)", target: "w411844", formula: "CeO2", reward: "Pr" },
  { id: "q-w411333", name: "염화 프라세오디뮴(III)", target: "w411333", formula: "PrCl3", reward: "Nd" },
  { id: "q-w424466", name: "산화 네오디뮴(III)", target: "w424466", formula: "Nd2O3", reward: "Pm" },
  { id: "q-w1652677", name: "염화 프로메튬(III)", target: "w1652677", formula: "PmCl3", reward: "Sm" },
  { id: "q-w910589", name: "황화 사마륨(III)", target: "w910589", formula: "Sm2S3", reward: "Eu" },
  { id: "q-w5931256", name: "황화 유로퓸(II)", target: "w5931256", formula: "EuS", reward: "Gd" },
  { id: "q-w15628354", name: "브로민화 가돌리늄(III)", target: "w15628354", formula: "GdBr3", reward: "Tb" },
  { id: "q-w410384", name: "브로민화 터븀(III)", target: "w410384", formula: "TbBr3", reward: "Dy" },
  { id: "q-w420191", name: "산화 디스프로슘(III)", target: "w420191", formula: "Dy2O3", reward: "Ho" },
  { id: "q-w421519", name: "산화 홀뮴(III)", target: "w421519", formula: "Ho2O3", reward: "Er" },
  { id: "q-w408349", name: "염화 어븀(III)", target: "w408349", formula: "ErCl3", reward: "Tm" },
  { id: "q-w258759", name: "산화 툴륨(III)", target: "w258759", formula: "Tm2O3", reward: "Yb" },
  { id: "q-w4498217", name: "염화 이터븀(II)", target: "w4498217", formula: "YbCl2", reward: "Lu" },
  { id: "q-w410168", name: "염화 루테튬(III)", target: "w410168", formula: "LuCl3", reward: "Hf" },
  { id: "q-w418740", name: "산화 하프늄(IV)", target: "w418740", formula: "HfO2", reward: "Ta" },
  { id: "q-w425103", name: "오산화 탄탈럼", target: "w425103", formula: "Ta2O5", reward: "W" },
  { id: "q-w417406", name: "삼산화 텅스텐", target: "w417406", formula: "WO3", reward: "Re" },
  { id: "q-w418954", name: "삼산화 레늄", target: "w418954", formula: "ReO3", reward: "Os" },
  { id: "q-w422021", name: "사산화 오스뮴", target: "w422021", formula: "OsO4", reward: "Ir" },
  { id: "q-w418812", name: "산화 이리듐(IV)", target: "w418812", formula: "IrO2", reward: "Pt" },
  { id: "q-w420989", name: "염화 백금(II)", target: "w420989", formula: "PtCl2", reward: "Au" },
  { id: "q-w174129", name: "염화 금(III)", target: "w174129", formula: "AuCl3", reward: "Hg" },
  { id: "q-w174727", name: "산화 수은(II)", target: "w174727", formula: "HgO", reward: "Tl" },
  { id: "q-w425234", name: "염화 탈륨(I)", target: "w425234", formula: "TlCl", reward: "Pb" },
  { id: "q-w411436", name: "황화 납(II)", target: "w411436", formula: "PbS", reward: "Bi" },
  { id: "q-w252536", name: "산화 비스무트(III)", target: "w252536", formula: "Bi2O3", reward: "Po" },
  { id: "q-w2377223", name: "염화 폴로늄(II)", target: "w2377223", formula: "PoCl2", reward: "At" },
  { id: "q-w2188828", name: "아스타틴화 수소", target: "w2188828", formula: "HAt", reward: "Th" },
  { id: "q-w420634", name: "이산화 토륨", target: "w420634", formula: "ThO2", reward: "Pa" },
  { id: "q-w3498021", name: "산화 프로트악티늄(IV)", target: "w3498021", formula: "PaO2", reward: "U" },
  { id: "q-w378379", name: "이산화 우라늄", target: "w378379", formula: "UO2", reward: "Np" },
  { id: "q-w1977871", name: "염화 넵투늄(III)", target: "w1977871", formula: "NpCl3", reward: "Pu" },
  { id: "q-w408403", name: "플루오린화 플루토늄(III)", target: "w408403", formula: "PuF3", reward: "Am" },
  { id: "q-w413733", name: "염화 아메리슘(III)", target: "w413733", formula: "AmCl3", reward: "Cm" },
  { id: "q-w1144604", name: "플루오린화 퀴륨(III)", target: "w1144604", formula: "CmF3", reward: "He" },
  { id: "q-methane", name: "메테인", target: "methane", formula: "CH4", reward: "Ne" },
  { id: "q-ethanol", name: "에탄올", target: "ethanol", formula: "C2H6O", reward: "Ar" },
  { id: "q-acetic_acid", name: "아세트산", target: "acetic_acid", formula: "C2H4O2", reward: "Rn" },
  { id: "q-acetone", name: "아세톤", target: "acetone", formula: "C3H6O", reward: "Fr" },
  { id: "q-benzene", name: "벤젠", target: "benzene", formula: "C6H6", reward: "Ra" },
  { id: "q-urea", name: "요소", target: "urea", formula: "CH4N2O", reward: "Ac" },
  { id: "q-glycine", name: "글라이신", target: "glycine", formula: "C2H5NO2", reward: "Bk" },
  { id: "q-phenol", name: "페놀", target: "phenol", formula: "C6H6O", reward: "Cf" },
  { id: "q-toluene", name: "톨루엔", target: "toluene", formula: "C7H8", reward: "Es" },
  { id: "q-naphthalene", name: "나프탈렌", target: "naphthalene", formula: "C10H8", reward: "Fm" },
  { id: "q-acetaminophen", name: "아세트아미노펜", target: "acetaminophen", formula: "C8H9NO2", reward: "Md" },
  { id: "q-ascorbic_acid", name: "비타민 C", target: "ascorbic_acid", formula: "C6H8O6", reward: "No" },
  { id: "q-aspirin", name: "아스피린", target: "aspirin", formula: "C9H8O4", reward: "Lr" },
  { id: "q-glucose", name: "포도당", target: "glucose", formula: "C6H12O6", reward: "Rf" },
  { id: "q-caffeine", name: "카페인", target: "caffeine", formula: "C8H10N4O2", reward: "Db" },
  { id: "q-dopamine", name: "도파민", target: "dopamine", formula: "C8H11NO2", reward: "Sg" },
  { id: "q-nicotine", name: "니코틴", target: "nicotine", formula: "C10H14N2", reward: "Bh" },
  { id: "q-vanillin", name: "바닐린", target: "vanillin", formula: "C8H8O3", reward: "Hs" },
  { id: "q-citric_acid", name: "시트르산", target: "citric_acid", formula: "C6H8O7", reward: "Mt" },
  { id: "q-serotonin", name: "세로토닌", target: "serotonin", formula: "C10H12N2O", reward: "Ds" },
  { id: "q-menthol", name: "멘톨", target: "menthol", formula: "C10H20O", reward: "Rg" },
  { id: "q-epinephrine", name: "아드레날린", target: "epinephrine", formula: "C9H13NO3", reward: "Cn" },
  { id: "q-ibuprofen", name: "이부프로펜", target: "ibuprofen", formula: "C13H18O2", reward: "Nh" },
  { id: "q-melatonin", name: "멜라토닌", target: "melatonin", formula: "C13H16N2O2", reward: "Fl" },
  { id: "q-aspartame", name: "아스파탐", target: "aspartame", formula: "C14H18N2O5", reward: "Mc" },
  { id: "q-morphine", name: "모르핀", target: "morphine", formula: "C17H19NO3", reward: "Lv" },
  { id: "q-folic_acid", name: "엽산", target: "folic_acid", formula: "C19H19N7O6", reward: "Ts" },
  { id: "q-cholesterol", name: "콜레스테롤", target: "cholesterol", formula: "C27H46O", reward: "Og" },
];
const symbolsOf = (f: string) => [...f.matchAll(/[A-Z][a-z]?/g)].map((m) => m[0]);
/** 목표 물질의 원소. */
export const targetElements = (q: Quest) => symbolsOf(q.formula);
const NEEDS = new Map(QUESTS.map((q, i) => [q.id, [...new Set([...symbolsOf(q.formula), ...(i >= 8 ? [QUESTS[i - 1].reward] : [])])]]));
/** 과제가 열리려면 필요한 원소: 목표 물질의 원소와, 바로 앞 과제의 보상 원소(앞 과제를 마쳐야 다음 과제가 열려요). */
export const questNeeds = (q: Quest) => NEEDS.get(q.id) ?? targetElements(q);

export const REAL_BY_COMP = new Map(Object.values(SUBSTANCES).map((s) => [compKey(composition(s.model)), s]));
