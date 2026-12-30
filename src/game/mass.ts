/** 원소별 표준 원자량(IUPAC 약식값). 안정한 동위원소가 없는 원소는 가장 오래 사는 동위원소의 질량수. */
const RAW =
  "H 1.008,He 4.0026,Li 6.94,Be 9.0122,B 10.81,C 12.011,N 14.007,O 15.999,F 18.998,Ne 20.180,Na 22.990,Mg 24.305,Al 26.982,Si 28.085,P 30.974,S 32.06,Cl 35.45,Ar 39.948," +
  "K 39.098,Ca 40.078,Sc 44.956,Ti 47.867,V 50.942,Cr 51.996,Mn 54.938,Fe 55.845,Co 58.933,Ni 58.693,Cu 63.546,Zn 65.38,Ga 69.723,Ge 72.630,As 74.922,Se 78.971,Br 79.904,Kr 83.798," +
  "Rb 85.468,Sr 87.62,Y 88.906,Zr 91.224,Nb 92.906,Mo 95.95,Tc 98,Ru 101.07,Rh 102.91,Pd 106.42,Ag 107.87,Cd 112.41,In 114.82,Sn 118.71,Sb 121.76,Te 127.60,I 126.90,Xe 131.29," +
  "Cs 132.91,Ba 137.33,La 138.91,Ce 140.12,Pr 140.91,Nd 144.24,Pm 145,Sm 150.36,Eu 151.96,Gd 157.25,Tb 158.93,Dy 162.50,Ho 164.93,Er 167.26,Tm 168.93,Yb 173.05,Lu 174.97," +
  "Hf 178.49,Ta 180.95,W 183.84,Re 186.21,Os 190.23,Ir 192.22,Pt 195.08,Au 196.97,Hg 200.59,Tl 204.38,Pb 207.2,Bi 208.98,Po 209,At 210,Rn 222," +
  "Fr 223,Ra 226,Ac 227,Th 232.04,Pa 231.04,U 238.03,Np 237,Pu 244,Am 243,Cm 247,Bk 247,Cf 251,Es 252,Fm 257,Md 258,No 259,Lr 266," +
  "Rf 267,Db 268,Sg 269,Bh 270,Hs 277,Mt 278,Ds 281,Rg 282,Cn 285,Nh 286,Fl 289,Mc 290,Lv 293,Ts 294,Og 294";

export const ATOMIC_MASS: Record<string, number> = Object.fromEntries(RAW.split(",").map((s) => { const [e, m] = s.split(" "); return [e, +m]; }));

/** 원자 구성으로 계산한 몰 질량(g/mol). 모르는 원소 기호가 있으면 null. */
export function molarMass(comp: Record<string, number>): number | null {
  let t = 0;
  for (const [e, n] of Object.entries(comp)) {
    const m = ATOMIC_MASS[e];
    if (m === undefined) return null;
    t += m * n;
  }
  return t;
}

/** 몰 질량을 읽기 쉬운 단위로(작으면 g/mol, 크면 kDa·MDa·GDa). */
export function fmtMass(m: number): string {
  if (m < 1e4) return `${m.toLocaleString("ko-KR", { maximumFractionDigits: m < 100 ? 2 : 1 })} g/mol`;
  if (m < 1e7) return `${(m / 1e3).toLocaleString("ko-KR", { maximumFractionDigits: 1 })} kDa`;
  if (m < 1e10) return `${(m / 1e6).toLocaleString("ko-KR", { maximumFractionDigits: 1 })} MDa`;
  return `${(m / 1e9).toLocaleString("ko-KR", { maximumFractionDigits: 1 })} GDa`;
}
