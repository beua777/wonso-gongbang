// 가상 물질 등록이 실제 물질과 같아졌는지 서버가 스스로 확인하고 정리한다.
// '실제 물질'의 기준은 화면과 같다: 앱에 들어 있는 물질(real-keys.gen.ts) + 외부 자료에서 찾아 저장한 물질(found_substance),
// 같은 원자 구성이거나 그 정수배(12배까지). 화면이 보내는 말은 믿지 않고 이 목록만 본다.
import { REAL_KEYS } from "./real-keys.gen";

const EVERY = 5 * 60_000;
const KEEP_DAYS = 365;

let known: Set<string> | null = null;
const builtIn = () => (known ??= new Set(REAL_KEYS.split(" ")));

const compKey = (c: Record<string, number>) => Object.keys(c).sort().map((k) => `${k}${c[k]}`).join("");

function readCounts(text: string, explicit: boolean): Record<string, number> | null {
  if (!(explicit ? /^(?:[A-Z][a-z]?\d+)+$/ : /^(?:[A-Z][a-z]?\d*)+$/).test(text)) return null;
  const c: Record<string, number> = {};
  for (const m of text.matchAll(/([A-Z][a-z]?)(\d*)/g)) c[m[1]] = (c[m[1]] ?? 0) + (m[2] ? +m[2] : 1);
  return c;
}

/** 외부 자료에서 찾아 저장한 물질의 구성 키들(저장된 키는 힐 표기 화학식이다). */
async function foundKeys(db: D1Database): Promise<Set<string>> {
  const out = new Set<string>();
  const { results } = await db.prepare("SELECT key FROM found_substance WHERE found = 1").all<{ key: string }>();
  for (const r of results) {
    const c = readCounts(r.key, false);
    if (c) out.add(compKey(c));
  }
  return out;
}

function isReal(key: string, found: Set<string>): boolean {
  const c = readCounts(key, true);
  if (!c) return false;
  const built = builtIn();
  for (let k = 1; k <= 12; k++) {
    if (Object.values(c).some((n) => n % k)) continue;
    const part = k === 1 ? key : compKey(Object.fromEntries(Object.entries(c).map(([e, n]) => [e, n / k])));
    if (built.has(part) || found.has(part)) return true;
  }
  return false;
}

/** 이 구성(C1H4 꼴)이 이미 실제 물질로 알려져 있는지. */
export async function isRealKey(db: D1Database, key: string): Promise<boolean> {
  return isReal(key, await foundKeys(db));
}

async function run(db: D1Database) {
  const { results: rows } = await db.prepare("SELECT key FROM virtual_substance").all<{ key: string }>();
  if (rows.length) {
    const found = await foundKeys(db);
    const gone = rows.filter((r) => isReal(r.key, found)).map((r) => r.key);
    // 묶음마다 알림을 먼저 남기고 지운다(한 묶음으로 처리해서 알림 없이 지워지는 일이 없다).
    // 한 번에 보내는 값은 100개까지라 90개씩 끊고, 요청 하나가 쓰는 질의 수를 줄이려고 건건이 하지 않고 묶어서 보낸다.
    for (let i = 0; i < gone.length; i += 90) {
      const part = gone.slice(i, i + 90);
      const marks = part.map(() => "?").join(",");
      await db.batch([
        db.prepare(`INSERT OR IGNORE INTO virtual_notice (user_id, key, name, creator, formula) SELECT user_id, key, name, creator, formula FROM virtual_substance WHERE key IN (${marks})`).bind(...part),
        db.prepare(`DELETE FROM virtual_substance WHERE key IN (${marks})`).bind(...part),
        db.prepare(`DELETE FROM virtual_desc WHERE key IN (${marks})`).bind(...part),
        db.prepare(`DELETE FROM virtual_hidden WHERE key IN (${marks})`).bind(...part),
      ]);
    }
    if (gone.length) console.log(`[real] 실제 물질과 같아진 가상 물질 ${gone.length}건의 등록을 해제했어요`);
  }
  await db.prepare("DELETE FROM virtual_notice WHERE created_at < ?").bind(new Date(Date.now() - KEEP_DAYS * 864e5).toISOString()).run();
}

let last = 0;
let inflight: Promise<void> | null = null;

/** 외부 자료에서 새 물질을 찾았을 때: 다음 요청에서 바로 다시 확인하게 한다. */
export const dirty = () => { last = 0; };

/** 실제 물질과 같아진 등록을 정리한다(요청이 올 때마다 부르되 5분에 한 번만 일하고, 동시에 온 요청은 같은 일을 기다린다). */
export function reconcile(db: D1Database): Promise<void> {
  if (inflight) return inflight;
  if (Date.now() - last < EVERY) return Promise.resolve();
  last = Date.now();
  inflight = run(db)
    .catch((e) => {
      last = Date.now() - EVERY + 30_000; // 실패하면 30초 뒤 다시
      console.error("[real]", String(e));
    })
    .finally(() => { inflight = null; });
  return inflight;
}
