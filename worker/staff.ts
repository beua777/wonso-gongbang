// 운영진 관리: 최초 총관리자 지정, 초대(7일, 한 번만), 수락, 등급 변경, 회수, 감사 기록 보기.
// 모든 요청은 지금 이 요청을 보낸 사람의 등급을 표 staff 에서 다시 읽어 확인한다(화면이 보내는 말은 믿지 않는다).
// 초대 링크의 비밀 값은 저장하지 않고 해시만 둔다. 이메일은 목록에서 가려서 보여 준다.
import type { Context, Hono } from "hono";
import { checkText } from "../src/game/moderation";
import { type Role, ROLES, type Staff, audit, ensurePlayer, isRole, maskEmail, needLogin, needStaff, nowIso, whoami } from "./auth";
import { type Bindings, bad, rateLimited, sameToken, sha256 } from "./lib";
import { bootstrapOpen } from "./me";

type Ctx = Context<{ Bindings: Bindings }>;

const INVITE_DAYS = 7;
const MAX_PENDING = 50;
const EMAIL = /^[^\s@,;<>()]{1,64}@[^\s@,;<>()]{1,190}\.[^\s@,;<>()]{2,24}$/;
const STATUS_LABEL: Record<string, string> = { active: "사용 중", revoked: "회수됨", pending: "초대 중", expired: "만료", cancelled: "취소" };

const randomHex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => "\\" + m);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function makeInvite(c: Ctx, actor: Staff, name: string, email: string, role: Role, action: string) {
  const db = c.env.DB;
  const token = randomHex(32);
  const exp = new Date(Date.now() + INVITE_DAYS * 864e5).toISOString().slice(0, 19) + "Z";
  const res = await db
    .prepare("INSERT INTO staff_invite (token_hash, name, email, role, status, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)")
    .bind(await sha256(token), name, email, role, exp, actor.id, nowIso())
    .run();
  await audit(db, actor, action, `${name} (${maskEmail(email)})`, `등급 ${ROLES[role]}, ${INVITE_DAYS}일 안에 한 번만 쓸 수 있어요`);
  return { id: res.meta.last_row_id, token, expiresAt: exp };
}

