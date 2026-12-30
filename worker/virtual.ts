// 서버에 등록된 '가상 물질'. 로그인한 사람이 처음 만든 구성에 이름과 만든 사람을 정해 올리고, 모두가 같은 목록을 본다.
// 로그인은 Supabase 가 맡는다: 화면이 보낸 로그인 토큰을 Supabase 에 물어 계정 번호를 확인한다(비밀번호는 이 서버에 오지 않는다).
import type { Context, Hono } from "hono";
import { checkText } from "../src/game/moderation";
import { whoami } from "./auth";
import { type Bindings, bad, rateLimited } from "./lib";
import { isRealKey, reconcile } from "./real";

type Ctx = Context<{ Bindings: Bindings }>;

const SYMS = new Set(
  "H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og".split(" "),
);
const MAX_ATOMS = Infinity;
const MAX_PER_USER = 200;
const COLS = "v.key, v.name, v.creator, v.formula, v.created_at AS at, COALESCE(d.description, '') AS description";
const FROM = "virtual_substance v LEFT JOIN virtual_desc d ON d.key = v.key";

/** 화면이 보내는 원자 구성 키(원소 기호 순서, 개수는 항상 붙음: C1H4)를 검사하고 화학식(힐 표기)을 만든다. */
function parseKey(key: string): string | null {
  if (!/^(?:[A-Z][a-z]?[1-9]\d{0,2})+$/.test(key)) return null;
  const c: Record<string, number> = {};
  let prev = "";
  let total = 0;
  for (const m of key.matchAll(/([A-Z][a-z]?)(\d+)/g)) {
    if (!SYMS.has(m[1]) || m[1] <= prev) return null;
    prev = m[1];
    c[m[1]] = +m[2];
    total += +m[2];
  }
  if (total < 2 || total > MAX_ATOMS) return null;
  const keys = Object.keys(c);
  const order = keys.includes("C") ? ["C", "H", ...keys.filter((k) => k !== "C" && k !== "H").sort()] : keys.sort();
  return order.filter((k) => c[k]).map((k) => k + (c[k] > 1 ? c[k] : "")).join("");
}

export { whoami } from "./auth";

const needLogin = (c: Ctx) => c.json({ error: "로그인이 필요해요. 다시 로그인해 주세요." }, 401);
const nameTaken = (c: Ctx) => c.json({ error: "이미 같은 이름의 가상 물질이 있어요. 다른 이름을 써 주세요.", code: "name" }, 409);

const SEEN_KEY = /^(?:[A-Z][a-z]?[1-9]\d{0,3})+$/;

