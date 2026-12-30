import { ELEMENTS } from "./chem";

export type Category = "알칼리 금속" | "알칼리 토금속" | "전이 금속" | "전이후 금속" | "준금속" | "비금속" | "할로젠" | "비활성 기체" | "란타넘족" | "악티늄족";
export type State = "기체" | "액체" | "고체" | "알 수 없음";

const set = (s: string) => new Set(s.split(",").map(Number));
const ALKALI = set("3,11,19,37,55,87"), EARTH = set("4,12,20,38,56,88"), NOBLE = set("2,10,18,36,54,86,118"), HAL = set("9,17,35,53,85,117");
const METALLOID = set("5,14,32,33,51,52"), NONMETAL = set("1,6,7,8,15,16,34"), POST = set("13,31,49,50,81,82,83,84,113,114,115,116");

export function categoryOf(n: number): Category {
  if (ALKALI.has(n)) return "알칼리 금속";
  if (EARTH.has(n)) return "알칼리 토금속";
  if (NOBLE.has(n)) return "비활성 기체";
  if (HAL.has(n)) return "할로젠";
  if (METALLOID.has(n)) return "준금속";
  if (NONMETAL.has(n)) return "비금속";
  if (POST.has(n)) return "전이후 금속";
  if (n >= 57 && n <= 71) return "란타넘족";
  if (n >= 89 && n <= 103) return "악티늄족";
  return "전이 금속";
}

const GAS = set("1,2,7,8,9,10,17,18,36,54,86"), LIQ = set("35,80");
export function stateOf(n: number): State {
  if (GAS.has(n)) return "기체";
  if (LIQ.has(n)) return "액체";
  if (n === 85 || n === 87 || n >= 104) return "알 수 없음";
  return "고체";
}

const EN: Record<number, number> = {
  1: 2.2, 3: 0.98, 4: 1.57, 5: 2.04, 6: 2.55, 7: 3.04, 8: 3.44, 9: 3.98, 11: 0.93, 12: 1.31, 13: 1.61, 14: 1.9, 15: 2.19, 16: 2.58, 17: 3.16,
  19: 0.82, 20: 1.0, 21: 1.36, 22: 1.54, 23: 1.63, 24: 1.66, 25: 1.55, 26: 1.83, 27: 1.88, 28: 1.91, 29: 1.9, 30: 1.65, 31: 1.81, 32: 2.01, 33: 2.18, 34: 2.55, 35: 2.96, 36: 3.0,
  37: 0.82, 38: 0.95, 39: 1.22, 40: 1.33, 41: 1.6, 42: 2.16, 43: 1.9, 44: 2.2, 45: 2.28, 46: 2.2, 47: 1.93, 48: 1.69, 49: 1.78, 50: 1.96, 51: 2.05, 52: 2.1, 53: 2.66, 54: 2.6,
  55: 0.79, 56: 0.89, 57: 1.1, 58: 1.12, 59: 1.13, 60: 1.14, 62: 1.17, 64: 1.2, 66: 1.22, 67: 1.23, 68: 1.24, 69: 1.25, 71: 1.27, 72: 1.3, 73: 1.5, 74: 2.36, 75: 1.9, 76: 2.2, 77: 2.2, 78: 2.28, 79: 2.54, 80: 2.0,
  81: 1.62, 82: 2.33, 83: 2.02, 84: 2.0, 85: 2.2, 86: 2.2, 88: 0.9, 89: 1.1, 90: 1.3, 91: 1.5, 92: 1.38, 93: 1.36, 94: 1.28,
};
export const electronegativity = (n: number): number | null => EN[n] ?? null;

