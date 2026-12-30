// 앱에 들어 있는 실제 물질의 원자 구성 키 목록을 worker/real-keys.gen.ts 로 만든다.
// 화면이 쓰는 자료 합치기 코드(src/game/extra.ts)를 그대로 불러와 돌리므로 화면과 같은 판단이 나온다.
// 서버는 이 목록으로 '등록된 가상 물질이 실제 물질과 같아졌는지'를 스스로 확인한다(화면이 보내는 말을 믿지 않는다).
// 자료 파일(src/game/*.tsv, known.json, data.ts)을 바꾸면 다시 돌린다. npm run build 가 먼저 돌려 준다.
import { writeFileSync, readFileSync } from "node:fs";
import { createServer } from "vite";

const MAX_ATOMS = 60;
const OUT = "worker/real-keys.gen.ts";

const server = await createServer({
  configFile: false,
  plugins: [{
    name: "raw-tsv",
    enforce: "pre",
    load(id) {
      const m = /^(.+\.tsv)\?(?:.*&)?raw(?:&.*)?$/.exec(id);
      if (!m) return null;
      return { code: `export default ${JSON.stringify(readFileSync(m[1], "utf8"))}`, map: { mappings: "" } };
    },
  }],
  root: process.cwd(),
  logLevel: "error",
  appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
  optimizeDeps: { noDiscovery: true },
});
try {
  const extra = await server.ssrLoadModule("/src/game/extra.ts");
  const data = await server.ssrLoadModule("/src/game/data.ts");
  if (!(await extra.ensureExtra())) throw new Error("물질 자료를 다 불러오지 못했어요");
  const keys = [...data.REAL_BY_COMP.keys()].filter((k) => {
    let n = 0;
    for (const m of k.matchAll(/\d+/g)) n += +m[0];
    return n >= 2 && n <= MAX_ATOMS;
  });
  keys.sort();
  if (keys.length < 1000) throw new Error(`실제 물질 키가 ${keys.length}개뿐이에요. 자료 불러오기를 확인해 주세요`);
  const body = [
    "// 자동으로 만든 파일입니다(scripts/real-keys.mjs). 앱에 들어 있는 실제 물질의 원자 구성 키(원소 기호 순서, 개수 포함)이고 직접 고치지 않습니다.",
    `export const REAL_KEYS = ${JSON.stringify(keys.join(" "))};`,
    "",
  ].join("\n");
  writeFileSync(OUT, body);
  console.log(`real-keys: ${keys.length}개 → ${OUT} (${(body.length / 1024).toFixed(0)}KB)`);
} finally {
  await server.close();
}
