// 화면의 '버그 제보'. 로그인 없이도 보낼 수 있고, 같은 사람이 한 시간에 5번까지만 받는다.
// 로그인해서 낸 제보는 '내 제보'에서 상태와 운영팀 답변을 보고 글을 더 보낼 수 있다. 로그인 없이 낸 제보는 제보 때 한 번 알려 주는 조회 코드로만 다시 연다.
// 운영진은 등급에 맞게 목록·상세를 보고, 제보자에게 보내는 '답장'과 운영진끼리 보는 '내부 메모'를 나눠 쓴다(모두 서버가 등급을 다시 확인).
// 사진(최대 3장)은 브라우저가 줄인 JPEG 를 글자(base64)로 받아 표 bug_photo 에 둔다(파일 저장이 없다). 사진 주소는 긴 무작위 값이라
// 주소를 아는 사람만 열 수 있고, 주소는 제보 줄의 context 맨 앞에 적힌다. 사진이 안 저장돼도 글은 받는다.
import type { Context, Hono } from "hono";
import { ROLES, type Role, audit, can, ensurePlayer, needLogin, needStaff, nowIso, whoami } from "./auth";
import { type Bindings, bad, clean, rateLimited, sha256 } from "./lib";

type Ctx = Context<{ Bindings: Bindings }>;

const KINDS = new Set(["screen", "judge", "data", "account", "other"]);
const STATUS: Record<string, string> = { new: "접수", checking: "확인 중", resolved: "해결", need_info: "추가 정보 필요" };
const KEEP = 3000;
const MAX_PHOTOS = 3;
const PHOTO_BYTES = 450_000;
const KEEP_PHOTO_BYTES = 60_000_000;
const PAGE = 20;
const MSG_MAX = 1500;
const PER_REPORT = 100;
const PHOTO_LINKS = /^사진 \d+장: (?:\S*\/api\/bug\/photo\/[0-9a-f]{48} ?)+· ?/;
const CODE_CHARS = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

const randomToken = () => [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, "0")).join("");
const newCode = () => {
  const c = [...crypto.getRandomValues(new Uint8Array(12))].map(b => CODE_CHARS[b % CODE_CHARS.length]).join("");
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
};
const normCode = (v: unknown) => (typeof v === "string" ? v.toUpperCase().replace(/[^A-Z0-9]/g, "") : "");
const likeEscape = (s: string) => s.replace(/[\\%_]/g, m => "\\" + m);

