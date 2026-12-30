// 랭킹: 레벨, 도전과제 달성 수, 발견한 물질 수, 가상 물질을 처음 찾은 횟수. 닉네임을 정한 로그인 계정만 오른다.
// 레벨·도전과제 수는 브라우저가 계산해 알려 오고(느슨한 상한만 검사), 발견 물질 수와 '처음 찾은' 가상 물질은 서버에 저장된 진행 기록에서 센다.
import type { Hono } from "hono";
import { needLogin, whoami } from "./auth";
import { type Bindings, bad, rateLimited } from "./lib";

const CATS = {
  level: { col: "xp", label: "레벨" },
  achv: { col: "achieved", label: "도전과제" },
  disc: { col: "discovered", label: "발견한 물질" },
  first: { col: "firsts", label: "가상 물질 최초 발견" },
} as const;
type Cat = keyof typeof CATS;
const KEY = /^(?:[A-Z][a-z]?[1-9]\d{0,3})+$/;
const num = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));

export function mountRank(app: Hono<{ Bindings: Bindings }>) {
  // 내 이름 가리기: 본인이 정하고, 운영진이 강제로 가린 상태(forced)는 본인이 풀 수 없다.
  app.get("/me/rank-hide", async (c) => {
    const me = await whoami(c);
    if (!me) return needLogin(c);
    const h = await c.env.DB.prepare("SELECT self, forced FROM rank_hide WHERE user_id = ?").bind(me.id).first<{ self: number; forced: number }>();
    return c.json({ hide: !!h?.self, forced: !!h?.forced });
  });
  app.put("/me/rank-hide", async (c) => {
    const me = await whoami(c);
    if (!me) return needLogin(c);
    if (await rateLimited(c, "rank-hide", 30, 3600, me.id)) return bad(c, "잠시 뒤 다시 시도해 주세요.", 429);
    const b = (await c.req.json().catch(() => ({}))) as { hide?: unknown };
    await c.env.DB.prepare("INSERT INTO rank_hide (user_id, self) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET self = excluded.self").bind(me.id, b.hide ? 1 : 0).run();
    const h = await c.env.DB.prepare("SELECT forced FROM rank_hide WHERE user_id = ?").bind(me.id).first<{ forced: number }>();
    return c.json({ hide: !!b.hide, forced: !!h?.forced });
  });

  app.post("/rank/report", async (c) => {
    const me = await whoami(c);
    if (!me) return needLogin(c);
    if (await rateLimited(c, "rank-report", 60, 600, me.id)) return bad(c, "잠시 뒤 다시 시도해 주세요.", 429);
    const b = (await c.req.json().catch(() => ({}))) as { xp?: unknown; achieved?: unknown };
    const db = c.env.DB;
    const row = await db.prepare("SELECT data FROM user_progress WHERE user_id = ?").bind(me.id).first<{ data: string }>();
    let disc: string[] = [];
    try {
      const d = JSON.parse(row?.data ?? "{}") as { discovered?: unknown };
      if (Array.isArray(d.discovered)) disc = d.discovered.filter((x): x is string => typeof x === "string");
    } catch { /* 깨진 기록은 0으로 */ }
    const vkeys = disc.filter((id) => id.startsWith("v:") && KEY.test(id.slice(2))).map((id) => id.slice(2)).slice(0, 3000);
    for (let i = 0; i < vkeys.length; i += 90)
      await db.batch(vkeys.slice(i, i + 90).map((k) => db.prepare("INSERT OR IGNORE INTO virtual_first (key, user_id) VALUES (?, ?)").bind(k, me.id)));
    const firsts = (await db.prepare("SELECT COUNT(*) AS n FROM virtual_first WHERE user_id = ?").bind(me.id).first<{ n: number }>())?.n ?? 0;
    await db
      .prepare("INSERT INTO rank_stat (user_id, xp, achieved, discovered, firsts) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET xp = excluded.xp, achieved = excluded.achieved, discovered = excluded.discovered, firsts = excluded.firsts, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')")
      .bind(me.id, num(b.xp, 5_000_000), num(b.achieved, 20_000), disc.length, firsts)
      .run();
    return c.json({ ok: true });
  });

  app.get("/rank", async (c) => {
    if (await rateLimited(c, "rank-get", 120, 600)) return bad(c, "잠시 뒤 다시 시도해 주세요.", 429);
    const cat = (c.req.query("cat") ?? "level") as Cat;
    if (!(cat in CATS)) return bad(c, "알 수 없는 부문이에요.", 400);
    const col = CATS[cat].col;
    const db = c.env.DB;
    const rows = (
      await db
        .prepare(`SELECT p.nickname AS nickname, r.user_id AS uid, r.${col} AS value, r.xp AS xp, COALESCE(h.self, 0) + COALESCE(h.forced, 0) AS hid FROM rank_stat r JOIN player p ON p.user_id = r.user_id LEFT JOIN rank_hide h ON h.user_id = r.user_id WHERE p.nickname <> '' AND r.${col} > 0 ORDER BY r.${col} DESC, r.updated_at ASC LIMIT 50`)
        .all<{ nickname: string; uid: string; value: number; xp: number; hid: number }>()
    ).results;
    const me = await whoami(c);
    let mine: { rank: number; value: number } | null = null;
    if (me) {
      const m = await db.prepare(`SELECT r.${col} AS v, r.updated_at AS u FROM rank_stat r JOIN player p ON p.user_id = r.user_id WHERE r.user_id = ? AND p.nickname <> ''`).bind(me.id).first<{ v: number; u: string }>();
      if (m && m.v > 0) {
        const ahead = (await db.prepare(`SELECT COUNT(*) AS n FROM rank_stat r JOIN player p ON p.user_id = r.user_id WHERE p.nickname <> '' AND (r.${col} > ? OR (r.${col} = ? AND r.updated_at < ?))`).bind(m.v, m.v, m.u).first<{ n: number }>())?.n ?? 0;
        mine = { rank: ahead + 1, value: m.v };
      }
    }
    return c.json({ cat, rows: rows.map((r) => ({ nickname: r.hid ? (me && r.uid === me.id ? `${r.nickname} (이름 숨김)` : "가려진 이름") : r.nickname, blur: !!r.hid && !(me && r.uid === me.id), value: r.value, xp: r.xp, me: !!me && r.uid === me.id })), mine });
  });
}
