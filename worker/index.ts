// /api 는 여기서, 나머지 화면은 정적 파일(ASSETS)이 처리한다.
import { Hono } from "hono";
import { settings } from "../src/content";
import { mountDev } from "./dev";
import { mountBug } from "./bug";
import { type Bindings, describeError, ownerOnly } from "./lib";
import { mountLookup } from "./lookup";
import { mountMe } from "./me";
import { mountRank } from "./rank";
import { mountOps } from "./ops";
import { mountProgress } from "./progress";
import { mountSettings } from "./settings";
import { mountSanction } from "./sanction";
import { mountSite } from "./site";
import { mountStaff } from "./staff";
import { mountVirtual } from "./virtual";

const app = new Hono<{ Bindings: Bindings }>().basePath("/api");

app.use("*", async (c, next) => {
  await next();
  c.header("cache-control", "no-store");
  c.header("x-robots-tag", "noindex");
});

app.get("/health", c => c.json({ ok: true }));

app.get("/admin/summary", ownerOnly, c => c.json({ ok: true }));

mountSanction(app);
mountSettings(app, settings);
mountDev(app);
mountLookup(app);
mountVirtual(app);
mountProgress(app);
mountBug(app);
mountMe(app);
mountRank(app);
mountStaff(app);
mountOps(app);
mountSite(app);

app.notFound(c => c.json({ error: "not found" }, 404));
app.onError((err, c) => {
  console.error(`[api] ${c.req.method} ${c.req.path} 500\n${describeError(err)}`);
  return c.json({ error: "잠시 뒤 다시 시도해 주세요" }, 500);
});

export default app;