export function mountVirtual(app: Hono<{ Bindings: Bindings }>) {
  // 플레이어 브라우저가 도감에 가진 가상 물질 구성을 알려 온다(운영 화면의 '미등록 가상 물질' 목록용). 로그인 없이, 구성 키만 받는다.
  app.post("/virtual/seen", async (c) => {
    if (await rateLimited(c, "vseen", 60, 3600)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
    const b = (await c.req.json().catch(() => ({}))) as { keys?: unknown };
    if (!Array.isArray(b.keys)) return bad(c, "형식이 맞지 않아요", 400);
    const keys = [...new Set(b.keys.filter((k): k is string => typeof k === "string" && k.length <= 120 && SEEN_KEY.test(k)))].slice(0, 100);
    if (!keys.length) return c.json({ ok: true, n: 0 });
    await c.env.DB.batch(keys.map((k) => c.env.DB.prepare("INSERT INTO virtual_seen (key) VALUES (?) ON CONFLICT(key) DO UPDATE SET n = n + 1, last_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')").bind(k)));
    return c.json({ ok: true, n: keys.length });
  });

  app.get("/virtual", async (c) => {
    await reconcile(c.env.DB);
    const { results } = await c.env.DB.prepare(`SELECT ${COLS} FROM ${FROM} WHERE v.key NOT IN (SELECT key FROM virtual_hidden) ORDER BY v.created_at DESC, v.rowid DESC LIMIT 5000`).all();
    return c.json({ rows: results });
  });

  app.get("/virtual/mine", async (c) => {
    if (await rateLimited(c, "vmine", 120, 3600)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
    const u = await whoami(c);
    if (!u) return needLogin(c);
    const { results } = await c.env.DB.prepare("SELECT v.key, (h.key IS NOT NULL) AS hidden FROM virtual_substance v LEFT JOIN virtual_hidden h ON h.key = v.key WHERE v.user_id = ?").bind(u.id).all<{ key: string; hidden: number }>();
    return c.json({ keys: results.map((r) => r.key), hidden: results.filter((r) => r.hidden).map((r) => r.key) });
  });

  app.get("/notice", async (c) => {
    if (await rateLimited(c, "vnote", 240, 3600)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
    const u = await whoami(c);
    if (!u) return needLogin(c);
    await reconcile(c.env.DB);
    const { results } = await c.env.DB.prepare("SELECT id, key, name, creator, formula, created_at AS at FROM virtual_notice WHERE user_id = ? ORDER BY id DESC LIMIT 100").bind(u.id).all();
    return c.json({ notes: results });
  });

  app.post("/notice/read", async (c) => {
    if (await rateLimited(c, "vnote", 240, 3600)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
    const u = await whoami(c);
    if (!u) return needLogin(c);
    const b = (await c.req.json().catch(() => ({}))) as { ids?: unknown };
    const ids = (Array.isArray(b.ids) ? b.ids : []).filter((n): n is number => Number.isInteger(n)).slice(0, 100);
    if (ids.length) await c.env.DB.prepare(`DELETE FROM virtual_notice WHERE user_id = ? AND id IN (${ids.map(() => "?").join(",")})`).bind(u.id, ...ids).run();
    return c.json({ ok: true });
  });

  app.post("/virtual", async (c) => {
    if (await rateLimited(c, "vreg", 30, 3600)) return bad(c, "잠시 뒤 다시 등록해 주세요", 429);
    const u = await whoami(c);
    if (!u) return needLogin(c);
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const key = typeof b.key === "string" ? b.key : "";
    const formula = parseKey(key);
    if (!formula) return bad(c, "등록할 수 없는 원자 구성이에요");
    const nv = checkText("substance", b.name);
    if (!nv.ok) return c.json({ error: `가상 물질 이름: ${nv.message}`, code: nv.code === "format" ? "format" : "text" }, 400);
    const cv = checkText("creator", b.creator);
    if (!cv.ok) return c.json({ error: `만든 사람 이름: ${cv.message}`, code: cv.code === "format" ? "format" : "text" }, 400);
    const dv = checkText("description", b.description ?? "");
    if (!dv.ok) return c.json({ error: `설명: ${dv.message}`, code: dv.code === "format" ? "format" : "text" }, 400);
    const name = nv.text, creator = cv.text, description = dv.text;
    const db = c.env.DB;
    if (await isRealKey(db, key)) return c.json({ error: "이미 실제 물질로 알려진 원자 구성이라 가상 물질로 등록할 수 없어요.", code: "real" }, 409);
    const own = await db.prepare("SELECT COUNT(*) AS n FROM virtual_substance WHERE user_id = ?").bind(u.id).first<{ n: number }>();
    if ((own?.n ?? 0) >= MAX_PER_USER) return bad(c, `한 사람이 등록할 수 있는 가상 물질은 ${MAX_PER_USER}개까지예요`);
    const hit = await db.prepare(`SELECT ${COLS} FROM ${FROM} WHERE v.key = ? OR v.name = ? COLLATE NOCASE`).bind(key, name).all<{ key: string }>();
    const before = hit.results.find((r) => r.key === key);
    if (before) return c.json({ error: "다른 사람이 먼저 등록했어요.", code: "key", row: before }, 409);
    if (hit.results.length) return nameTaken(c);
    try {
      await db.prepare("INSERT INTO virtual_substance (key, name, creator, user_id, formula) VALUES (?, ?, ?, ?, ?)").bind(key, name, creator, u.id, formula).run();
      if (description) await db.prepare("INSERT OR REPLACE INTO virtual_desc (key, description) VALUES (?, ?)").bind(key, description).run();
    } catch (e) {
      console.error("[virtual] insert", String(e));
      return c.json({ error: "방금 다른 사람이 먼저 등록했어요. 목록을 다시 불러와 주세요.", code: "key" }, 409);
    }
    const row = await db.prepare(`SELECT ${COLS} FROM ${FROM} WHERE v.key = ?`).bind(key).first();
    return c.json({ row }, 201);
  });

  app.patch("/virtual/:key", async (c) => {
    if (await rateLimited(c, "vedit", 60, 3600)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
    const u = await whoami(c);
    if (!u) return needLogin(c);
    const key = c.req.param("key");
    const db = c.env.DB;
    const row = await db.prepare("SELECT user_id, name, creator FROM virtual_substance WHERE key = ?").bind(key).first<{ user_id: string; name: string; creator: string }>();
    if (!row) return bad(c, "등록된 가상 물질이 아니에요", 404);
    if (row.user_id !== u.id) return bad(c, "내가 등록한 가상 물질만 고칠 수 있어요", 403);
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    let name = row.name, creator = row.creator;
    if (b.name !== undefined) {
      const nv = checkText("substance", b.name);
      if (!nv.ok) return c.json({ error: `가상 물질 이름: ${nv.message}`, code: nv.code === "format" ? "format" : "text" }, 400);
      name = nv.text;
    }
    if (b.creator !== undefined) {
      const cv = checkText("creator", b.creator);
      if (!cv.ok) return c.json({ error: `만든 사람 이름: ${cv.message}`, code: cv.code === "format" ? "format" : "text" }, 400);
      creator = cv.text;
    }
    let description: string | undefined;
    if (b.description !== undefined) {
      const dv = checkText("description", b.description);
      if (!dv.ok) return c.json({ error: `설명: ${dv.message}`, code: dv.code === "format" ? "format" : "text" }, 400);
      description = dv.text;
    }
    const dup = await db.prepare("SELECT key FROM virtual_substance WHERE name = ? COLLATE NOCASE AND key != ?").bind(name, key).first();
    if (dup) return nameTaken(c);
    try {
      await db.prepare("UPDATE virtual_substance SET name = ?, creator = ? WHERE key = ?").bind(name, creator, key).run();
      if (description !== undefined) {
        if (description) await db.prepare("INSERT OR REPLACE INTO virtual_desc (key, description) VALUES (?, ?)").bind(key, description).run();
        else await db.prepare("DELETE FROM virtual_desc WHERE key = ?").bind(key).run();
      }
    } catch (e) {
      console.error("[virtual] update", String(e));
      return nameTaken(c);
    }
    return c.json({ row: await db.prepare(`SELECT ${COLS} FROM ${FROM} WHERE v.key = ?`).bind(key).first() });
  });

  app.delete("/virtual/:key", async (c) => {
    if (await rateLimited(c, "vedit", 60, 3600)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
    const u = await whoami(c);
    if (!u) return needLogin(c);
    const key = c.req.param("key");
    const row = await c.env.DB.prepare("SELECT user_id FROM virtual_substance WHERE key = ?").bind(key).first<{ user_id: string }>();
    if (!row) return bad(c, "등록된 가상 물질이 아니에요", 404);
    if (row.user_id !== u.id) return bad(c, "내가 등록한 가상 물질만 지울 수 있어요", 403);
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM virtual_substance WHERE key = ?").bind(key),
      c.env.DB.prepare("DELETE FROM virtual_desc WHERE key = ?").bind(key),
      c.env.DB.prepare("DELETE FROM virtual_hidden WHERE key = ?").bind(key),
    ]);
    return c.json({ ok: true });
  });
}
