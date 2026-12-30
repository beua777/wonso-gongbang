// 업데이트 내역 도우미: 테스트 서버(미리보기)에서 바뀐 점을 적어 두고, 사용자가 '업데이트'라고 하면 본서버 기록으로 옮긴다.
//   node scripts/updates.mjs add new|better|fix "한 줄 설명"      아직 본서버에 없는 변경에 한 줄 적기
//   node scripts/updates.mjs release "제목" [버전] [--major]      변경 목록을 본서버 기록으로 옮기기(날짜는 오늘)
//   node scripts/updates.mjs list                                  지금 상태 보기(올리면 나올 번호도 보여 줌)
// 버전은 x.x.x 형식(사용자가 정함): 대형 업데이트 . 사소한 기능·데이터 추가 . 버그 수정.
// 번호를 안 주면 직전 버전에서 계산한다: --major 는 첫째 자리 +1(나머지 0),
// 변경에 new·better 가 있으면 둘째 자리 +1(셋째 0), fix 만 있으면 셋째 자리 +1.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.UPDATES_DIR || "src/game";
const PENDING = join(dir, "updates-pending.json");
const RELEASED = join(dir, "updates.json");
const KINDS = ["new", "better", "fix"];
const SEMVER = /^\d+\.\d+\.\d+$/;

const load = (f) => {
  try {
    const v = JSON.parse(readFileSync(f, "utf8"));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const save = (f, v) => writeFileSync(f, JSON.stringify(v, null, 2) + "\n");
const fail = (m) => { console.error(m); process.exit(1); };
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());

const parseVersion = (v) => {
  const m = String(v ?? "").match(/^(\d+)\.(\d+)(?:\.(\d+))?$/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
};
const nextVersion = (released, pending, major) => {
  const cur = parseVersion(released[0]?.version);
  if (!cur) return { version: "1.0.0", why: "첫 기록" };
  const [a, b, c] = cur;
  if (major) return { version: `${a + 1}.0.0`, why: "대형 업데이트" };
  if (pending.some((n) => n.kind !== "fix")) return { version: `${a}.${b + 1}.0`, why: "기능·데이터 추가" };
  return { version: `${a}.${b}.${c + 1}`, why: "버그 수정" };
};

const argv = process.argv.slice(2);
const major = argv.includes("--major");
const [cmd, ...args] = argv.filter((a) => a !== "--major");

if (cmd === "add") {
  const [kind, text] = args;
  if (!KINDS.includes(kind) || !text?.trim()) fail(`사용법: add ${KINDS.join("|")} "사용자가 읽을 한 줄"`);
  const pending = load(PENDING);
  if (pending.some((n) => n.text === text.trim())) fail("같은 문장이 이미 있어요.");
  pending.push({ kind, text: text.trim() });
  save(PENDING, pending);
  console.log(`테스트 서버에만 있는 변경 ${pending.length}개`);
} else if (cmd === "release") {
  const [title, given] = args;
  if (!title?.trim()) fail('사용법: release "제목" [버전] [--major]');
  if (given && !SEMVER.test(given)) fail(`버전은 1.2.0 처럼 숫자 세 개(대형 업데이트 . 기능·데이터 추가 . 버그 수정)로 적어요: ${given}`);
  const pending = load(PENDING);
  if (!pending.length) fail("올릴 변경이 없어요.");
  const released = load(RELEASED);
  const auto = given ? null : nextVersion(released, pending, major);
  const version = given || auto.version;
  if (released.some((r) => r.version === version)) fail(`v${version} 은 이미 있어요.`);
  released.unshift({ version, date: today(), title: title.trim(), items: pending });
  save(RELEASED, released);
  save(PENDING, []);
  console.log(`v${version} 기록 완료 (${pending.length}개${auto ? `, ${auto.why} 기준으로 번호를 정함` : ""}). 이제 본서버에 올리면 돼요.`);
} else if (cmd === "list") {
  const pending = load(PENDING);
  const released = load(RELEASED);
  console.log(`본서버 최신: ${released[0] ? `v${released[0].version} (${released[0].date})` : "없음"}`);
  console.log(`테스트 서버에만 있는 변경 ${pending.length}개`);
  for (const n of pending) console.log(`- [${n.kind}] ${n.text}`);
  if (pending.length) {
    const n = nextVersion(released, pending, major);
    console.log(`지금 올리면: v${n.version} (${n.why})`);
  }
} else {
  fail("사용법: add | release | list");
}