/** 글자(base64)로 온 JPEG 한 장을 검사한다. 맞으면 그대로와 바이트 수, 아니면 null. */
function jpeg(v: unknown) {
  if (typeof v !== "string") return null;
  const data = v.replace(/^data:image\/jpeg;base64,/, "");
  if (data.length < 100 || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  const size = (data.length / 4) * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
  if (size > PHOTO_BYTES) return null;
  const head = atob(data.slice(0, 8));
  if (head.charCodeAt(0) !== 0xff || head.charCodeAt(1) !== 0xd8 || head.charCodeAt(2) !== 0xff) return null;
  return { data, size };
}

type MsgRow = { id: number; kind: string; author_id: string; author_name: string; body: string; created_at: string; now_role: string | null; now_status: string | null };

/** 글 목록. forStaff 가 아니면 내부 메모는 빼고, 답장의 이름 옆에는 서버가 확인한 '지금 운영진인지'만 [개발팀]으로 보여 준다. */
async function messagesOf(db: D1Database, id: number, forStaff: boolean) {
  const rows = (
    await db
      .prepare(
        `SELECT m.id, m.kind, m.author_id, m.author_name, m.body, m.created_at, s.role AS now_role, s.status AS now_status
         FROM bug_message m LEFT JOIN staff s ON s.user_id = m.author_id WHERE m.report_id = ?${forStaff ? "" : " AND m.kind != 'note'"} ORDER BY m.id LIMIT ${PER_REPORT}`,
      )
      .bind(id)
      .all<MsgRow>()
  ).results;
  return rows.map(m => {
    const active = m.now_status === "active" && !!m.now_role;
    return {
      id: m.id,
      kind: m.kind,
      body: m.body,
      at: m.created_at,
      name: m.kind === "follow" ? (forStaff ? m.author_name || "제보자" : "나") : m.author_name,
      tag: m.kind === "follow" ? "" : forStaff ? (active ? (ROLES[m.now_role as Role] ?? "") : "") : active ? "개발팀" : "",
    };
  });
}

async function photosOf(db: D1Database, id: number) {
  return (await db.prepare("SELECT token, size FROM bug_photo WHERE report_id = ? ORDER BY rowid").bind(id).all<{ token: string; size: number }>()).results;
}

type Base = { id: number; kind: string; message: string; contact: string; context: string; created_at: string; status: string; user_id: string };
const BASE = `SELECT r.id, r.kind, r.message, r.contact, r.context, r.created_at, COALESCE(m.status, 'new') AS status, COALESCE(m.user_id, '') AS user_id
  FROM bug_report r LEFT JOIN bug_meta m ON m.report_id = r.id`;

async function playerThread(c: Ctx, base: Base) {
  const db = c.env.DB;
  return {
    id: base.id,
    kind: base.kind,
    message: base.message,
    at: base.created_at,
    status: base.status,
    statusLabel: STATUS[base.status] ?? base.status,
    photos: (await photosOf(db, base.id)).length,
    messages: await messagesOf(db, base.id, false),
  };
}

async function setStatus(db: D1Database, id: number, status: string) {
  await db
    .prepare("INSERT INTO bug_meta (report_id, status, updated_at) VALUES (?, ?, ?) ON CONFLICT(report_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at")
    .bind(id, status, nowIso())
    .run();
}

/** 제보자가 글을 더 보낼 수 있는지: 로그인한 주인이거나, 조회 코드가 맞을 때. */
async function ownerOf(c: Ctx, id: number, code: unknown): Promise<Base | Response> {
  const db = c.env.DB;
  const base = await db.prepare(`${BASE} WHERE r.id = ?`).bind(id).first<Base>();
  if (!base) return bad(c, "제보를 찾을 수 없어요.", 404);
  const who = await whoami(c);
  if (who && base.user_id && base.user_id === who.id) return base;
  const k = normCode(code);
  if (k) {
    const meta = await db.prepare("SELECT code_hash FROM bug_meta WHERE report_id = ?").bind(id).first<{ code_hash: string }>();
    if (meta?.code_hash && (await sha256(k)) === meta.code_hash) return base;
  }
  return bad(c, "이 제보를 볼 수 있는 사람이 아니에요.", 403);
}

export function mountBug(app: Hono<{ Bindings: Bindings }>) {
  app.post("/bug", async c => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const message = clean(body?.message, 2000);
    if (message.length < 5) return bad(c, "어떤 문제인지 조금만 더 적어 주세요.");
    const kind = typeof body?.kind === "string" && KINDS.has(body.kind) ? body.kind : "other";
    const contact = clean(body?.contact, 100);
    const context = clean(body?.context, 400);
    const sent = Array.isArray(body?.photos) ? body.photos : [];
    if (sent.length > MAX_PHOTOS) return bad(c, `사진은 ${MAX_PHOTOS}장까지 보낼 수 있어요.`);
    const photos = sent.map(jpeg);
    if (photos.some(p => !p)) return bad(c, "사진을 읽지 못했어요. 사진을 지우고 다시 붙이거나, 사진 없이 보내 주세요.");
    const who = await whoami(c);
    if (await rateLimited(c, "bug", 5, 3600, who?.id)) return bad(c, "제보를 여러 번 보내셨어요. 잠시 뒤에 다시 보내 주세요.", 429);
    const n = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM bug_report").first<{ n: number }>();
    if ((n?.n ?? 0) >= KEEP) return bad(c, "지금은 제보를 더 받을 수 없어요. 나중에 다시 보내 주세요.", 429);

    const db = c.env.DB;
    const res = await db.prepare("INSERT INTO bug_report (kind, message, contact, context) VALUES (?, ?, ?, ?)").bind(kind, message, contact, context).run();
    const id = res.meta.last_row_id;
    let code = "";
    try {
      if (who) await ensurePlayer(db, who);
      else code = newCode();
      await db
        .prepare("INSERT INTO bug_meta (report_id, user_id, code_hash, status, updated_at) VALUES (?, ?, ?, 'new', ?)")
        .bind(id, who?.id ?? "", code ? await sha256(normCode(code)) : "", nowIso())
        .run();
    } catch (err) {
      console.error(`[bug] 제보 상태를 저장하지 못했어요: ${err instanceof Error ? err.message : String(err)}`);
      code = "";
    }

    let kept = 0;
    if (photos.length) {
      try {
        const used = await db.prepare("SELECT COALESCE(SUM(size), 0) AS n FROM bug_photo").first<{ n: number }>();
        const add = photos.reduce((sum, p) => sum + p!.size, 0);
        if ((used?.n ?? 0) + add <= KEEP_PHOTO_BYTES) {
          const rows = photos.map(p => ({ token: randomToken(), ...p! }));
          const origin = new URL(c.req.url).origin;
          const links = rows.map(r => `${origin}/api/bug/photo/${r.token}`).join(" ");
          await db.batch([
            ...rows.map(r => db.prepare("INSERT INTO bug_photo (token, report_id, size, data) VALUES (?, ?, ?, ?)").bind(r.token, id, r.size, r.data)),
            db.prepare("UPDATE bug_report SET context = ? WHERE id = ?").bind(`사진 ${rows.length}장: ${links} · ${context}`, id),
          ]);
          kept = rows.length;
        }
      } catch (err) {
        console.error(`[bug] 사진을 저장하지 못했어요: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return c.json({ ok: true, id, photos: kept, ...(code ? { code } : {}) }, 201);
  });

  // ── 제보자 쪽 ──────────────────────────────────────────────
  app.get("/bug/mine", async c => {
    const who = await whoami(c);
    if (!who) return needLogin(c);
    if (await rateLimited(c, "bugmine", 240, 3600, who.id)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
    const rows = (
      await c.env.DB
        .prepare(
          `SELECT r.id, r.kind, substr(r.message, 1, 80) AS preview, r.created_at, m.status, m.updated_at,
             (SELECT COALESCE(MAX(x.id), 0) FROM bug_message x WHERE x.report_id = r.id AND x.kind = 'reply') AS last_reply
           FROM bug_meta m JOIN bug_report r ON r.id = m.report_id WHERE m.user_id = ? ORDER BY r.id DESC LIMIT 50`,
        )
        .bind(who.id)
        .all<{ id: number; kind: string; preview: string; created_at: string; status: string; updated_at: string; last_reply: number }>()
    ).results;
    return c.json({ rows: rows.map(r => ({ id: r.id, kind: r.kind, preview: r.preview, at: r.created_at, status: r.status, statusLabel: STATUS[r.status] ?? r.status, lastReply: r.last_reply })) });
  });

  app.post("/bug/lookup", async c => {
    if (await rateLimited(c, "buglook", 15, 600)) return bad(c, "조회를 너무 많이 했어요. 잠시 뒤 다시 해 주세요.", 429);
    const b = (await c.req.json().catch(() => ({}))) as { code?: unknown };
    const k = normCode(b.code);
    if (k.length !== 12) return bad(c, "조회 코드를 확인해 주세요. 영문·숫자 12자리예요.");
    const meta = await c.env.DB.prepare("SELECT report_id FROM bug_meta WHERE code_hash = ?").bind(await sha256(k)).first<{ report_id: number }>();
    if (!meta) return bad(c, "이 코드로 찾은 제보가 없어요.", 404);
    const base = await c.env.DB.prepare(`${BASE} WHERE r.id = ?`).bind(meta.report_id).first<Base>();
    return base ? c.json(await playerThread(c, base)) : bad(c, "제보를 찾을 수 없어요.", 404);
  });

  app.get("/bug/:id{[0-9]+}/thread", async c => {
    const who = await whoami(c);
    if (!who) return needLogin(c);
    const g = await ownerOf(c, Number(c.req.param("id")), "");
    if (g instanceof Response) return g;
    return c.json(await playerThread(c, g));
  });

  app.post("/bug/:id{[0-9]+}/follow", async c => {
    const id = Number(c.req.param("id"));
    const b = (await c.req.json().catch(() => ({}))) as { body?: unknown; code?: unknown };
    const body = clean(b.body, MSG_MAX);
    if (body.length < 2) return bad(c, "보낼 내용을 적어 주세요.");
    const g = await ownerOf(c, id, b.code);
    if (g instanceof Response) return g;
    const who = await whoami(c);
    if (await rateLimited(c, "bugfollow", 20, 3600, who?.id)) return bad(c, "글을 너무 많이 보냈어요. 잠시 뒤 다시 해 주세요.", 429);
    const db = c.env.DB;
    const n = await db.prepare("SELECT COUNT(*) AS n FROM bug_message WHERE report_id = ? AND kind = 'follow'").bind(id).first<{ n: number }>();
    if ((n?.n ?? 0) >= 30) return bad(c, "이 제보에는 더 글을 보낼 수 없어요. 새 제보로 보내 주세요.", 429);
    const nick = who ? (await ensurePlayer(db, who)).nickname : "";
    await db.prepare("INSERT INTO bug_message (report_id, kind, author_id, author_name, body, created_at) VALUES (?, 'follow', ?, ?, ?, ?)").bind(id, who?.id ?? "", nick, body, nowIso()).run();
    await setStatus(db, id, "new");
    return c.json({ ok: true });
  });

  // ── 운영진 쪽 ──────────────────────────────────────────────
  app.get("/staff/bugs", async c => {
    const g = await needStaff(c, "bug.read");
    if (g instanceof Response) return g;
    const status = c.req.query("status") ?? "";
    const q = clean(c.req.query("q"), 40);
    const before = Number(c.req.query("before")) || 0;
    const wh: string[] = [];
    const args: unknown[] = [];
    if (status && STATUS[status]) { wh.push("COALESCE(m.status, 'new') = ?"); args.push(status); }
    if (q) { wh.push("r.message LIKE ? ESCAPE '\\'"); args.push(`%${likeEscape(q)}%`); }
    if (before > 0) { wh.push("r.id < ?"); args.push(before); }
    const rows = (
      await c.env.DB
        .prepare(
          `SELECT r.id, r.kind, substr(r.message, 1, 90) AS preview, r.created_at, COALESCE(m.status, 'new') AS status, p.player_id, p.nickname,
             (SELECT COUNT(*) FROM bug_message x WHERE x.report_id = r.id AND x.kind = 'reply') AS replies,
             (SELECT COUNT(*) FROM bug_message x WHERE x.report_id = r.id AND x.kind = 'follow') AS follows,
             (SELECT COUNT(*) FROM bug_photo ph WHERE ph.report_id = r.id) AS photos
           FROM bug_report r LEFT JOIN bug_meta m ON m.report_id = r.id LEFT JOIN player p ON p.user_id = m.user_id
           ${wh.length ? "WHERE " + wh.join(" AND ") : ""} ORDER BY r.id DESC LIMIT ${PAGE + 1}`,
        )
        .bind(...args)
        .all<{ id: number; kind: string; preview: string; created_at: string; status: string; player_id: string | null; nickname: string | null; replies: number; follows: number; photos: number }>()
    ).results;
    return c.json({
      more: rows.length > PAGE,
      rows: rows.slice(0, PAGE).map(r => ({ id: r.id, kind: r.kind, preview: r.preview, at: r.created_at, status: r.status, statusLabel: STATUS[r.status] ?? r.status, playerId: r.player_id ?? "", nickname: r.nickname ?? "", replies: r.replies, follows: r.follows, photos: r.photos })),
    });
  });

  app.get("/staff/bugs/:id{[0-9]+}", async c => {
    const g = await needStaff(c, "bug.read");
    if (g instanceof Response) return g;
    const id = Number(c.req.param("id"));
    const db = c.env.DB;
    const base = await db.prepare(`${BASE} WHERE r.id = ?`).bind(id).first<Base>();
    if (!base) return bad(c, "제보를 찾을 수 없어요.", 404);
    const pl = base.user_id ? await db.prepare("SELECT player_id, nickname FROM player WHERE user_id = ?").bind(base.user_id).first<{ player_id: string; nickname: string }>() : null;
    const canContact = can(g.staff.role, "bug.contact");
    return c.json({
      id,
      kind: base.kind,
      message: base.message,
      context: base.context.replace(PHOTO_LINKS, ""),
      contact: canContact ? base.contact : "",
      contactHidden: !canContact && !!base.contact,
      at: base.created_at,
      status: base.status,
      statusLabel: STATUS[base.status] ?? base.status,
      player: pl ? { playerId: pl.player_id, nickname: pl.nickname } : null,
      photos: await photosOf(db, id),
      messages: await messagesOf(db, id, true),
      me: { canReply: can(g.staff.role, "bug.reply"), canNote: can(g.staff.role, "bug.note") },
    });
  });

  app.post("/staff/bugs/:id{[0-9]+}/status", async c => {
    const g = await needStaff(c, "bug.reply");
    if (g instanceof Response) return g;
    const id = Number(c.req.param("id"));
    const b = (await c.req.json().catch(() => ({}))) as { status?: unknown };
    if (typeof b.status !== "string" || !STATUS[b.status]) return bad(c, "상태를 골라 주세요.");
    const db = c.env.DB;
    if (!(await db.prepare("SELECT 1 FROM bug_report WHERE id = ?").bind(id).first())) return bad(c, "제보를 찾을 수 없어요.", 404);
    await setStatus(db, id, b.status);
    await audit(db, g.staff, "bug.status", `제보 #${id}`, STATUS[b.status]);
    return c.json({ ok: true });
  });

  const addMessage = (kind: "reply" | "note") => async (c: Ctx) => {
    const g = await needStaff(c, kind === "reply" ? "bug.reply" : "bug.note");
    if (g instanceof Response) return g;
    const id = Number(c.req.param("id"));
    const b = (await c.req.json().catch(() => ({}))) as { body?: unknown };
    const body = clean(b.body, MSG_MAX);
    if (body.length < 2) return bad(c, "내용을 적어 주세요.");
    const db = c.env.DB;
    const base = await db.prepare(`${BASE} WHERE r.id = ?`).bind(id).first<Base>();
    if (!base) return bad(c, "제보를 찾을 수 없어요.", 404);
    const n = await db.prepare("SELECT COUNT(*) AS n FROM bug_message WHERE report_id = ?").bind(id).first<{ n: number }>();
    if ((n?.n ?? 0) >= PER_REPORT) return bad(c, "이 제보에는 글이 너무 많아요.", 429);
    await db.prepare("INSERT INTO bug_message (report_id, kind, author_id, author_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, kind, g.staff.id, g.staff.name, body, nowIso()).run();
    if (kind === "reply" && base.status === "new") await setStatus(db, id, "checking");
    await audit(db, g.staff, kind === "reply" ? "bug.reply" : "bug.note", `제보 #${id}`);
    return c.json({ ok: true });
  };
  app.post("/staff/bugs/:id{[0-9]+}/reply", addMessage("reply"));
  app.post("/staff/bugs/:id{[0-9]+}/note", addMessage("note"));

  app.get("/bug/photo/:token", async c => {
    const token = c.req.param("token");
    const row = /^[0-9a-f]{48}$/.test(token) ? await c.env.DB.prepare("SELECT data FROM bug_photo WHERE token = ?").bind(token).first<{ data: string }>() : null;
    if (!row) return bad(c, "찾을 수 없어요.", 404);
    const bin = atob(row.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Response(bytes, {
      headers: {
        "content-type": "image/jpeg",
        "content-disposition": "inline",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "referrer-policy": "no-referrer",
      },
    });
  });
}