export function mountStaff(app: Hono<{ Bindings: Bindings }>) {
  // 최초 총관리자 지정: 설정 > 환경 변수의 비밀번호를 알고, 구글로 로그인한 사람이, 총관리자가 한 명도 없을 때만 한 번.
  app.post("/staff/bootstrap", async (c) => {
    const who = await whoami(c);
    if (!who) return needLogin(c);
    if (!who.email) return bad(c, "구글 계정으로 로그인한 상태에서만 지정할 수 있어요.", 403);
    if (await rateLimited(c, "boot", 10, 600)) return bad(c, "시도를 너무 많이 했어요. 10분 뒤에 다시 해 주세요.", 429);
    if (await rateLimited(c, "bootu", 10, 600, who.id)) return bad(c, "시도를 너무 많이 했어요. 10분 뒤에 다시 해 주세요.", 429);
    const secret = c.env.DEV_MODE_PASSWORD?.trim();
    if (!secret) return bad(c, "최초 총관리자 지정이 아직 준비되지 않았어요. 설정 > 환경 변수에 비밀번호를 먼저 넣어 주세요.", 403);
    const db = c.env.DB;
    if (!(await bootstrapOpen(db))) return bad(c, "이미 총관리자가 있어요. 총관리자에게 초대를 요청해 주세요.", 409);
    const b = (await c.req.json().catch(() => ({}))) as { password?: unknown; name?: unknown };
    const pw = typeof b.password === "string" ? b.password.slice(0, 200) : "";
    if (!pw || !sameToken(await sha256(pw), await sha256(secret))) return bad(c, "비밀번호가 맞지 않아요.", 403);
    const p = await ensurePlayer(db, who);
    const v = checkText("staff", text(b.name, 40) || p.nickname || who.email.split("@")[0]);
    if (!v.ok) return bad(c, `표시 이름을 정해 주세요. ${v.message}`);
    const t = nowIso();
    const res = await db
      .prepare(
        `INSERT INTO staff (user_id, name, email, role, status, invited_by, created_at, updated_at)
         SELECT ?, ?, ?, 'super', 'active', '', ?, ? WHERE NOT EXISTS (SELECT 1 FROM staff WHERE role = 'super' AND status = 'active')
         ON CONFLICT(user_id) DO UPDATE SET name = excluded.name, email = excluded.email, role = 'super', status = 'active', updated_at = excluded.updated_at`,
      )
      .bind(who.id, v.text, who.email, t, t)
      .run();
    if (res.meta.changes !== 1) return bad(c, "이미 총관리자가 있어요. 총관리자에게 초대를 요청해 주세요.", 409);
    await audit(db, { id: who.id, name: v.text, role: "super", email: who.email }, "staff.bootstrap", p.player_id, "최초 총관리자 지정");
    return c.json({ ok: true, role: "super", roleLabel: ROLES.super, name: v.text });
  });

  app.get("/staff/members", async (c) => {
    const g = await needStaff(c, "staff.manage");
    if (g instanceof Response) return g;
    const db = c.env.DB;
    const q = text(c.req.query("q"), 30);
    const role = c.req.query("role") ?? "";
    const status = c.req.query("status") ?? "";
    if (role && !isRole(role)) return bad(c, "등급이 올바르지 않아요.");
    const now = nowIso();
    const wh: string[] = [];
    const args: unknown[] = [];
    if (q) { wh.push("name LIKE ? ESCAPE '\\'"); args.push(`%${likeEscape(q)}%`); }
    if (role) { wh.push("role = ?"); args.push(role); }
    const where = wh.length ? ` WHERE ${wh.join(" AND ")}` : "";
    const members = (await db.prepare(`SELECT user_id, name, email, role, status, invited_by, created_at FROM staff${where} ORDER BY created_at DESC LIMIT 300`).bind(...args).all<{ user_id: string; name: string; email: string; role: string; status: string; invited_by: string; created_at: string }>()).results;
    const invites = (await db.prepare(`SELECT id, name, email, role, status, expires_at, created_by, created_at FROM staff_invite${where ? where + " AND" : " WHERE"} status != 'accepted' ORDER BY id DESC LIMIT 300`).bind(...args).all<{ id: number; name: string; email: string; role: string; status: string; expires_at: string; created_by: string; created_at: string }>()).results;
    const rows = [
      ...members.map((m) => ({ kind: "member" as const, id: m.user_id, name: m.name, role: m.role, roleLabel: ROLES[m.role as Role] ?? m.role, status: m.status, emailMasked: maskEmail(m.email), at: m.created_at, expiresAt: "", you: m.user_id === g.who.id })),
      ...invites.map((i) => {
        const st = i.status === "pending" && i.expires_at <= now ? "expired" : i.status;
        return { kind: "invite" as const, id: String(i.id), name: i.name, role: i.role, roleLabel: ROLES[i.role as Role] ?? i.role, status: st, emailMasked: maskEmail(i.email), at: i.created_at, expiresAt: i.expires_at, you: false };
      }),
    ]
      .filter((r) => !status || r.status === status)
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
      .map((r) => ({ ...r, statusLabel: STATUS_LABEL[r.status] ?? r.status }));
    return c.json({ rows, supers: members.filter((m) => m.role === "super" && m.status === "active").length });
  });

  app.post("/staff/invites", async (c) => {
    const g = await needStaff(c, "staff.manage");
    if (g instanceof Response) return g;
    if (await rateLimited(c, "invite", 40, 3600, g.who.id)) return bad(c, "초대를 너무 많이 만들었어요. 잠시 뒤 다시 해 주세요.", 429);
    const b = (await c.req.json().catch(() => ({}))) as { name?: unknown; email?: unknown; role?: unknown };
    const v = checkText("staff", b.name);
    if (!v.ok) return bad(c, `이름: ${v.message}`);
    const email = text(b.email, 254).toLowerCase();
    if (!EMAIL.test(email)) return bad(c, "이메일 주소를 확인해 주세요.");
    if (!isRole(b.role)) return bad(c, "등급을 골라 주세요.");
    const db = c.env.DB;
    if (await db.prepare("SELECT 1 FROM staff WHERE email = ? AND status = 'active'").bind(email).first()) return bad(c, "이미 운영진으로 등록된 이메일이에요. 등급을 바꾸려면 목록에서 바꿔 주세요.", 409);
    const now = nowIso();
    if (await db.prepare("SELECT 1 FROM staff_invite WHERE email = ? AND status = 'pending' AND expires_at > ?").bind(email, now).first()) return bad(c, "이미 초대한 이메일이에요. 새 링크가 필요하면 목록에서 '재초대'를 눌러 주세요.", 409);
    const n = await db.prepare("SELECT COUNT(*) AS n FROM staff_invite WHERE status = 'pending' AND expires_at > ?").bind(now).first<{ n: number }>();
    if ((n?.n ?? 0) >= MAX_PENDING) return bad(c, "진행 중인 초대가 너무 많아요. 안 쓰는 초대를 취소해 주세요.", 429);
    return c.json(await makeInvite(c, g.staff, v.text, email, b.role, "invite.create"), 201);
  });

  app.post("/staff/invites/:id/cancel", async (c) => {
    const g = await needStaff(c, "staff.manage");
    if (g instanceof Response) return g;
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id)) return bad(c, "초대를 찾을 수 없어요.", 404);
    const db = c.env.DB;
    const row = await db.prepare("SELECT name, email FROM staff_invite WHERE id = ?").bind(id).first<{ name: string; email: string }>();
    const res = await db.prepare("UPDATE staff_invite SET status = 'cancelled' WHERE id = ? AND status = 'pending'").bind(id).run();
    if (!row || res.meta.changes !== 1) return bad(c, "취소할 수 있는 초대가 아니에요.", 409);
    await audit(db, g.staff, "invite.cancel", `${row.name} (${maskEmail(row.email)})`);
    return c.json({ ok: true });
  });

  // 재초대: 쓰지 않은 초대(진행 중·만료·취소)를 닫고 같은 이름·이메일·등급으로 새 링크를 만든다.
  app.post("/staff/invites/:id/reissue", async (c) => {
    const g = await needStaff(c, "staff.manage");
    if (g instanceof Response) return g;
    if (await rateLimited(c, "invite", 40, 3600, g.who.id)) return bad(c, "초대를 너무 많이 만들었어요. 잠시 뒤 다시 해 주세요.", 429);
    const id = Number(c.req.param("id"));
    const db = c.env.DB;
    const row = Number.isInteger(id) ? await db.prepare("SELECT name, email, role, status FROM staff_invite WHERE id = ?").bind(id).first<{ name: string; email: string; role: string; status: string }>() : null;
    if (!row || row.status === "accepted" || !isRole(row.role)) return bad(c, "다시 초대할 수 있는 초대가 아니에요.", 409);
    if (await db.prepare("SELECT 1 FROM staff WHERE email = ? AND status = 'active'").bind(row.email).first()) return bad(c, "이미 운영진으로 등록된 이메일이에요.", 409);
    await db.prepare("UPDATE staff_invite SET status = 'cancelled' WHERE email = ? AND status = 'pending'").bind(row.email).run();
    return c.json(await makeInvite(c, g.staff, row.name, row.email, row.role, "invite.reissue"), 201);
  });

  // 링크를 열었을 때 누구에게 어떤 등급을 주는 초대인지 보여 준다(수락하기 전에는 아무 권한도 생기지 않는다).
  app.post("/staff/invites/peek", async (c) => {
    const who = await whoami(c);
    if (!who) return needLogin(c);
    if (await rateLimited(c, "invpeek", 30, 600)) return bad(c, "잠시 뒤 다시 해 주세요.", 429);
    const b = (await c.req.json().catch(() => ({}))) as { token?: unknown };
    const token = typeof b.token === "string" && /^[0-9a-f]{64}$/.test(b.token) ? b.token : "";
    const row = token ? await c.env.DB.prepare("SELECT name, email, role, status, expires_at FROM staff_invite WHERE token_hash = ?").bind(await sha256(token)).first<{ name: string; email: string; role: string; status: string; expires_at: string }>() : null;
    if (!row) return bad(c, "초대 링크가 올바르지 않아요.", 404);
    const status = row.status === "pending" && row.expires_at <= nowIso() ? "expired" : row.status;
    return c.json({ name: row.name, role: row.role, roleLabel: ROLES[row.role as Role] ?? row.role, emailMasked: maskEmail(row.email), status, expiresAt: row.expires_at, mine: !!who.email && who.email === row.email, google: !!who.email });
  });

  app.post("/staff/invites/accept", async (c) => {
    const who = await whoami(c);
    if (!who) return needLogin(c);
    if (!who.email) return bad(c, "구글 계정으로 로그인해야 초대를 받을 수 있어요.", 403);
    if (await rateLimited(c, "invacc", 20, 600)) return bad(c, "시도를 너무 많이 했어요. 잠시 뒤 다시 해 주세요.", 429);
    const b = (await c.req.json().catch(() => ({}))) as { token?: unknown };
    const token = typeof b.token === "string" && /^[0-9a-f]{64}$/.test(b.token) ? b.token : "";
    const db = c.env.DB;
    const row = token ? await db.prepare("SELECT id, name, email, role, status, expires_at, created_by FROM staff_invite WHERE token_hash = ?").bind(await sha256(token)).first<{ id: number; name: string; email: string; role: string; status: string; expires_at: string; created_by: string }>() : null;
    if (!row) return bad(c, "초대 링크가 올바르지 않아요.", 404);
    if (row.status === "accepted") return bad(c, "이미 사용한 초대예요. 초대 링크는 한 번만 쓸 수 있어요.", 409);
    if (row.status === "cancelled") return bad(c, "취소된 초대예요.", 409);
    const now = nowIso();
    if (row.status !== "pending" || row.expires_at <= now) return bad(c, "초대가 만료됐어요. 총관리자에게 다시 초대해 달라고 해 주세요.", 409);
    if (row.email !== who.email) return bad(c, `이 초대는 ${maskEmail(row.email)} 주소로 보낸 거예요. 그 이메일의 구글 계정으로 로그인해 주세요.`, 403);
    if (!isRole(row.role)) return bad(c, "초대의 등급이 올바르지 않아요.", 409);
    const res = await db.batch([
      db
        .prepare(
          `INSERT INTO staff (user_id, name, email, role, status, invited_by, created_at, updated_at)
           SELECT ?, name, email, role, 'active', created_by, ?, ? FROM staff_invite WHERE id = ? AND status = 'pending' AND expires_at > ?
           ON CONFLICT(user_id) DO UPDATE SET name = excluded.name, email = excluded.email, role = excluded.role, status = 'active', invited_by = excluded.invited_by, updated_at = excluded.updated_at`,
        )
        .bind(who.id, now, now, row.id, now),
      db.prepare("UPDATE staff_invite SET status = 'accepted', accepted_by = ?, accepted_at = ? WHERE id = ? AND status = 'pending' AND expires_at > ?").bind(who.id, now, row.id, now),
    ]);
    if (res[1].meta.changes !== 1) return bad(c, "이미 사용했거나 만료된 초대예요.", 409);
    await audit(db, { id: who.id, name: row.name, role: row.role, email: who.email }, "invite.accept", `${row.name} (${maskEmail(row.email)})`, `등급 ${ROLES[row.role]}`);
    return c.json({ ok: true, role: row.role, roleLabel: ROLES[row.role], name: row.name });
  });

  app.post("/staff/members/:id/role", async (c) => {
    const g = await needStaff(c, "staff.manage");
    if (g instanceof Response) return g;
    const id = c.req.param("id");
    const b = (await c.req.json().catch(() => ({}))) as { role?: unknown };
    if (!isRole(b.role)) return bad(c, "등급을 골라 주세요.");
    const db = c.env.DB;
    const row = await db.prepare("SELECT name, role, status FROM staff WHERE user_id = ?").bind(id).first<{ name: string; role: string; status: string }>();
    if (!row || row.status !== "active") return bad(c, "사용 중인 운영진이 아니에요.", 404);
    const res = await db
      .prepare(
        `UPDATE staff SET role = ?, updated_at = ? WHERE user_id = ? AND status = 'active'
         AND (role != 'super' OR ? = 'super' OR (SELECT COUNT(*) FROM staff WHERE role = 'super' AND status = 'active') > 1)`,
      )
      .bind(b.role, nowIso(), id, b.role)
      .run();
    if (res.meta.changes !== 1) return bad(c, "마지막 총관리자라서 등급을 바꿀 수 없어요. 다른 총관리자를 먼저 만들어 주세요.", 409);
    await audit(db, g.staff, "staff.role", row.name, `${ROLES[row.role as Role] ?? row.role} → ${ROLES[b.role]}`);
    return c.json({ ok: true });
  });

  app.post("/staff/members/:id/revoke", async (c) => {
    const g = await needStaff(c, "staff.manage");
    if (g instanceof Response) return g;
    const id = c.req.param("id");
    const db = c.env.DB;
    const row = await db.prepare("SELECT name, role, status FROM staff WHERE user_id = ?").bind(id).first<{ name: string; role: string; status: string }>();
    if (!row || row.status !== "active") return bad(c, "사용 중인 운영진이 아니에요.", 404);
    const res = await db
      .prepare(
        `UPDATE staff SET status = 'revoked', updated_at = ? WHERE user_id = ? AND status = 'active'
         AND (role != 'super' OR (SELECT COUNT(*) FROM staff WHERE role = 'super' AND status = 'active') > 1)`,
      )
      .bind(nowIso(), id)
      .run();
    if (res.meta.changes !== 1) return bad(c, "마지막 총관리자는 회수할 수 없어요. 다른 총관리자를 먼저 만들어 주세요.", 409);
    await audit(db, g.staff, "staff.revoke", row.name, `등급 ${ROLES[row.role as Role] ?? row.role} 회수`);
    return c.json({ ok: true });
  });

  app.get("/staff/audit", async (c) => {
    const g = await needStaff(c, "audit.read");
    if (g instanceof Response) return g;
    const before = Number(c.req.query("before")) || 0;
    const kind = text(c.req.query("action"), 30);
    const wh: string[] = [];
    const args: unknown[] = [];
    if (before > 0) { wh.push("a.id < ?"); args.push(before); }
    if (kind) { wh.push("a.action LIKE ? ESCAPE '\\'"); args.push(`${likeEscape(kind)}%`); }
    const rows = (
      await c.env.DB
        .prepare(
          `SELECT a.id, a.at, a.actor_name, a.actor_role, a.action, a.target, a.detail, s.role AS now_role, s.status AS now_status
           FROM audit_log a LEFT JOIN staff s ON s.user_id = a.actor_id${wh.length ? " WHERE " + wh.join(" AND ") : ""} ORDER BY a.id DESC LIMIT 41`,
        )
        .bind(...args)
        .all<{ id: number; at: string; actor_name: string; actor_role: string; action: string; target: string; detail: string; now_role: string | null; now_status: string | null }>()
    ).results;
    return c.json({
      more: rows.length > 40,
      rows: rows.slice(0, 40).map((r) => ({
        id: r.id,
        at: r.at,
        actor: r.actor_name,
        roleThen: ROLES[r.actor_role as Role] ?? r.actor_role,
        roleNow: r.now_role && r.now_status === "active" ? (ROLES[r.now_role as Role] ?? r.now_role) : "",
        action: r.action,
        target: r.target,
        detail: r.detail,
      })),
    });
  });
}