type Facts = { about: string; uses: string };
const F: Record<string, Facts> = {
  H: { about: "우주에서 가장 가볍고 가장 많은 원소예요. 원자 하나에 양성자 하나, 전자 하나가 있어요.", uses: "물, 암모니아, 유기 화합물의 재료예요. 연료 전지의 연료로도 연구돼요." },
  He: { about: "다른 원소와 거의 결합하지 않는 가벼운 비활성 기체예요.", uses: "풍선, 극저온 냉각, 의료용 MRI 장비 냉각에 써요." },
  Li: { about: "금속 중 가장 가벼운 알칼리 금속이에요. 물과 반응하는 무른 은백색 금속이에요.", uses: "충전식 배터리(리튬 이온 전지)의 핵심 재료예요." },
  B: { about: "금속과 비금속의 성질을 함께 가진 준금속이에요. 결합 자리가 3개예요.", uses: "내열 유리(붕규산 유리), 세제, 식물 영양에 써요." },
  C: { about: "결합 자리가 4개라 사슬·고리·겹결합을 자유롭게 만들어요. 생명체 분자의 뼈대예요.", uses: "연료, 플라스틱, 약, 다이아몬드와 흑연의 재료예요." },
  N: { about: "공기의 약 78%를 차지해요. 질소 분자(N2)는 삼중 결합이라 매우 안정해요.", uses: "비료(암모니아), 단백질과 DNA의 구성 원소, 식품 포장 충전 기체예요." },
  O: { about: "전기 음성도가 매우 커서 많은 원소와 결합해요. 호흡과 연소에 필요해요.", uses: "호흡, 물, 산화물, 제철과 의료용 산소에 써요." },
  F: { about: "전기 음성도가 가장 큰 원소예요. 반응성이 매우 커서 독성이 있는 기체예요.", uses: "치약의 플루오린화물, 테플론 같은 플루오린 수지에 써요." },
  Ne: { about: "다른 원소와 거의 결합하지 않는 비활성 기체예요.", uses: "네온사인의 붉은 빛에 써요." },
  Na: { about: "물과 격렬하게 반응하는 알칼리 금속이에요. 염화 이온과 쉽게 이온 결합해요.", uses: "소금(NaCl), 비누, 유리의 재료예요." },
  Mg: { about: "가볍고 밝게 타는 알칼리 토금속이에요. 엽록소 한가운데에 있어요.", uses: "가벼운 합금, 불꽃놀이, 영양제에 써요." },
  Al: { about: "가볍고 공기 중에서 얇은 산화막이 생겨 잘 녹슬지 않는 금속이에요.", uses: "캔, 포일, 항공기와 창틀에 써요." },
  Si: { about: "지각에서 산소 다음으로 많은 원소예요. 반도체의 대표 재료예요.", uses: "컴퓨터 칩, 태양전지, 유리와 모래의 성분이에요." },
  P: { about: "결합 자리가 3개 또는 5개예요. DNA와 에너지 분자(ATP)에 들어 있어요.", uses: "비료, 성냥, 인산염 세제에 써요." },
  S: { about: "노란색 고체예요. 결합 자리가 2·4·6개로 달라져 황산 같은 물질을 만들어요.", uses: "황산(가장 많이 만드는 화학 물질 중 하나), 고무 가공, 화약에 써요." },
  Cl: { about: "연노란 녹색의 독성 기체예요. 나트륨과 만나면 소금이 돼요.", uses: "수돗물 소독, 염산, 플라스틱(PVC)에 써요." },
  Ar: { about: "공기의 약 1%를 차지하는 비활성 기체예요.", uses: "용접할 때 산화를 막는 보호 기체로 써요." },
  K: { about: "물과 격렬하게 반응하는 알칼리 금속이에요. 신경과 근육 기능에 필요해요.", uses: "비료, 식물과 사람의 필수 영양소예요." },
  Ca: { about: "뼈와 이, 조개껍데기를 이루는 알칼리 토금속이에요.", uses: "시멘트, 석회, 뼈 건강에 써요." },
  Ti: { about: "강하고 가볍고 부식에 강한 전이 금속이에요.", uses: "인공 관절, 항공기, 흰색 안료(이산화 타이타늄)에 써요." },
  Fe: { about: "지구에서 가장 많이 쓰는 금속이에요. 혈액 속 헤모글로빈의 중심 원소예요.", uses: "철강, 건축, 자동차에 써요." },
  Cu: { about: "붉은색을 띠고 전기를 잘 통하는 전이 금속이에요.", uses: "전선, 배관, 동전, 청동과 황동에 써요." },
  Zn: { about: "철의 부식을 막는 도금에 쓰는 푸르스름한 금속이에요.", uses: "도금, 건전지, 황동, 영양소(아연)에 써요." },
  Br: { about: "상온에서 액체인 몇 안 되는 원소 중 하나로, 붉은 갈색에 독성이 있어요.", uses: "난연제, 의약품 합성에 써요." },
  Ag: { about: "전기와 열을 가장 잘 전달하는 금속이에요.", uses: "장신구, 거울, 전자 부품에 써요." },
  I: { about: "보라색 고체예요. 갑상샘 호르몬을 만드는 데 필요해요.", uses: "소독약(아이오딘 용액), 소금의 영양 강화, 의료 영상에 써요." },
  Au: { about: "잘 녹슬지 않는 노란 금속이에요.", uses: "장신구, 전자 부품, 금융 자산에 써요." },
  Hg: { about: "상온에서 액체인 금속이에요. 독성이 강해서 쓰임이 줄고 있어요.", uses: "예전에는 체온계에 썼고 지금은 일부 조명과 산업에 제한적으로 써요." },
  Pb: { about: "무겁고 무른 금속이에요. 독성이 있어 사용이 제한돼요.", uses: "자동차 배터리, 방사선 차폐에 써요." },
  U: { about: "핵분열을 하는 방사성 원소예요.", uses: "원자력 발전의 연료로 써요." },
};

export type ElementInfo = {
  n: number; sym: string; name: string; category: Category; state: State; group: number | null; period: number;
  en: number | null; about: string; uses: string; detailed: boolean; synthetic: boolean;
};

const periodOf = (n: number) => (n <= 2 ? 1 : n <= 10 ? 2 : n <= 18 ? 3 : n <= 36 ? 4 : n <= 54 ? 5 : n <= 86 ? 6 : 7);
const groupOf = (n: number, cat: Category): number | null => {
  if (cat === "란타넘족" || cat === "악티늄족") return null;
  const e = ELEMENTS[n - 1];
  return e.row >= 9 ? null : e.col;
};

export function elementInfo(sym: string): ElementInfo {
  const e = ELEMENTS.find((x) => x.sym === sym)!;
  const category = categoryOf(e.n);
  const f = F[sym];
  const synthetic = e.n >= 104 || [43, 61, 85, 87].includes(e.n);
  return {
    n: e.n, sym, name: e.name, category, state: stateOf(e.n), group: groupOf(e.n, category), period: periodOf(e.n), en: electronegativity(e.n),
    about: f?.about ?? `${category}에 속하는 ${e.name}이에요.${synthetic ? " 자연에는 거의 없고 실험실에서 만들어 아주 짧게 존재해요." : ""} 자세한 설명은 준비 중이에요.`,
    uses: f?.uses ?? "준비 중이에요.",
    detailed: !!f, synthetic,
  };
}

export const isMetal = (sym: string) => {
  const e = ELEMENTS.find((x) => x.sym === sym);
  if (!e) return false;
  const c = categoryOf(e.n);
  return c !== "비금속" && c !== "할로젠" && c !== "비활성 기체" && c !== "준금속";
};
