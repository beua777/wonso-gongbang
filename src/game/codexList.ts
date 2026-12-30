import { catalog, substanceList } from "./data";
import type { Substance } from "./chem";
import { displayName } from "./engine";
import { pause } from "./extra";

export type Row = { s: Substance; key: string };
export type CodexSort = "recent" | "name" | "formula";

const EN = /영어 이름: ([^.]+)\./;
/** 도감 검색에 쓰는 글자: 이름, 설명에 적힌 영어 이름, 화학식을 이어 소문자로 만든다. */
export const keyOf = (s: Substance) => {
  const en = s.blurb ? EN.exec(s.blurb)?.[1] : "";
  return `${s.name} ${en ?? ""} ${s.formula}`.toLowerCase();
};

/**
 * 전체 도감은 물질이 33만 개라 목록을 만들거나 정렬하는 일을 한 번에 하면 화면이 몇 초 멈춘다.
 * 그래서 10밀리초씩 나눠서 하고(사이사이 눌림·스크롤에 답한다), 만든 목록은 물질이 더해지기 전까지 다시 쓴다.
 * 순서는 한 번에 정렬한 것과 같고, 키가 같은 물질끼리는 자료에 있던 순서를 따른다.
 */
const SLICE_MS = 10;
let until = 0;
const begin = () => { until = performance.now() + SLICE_MS; };
async function tick() {
  if (performance.now() < until) return;
  await pause();
  until = performance.now() + SLICE_MS;
}

async function build(): Promise<Row[]> {
  const all = substanceList();
  const count = all.length;
  const rows: Row[] = [];
  begin();
  for (let i = 0; i < count; i++) {
    const s = all[i];
    if (s.kind !== "element") rows.push({ s, key: keyOf(s) });
    if ((i & 127) === 127) await tick();
  }
  return rows;
}

const RUN = 1024;
/** 키 순서(코드 단위 비교, 같으면 원래 번호 순)로 번호를 정렬한다: 작은 조각을 먼저 정렬하고 두 조각씩 합쳐 나간다. */
export async function orderOf(keys: readonly string[]): Promise<Int32Array> {
  const n = keys.length;
  let from = new Int32Array(n);
  let to = new Int32Array(n);
  for (let i = 0; i < n; i++) from[i] = i;
  const cmp = (x: number, y: number) => {
    const a = keys[x], b = keys[y];
    return a < b ? -1 : a > b ? 1 : x - y;
  };
  begin();
  for (let i = 0; i < n; i += RUN) {
    from.subarray(i, Math.min(n, i + RUN)).sort(cmp);
    await tick();
  }
  for (let w = RUN; w < n; w *= 2) {
    for (let lo = 0; lo < n; lo += 2 * w) {
      const mid = Math.min(lo + w, n);
      const hi = Math.min(lo + 2 * w, n);
      let i = lo, j = mid, k = lo;
      while (i < mid && j < hi) {
        if (cmp(from[i], from[j]) <= 0) to[k++] = from[i++];
        else to[k++] = from[j++];
        if ((k & 1023) === 0) await tick();
      }
      if (i < mid) to.set(from.subarray(i, mid), k);
      else if (j < hi) to.set(from.subarray(j, hi), k);
    }
    [from, to] = [to, from];
  }
  return from;
}

async function sorted(sort: "name" | "formula"): Promise<Row[]> {
  const rows = await rowsFor("recent");
  const keys = sort === "name" ? rows.map((r) => displayName(r.s)) : rows.map((r) => r.s.formula);
  const order = await orderOf(keys);
  const out = new Array<Row>(order.length);
  for (let i = 0; i < out.length; i++) out[i] = rows[order[i]];
  return out;
}

const finished = new Map<string, Row[]>();
const running = new Map<string, Promise<Row[]>>();
const keyFor = (sort: CodexSort) => `${catalog.version}:${sort}`;

/** 이미 만들어 둔 목록(없으면 undefined). 화면을 그리는 도중에 바로 쓸 수 있다. */
export const peekRows = (sort: CodexSort): Row[] | undefined => finished.get(keyFor(sort));

/** 전체 도감 목록. recent는 자료 순서, name은 이름순, formula는 화학식순. 물질이 더해지면 새로 만든다. */
export function rowsFor(sort: CodexSort): Promise<Row[]> {
  const k = keyFor(sort);
  const have = finished.get(k);
  if (have) return Promise.resolve(have);
  let job = running.get(k);
  if (!job) {
    const v = `${catalog.version}:`;
    for (const old of [...finished.keys()]) if (!old.startsWith(v)) finished.delete(old);
    job = (async () => {
      try {
        const rows = await (sort === "recent" ? build() : sorted(sort));
        if (k.startsWith(`${catalog.version}:`)) finished.set(k, rows);
        return rows;
      } finally {
        running.delete(k);
      }
    })();
    running.set(k, job);
  }
  return job;
}
