import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// 테스트 서버(미리보기)에서만: 아직 본서버에 올리지 않은 변경 목록을 파일에서 바로 읽어 준다.
// 화면 코드가 그 파일을 가져오지 않으므로 빌드(본서버) 묶음에는 들어가지 않는다.
const testUpdates = (): Plugin => ({
  name: "test-updates",
  configureServer(server) {
    const file = join(server.config.root, "src/game/updates-pending.json");
    server.middlewares.use("/__test/updates", (_req, res) => {
      readFile(file, "utf8")
        .catch(() => "[]")
        .then((body) => {
          res.setHeader("content-type", "application/json; charset=utf-8");
          res.setHeader("cache-control", "no-store");
          res.end(body);
        });
    });
  },
});

// 미리보기에서만: 큰 자료 파일(.tsv)을 글자 그대로 불러올 때 Vite 가 요청마다 글자 하나하나에 대응하는 매핑을
// 새로 만들어 붙인다(약 11MB → 86MB, 그동안 서버가 3초씩 멈춰 새로고침이 겹치면 화면이 5초 넘게 비었다).
// 매핑이 없다고 알려 주면 그 일을 건너뛴다. 빌드(본서버 묶음)는 그대로다.
const rawDataFiles = (): Plugin => ({
  name: "raw-data-files",
  apply: "serve",
  enforce: "pre",
  async load(id) {
    const m = /^(.+\.tsv)\?(?:.*&)?raw(?:&.*)?$/.exec(id);
    if (!m) return null;
    this.addWatchFile(m[1]);
    return { code: `export default ${JSON.stringify(await readFile(m[1], "utf8"))}`, map: { mappings: "" } };
  },
});

// 미리보기는 샌드박스 밖에서 열린다: 0.0.0.0 에 붙고 모든 호스트를 받는다.
// /api 는 같은 샌드박스의 wrangler dev(8787)로 넘긴다. 배포 뒤에는 같은 Worker 가 받는다.
export default defineConfig({
  plugins: [react(), tailwindcss(), testUpdates(), rawDataFiles()],
  server: { host: "0.0.0.0", port: 5173, allowedHosts: true, proxy: { "/api": "http://127.0.0.1:8787" } },
});
