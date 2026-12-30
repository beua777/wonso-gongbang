// 플레이어 제재: 경고, 이용 제한(기간), 계정 삭제. 운영진 요청은 모두 등급을 다시 확인하고 감사 기록을 남긴다.
import type { Hono } from "hono";
import { audit, needStaff, nowIso, whoami } from "./auth";
import { type Bindings, bad } from "./lib";

export type Standing = { gone: boolean; until: string; reason: string };

/** 이 계정이 지금 삭제됐는지, 이용 제한 중인지. */
export async function standing(db: D1Database, userId: string): Promise<Standing> {
  const gone = await db.prepare("SELECT 1 AS x FROM player_gone WHERE user_id = ?").bind(userId).first();
  const lim = await db
    .prepare("SELECT until, reason FROM player_sanction WHERE user_id = ? AND kind = 'limit' AND revoked = 0 AND until > ? ORDER BY until DESC LIMIT 1")
    .bind(userId, nowIso())
    .first<{ until: string; reason: string }>();
  return { gone: !!gone, until: lim?.until ?? "", reason: lim?.reason ?? "" };
}

const untilText = (u: string) => (u.startsWith("9999") ? "영구" : new Date(u).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }) + "까지");

export function mountSanction(app: Hono<{ Bindings: Bindings }>) {
  // 제한 중이거나 삭제된 계정은 서버에 기록을 남기는 요청(가상 물질 등록, 진행 저장, 랭킹, 닉네임)을 할 수 없다. 읽기와 버그 제보는 열어 둔다.
  app.use("*", async (c, next) => {
    const path = new URL(c.req.url).pathname;
    const write = c.req.method !== "GET" && c.req.method !== "HEAD" && /^\/api\/(virtual|progress|rank|me\/nickname)/.test(path);
    if (!write || !c.req.header("authorization")) return next();
    const who = await whoami(c as never);
    if (!who) return next();
    const s = await standing(c.env.DB, who.id);
    if (s.gone) return c.json({ error: "삭제된 계정이에요. 이 계정으로는 기록을 저장할 수 없어요." }, 403);
    if (s.until) return c.json({ error: `이용이 제한된 계정이에요(${untilText(s.until)}). 사유: ${s.reason || "운영 정책"}` }, 403);
    return next();
  });

  // 내 경고·제한 상태. 확인하지 않은 경고는 한 번 보여 주고 '확인'하면 닫힌다.
  app.get("/me/standing", async (c) => {
    const who = await whoami(c as never);
    if (!who) return c.json({ error: "로그인이 필요해요." }, 401);
    const s = await standing(c.env.DB, who.id);
    const warns = (await c.env.DB.prepare("SELECT id, reason, created_at FROM player_sanction WHERE user_id = ? AND kind = 'warn' AND seen = 0 ORDER BY id").bind(who.id).all<{ id: number; reason: string; created_at: string }>()).results;
    const n = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM player_sanction WHERE user_id = ? AND kind = 'warn'").bind(who.id).first<{ n: number }>();
    return c.json({ gone: s.gone, limitUntil: s.until, limitText: s.until ? untilText(s.until) : "", reason: s.reason, warnings: warns.map((w) => ({ id: w.id, reason: w.reason, at: w.created_at })), warnTotal: n?.n ?? 0 });
  });
  app.post("/me/standing/seen", async (c) => {
    const who = await whoami(c as never);
    if (!who) return c.json({ error: "로그인이 필요해요." }, 401);
    await c.env.DB.prepare("UPDATE player_sanction SET seen = 1 WHERE user_id = ? AND kind = 'warn'").bind(who.id).run();
    return c.json({ ok: true });
  });

  const target = async (c: never, pid: string) =>
    (c as { env: Bindings }).env.DB.prepare("SELECT user_id, player_id, nickname FROM player WHERE player_id = ?").bind(pid.toUpperCase()).first<{ user_id: string; player_id: string; nickname: string }>();
  const reasonOf = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");

  app.post("/staff/players/:pid/warn", async (c) => {
    const g = await needStaff(c, "player.sanction");
    if (g instanceof Response) return g;
    const b = (await c.req.json().catch(() => ({}))) as { reason?: unknown };
    const reason = reasonOf(b.reason);
    if (reason.length < 2) return bad(c, "경고 사유를 두 글자 이상 적어 주세요.");
    const p = await target(c as never, c.req.param("pid"));
    if (!p) return bad(c, "플레이어를 찾을 수 없어요.", 404);
    await c.env.DB.prepare("INSERT INTO player_sanction (user_id, kind, reason, by_name) VALUES (?, 'warn', ?, ?)").bind(p.user_id, reason, g.staff.name).run();
    await audit(c.env.DB, g.staff, "player.warn", p.player_id, reason);
    return c.json({ ok: true });
  });

  app.post("/staff/players/:pid/limit", async (c) => {
    const g = await needStaff(c, "player.sanction");
    if (g instanceof Response) return g;
    const b = (await c.req.json().catch(() => ({}))) as { reason?: unknown; hours?: unknown };
    const reason = reasonOf(b.reason);
    const hours = Number(b.hours);
    if (reason.length < 2) return bad(c, "제한 사유를 두 글자 이상 적어 주세요.");
    if (!Number.isFinite(hours) || hours < 0 || hours > 24 * 365) return bad(c, "제한 기간을 확인해 주세요.");
    const p = await target(c as never, c.req.param("pid"));
    if (!p) return bad(c, "플레이어를 찾을 수 없어요.", 404);
    const until = hours === 0 ? "9999-12-31T00:00:00Z" : new Date(Date.now() + hours * 3600_000).toISOString().slice(0, 19) + "Z";
    await c.env.DB.prepare("INSERT INTO player_sanction (user_id, kind, reason, until, by_name) VALUES (?, 'limit', ?, ?, ?)").bind(p.user_id, reason, until, g.staff.name).run();
    await audit(c.env.DB, g.staff, "player.limit", p.player_id, `${hours === 0 ? "영구" : `${hours}시간`} · ${reason}`);
    return c.json({ ok: true, until });
  });

  app.post("/staff/players/:pid/unlimit", async (c) => {
    const g = await needStaff(c, "player.sanction");
    if (g instanceof Response) return g;
    const p = await target(c as never, c.req.param("pid"));
    if (!p) return bad(c, "플레이어를 찾을 수 없어요.", 404);
    await c.env.DB.prepare("UPDATE player_sanction SET revoked = 1 WHERE user_id = ? AND kind = 'limit' AND revoked = 0").bind(p.user_id).run();
    await audit(c.env.DB, g.staff, "player.unlimit", p.player_id, "이용 제한 해제");
    return c.json({ ok: true });
  });

  // 계정 삭제: 서버에 저장된 진행·랭킹·등록한 가상 물질·알림을 지우고 이 계정이 더는 기록을 저장하지 못하게 막는다. 로그인 계정 자체는 그대로다.
  app.post("/staff/players/:pid/delete", async (c) => {
    const g = await needStaff(c, "player.delete");
    if (g instanceof Response) return g;
    const b = (await c.req.json().catch(() => ({}))) as { reason?: unknown; confirm?: unknown };
    const reason = reasonOf(b.reason);
    const pid = c.req.param("pid").toUpperCase();
    if (reason.length < 2) return bad(c, "삭제 사유를 두 글자 이상 적어 주세요.");
    if (String(b.confirm ?? "").toUpperCase() !== pid) return bad(c, "확인을 위해 플레이어 ID를 정확히 입력해 주세요.");
    const p = await target(c as never, pid);
    if (!p) return bad(c, "플레이어를 찾을 수 없어요.", 404);
    const db = c.env.DB, u = p.user_id;
    await db.batch([
      db.prepare("DELETE FROM user_progress WHERE user_id = ?").bind(u),
      db.prepare("DELETE FROM rank_stat WHERE user_id = ?").bind(u),
      db.prepare("DELETE FROM virtual_first WHERE user_id = ?").bind(u),
      db.prepare("DELETE FROM virtual_notice WHERE user_id = ?").bind(u),
      db.prepare("DELETE FROM virtual_substance WHERE user_id = ?").bind(u),
      db.prepare("UPDATE player SET nickname = '(삭제된 계정)', review = '' WHERE user_id = ?").bind(u),
      db.prepare("INSERT OR IGNORE INTO player_gone (user_id) VALUES (?)").bind(u),
      db.prepare("INSERT INTO player_sanction (user_id, kind, reason, by_name, seen) VALUES (?, 'delete', ?, ?, 1)").bind(u, reason, g.staff.name),
    ]);
    await audit(db, g.staff, "player.delete", p.player_id, reason);
    return c.json({ ok: true });
  });

  // 운영진이 랭킹에서 이름을 강제로 가리거나 되돌린다.
  app.post("/staff/players/:pid/rank-hide", async (c) => {
    const g = await needStaff(c, "player.sanction");
    if (g instanceof Response) return g;
    const b = (await c.req.json().catch(() => ({}))) as { hide?: unknown; reason?: unknown };
    const p = await target(c as never, c.req.param("pid"));
    if (!p) return bad(c, "플레이어를 찾을 수 없어요.", 404);
    const hide = !!b.hide;
    const reason = reasonOf(b.reason);
    if (hide && reason.length < 2) return bad(c, "사유를 두 글자 이상 적어 주세요.");
    await c.env.DB.prepare("INSERT INTO rank_hide (user_id, forced, reason, by_name, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET forced = excluded.forced, reason = excluded.reason, by_name = excluded.by_name, at = excluded.at")
      .bind(p.user_id, hide ? 1 : 0, hide ? reason : "", g.staff.name, nowIso()).run();
    await audit(c.env.DB, g.staff, hide ? "player.rankhide" : "player.rankshow", p.player_id, hide ? reason : "강제 숨김 해제");
    return c.json({ ok: true });
  });

  app.get("/staff/players/:pid/sanctions", async (c) => {
    const g = await needStaff(c, "player.search");
    if (g instanceof Response) return g;
    const p = await target(c as never, c.req.param("pid"));
    if (!p) return bad(c, "플레이어를 찾을 수 없어요.", 404);
    const rows = (await c.env.DB.prepare("SELECT id, kind, reason, until, by_name, revoked, created_at FROM player_sanction WHERE user_id = ? ORDER BY id DESC LIMIT 50").bind(p.user_id).all<Record<string, unknown>>()).results;
    const s = await standing(c.env.DB, p.user_id);
    const h = await c.env.DB.prepare("SELECT self, forced, reason FROM rank_hide WHERE user_id = ?").bind(p.user_id).first<{ self: number; forced: number; reason: string }>();
    return c.json({ gone: s.gone, limitUntil: s.until, rows, rankSelf: !!h?.self, rankForced: !!h?.forced, rankReason: h?.reason ?? "" });
  });
}
