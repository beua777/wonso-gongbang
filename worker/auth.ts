// 로그인 확인과 운영 권한. 로그인은 Supabase 가 맡는다: 화면이 보낸 로그인 토큰을 Supabase 에 물어 계정 번호와 인증된 이메일을 확인한다.
// 운영 권한은 이 서버의 표 staff 를 요청마다 다시 읽어서 정한다(화면이 보내는 말은 믿지 않는다).
import type { Context } from "hono";
import { SUPABASE_KEY, SUPABASE_URL } from "../src/lib/supabase-config";
import { checkText } from "../src/game/moderation";
import type { Bindings } from "./lib";

export type Ctx = Context<{ Bindings: Bindings }>;

export type Who = {
  id: string;
  /** 구글이 인증한 이메일(소문자). 구글 로그인이 아니거나 인증되지 않았으면 빈 글 */
  email: string;
  /** 계정 정보에 적힌 예전 닉네임(처음 플레이어 기록을 만들 때만 쓴다) */
  nickname: string;
};

export const nowIso = () => new Date().toISOString().slice(0, 19) + "Z";

export const ROLES = { super: "총관리자", admin: "운영 관리자", content: "콘텐츠 개발자", qa: "QA 테스터" } as const;
export type Role = keyof typeof ROLES;
export const isRole = (v: unknown): v is Role => typeof v === "string" && Object.hasOwn(ROLES, v);

/** 기능마다 쓸 수 있는 등급. 서버가 모든 운영 요청에서 이 표로 확인한다. */
export const PERMS = {
  "staff.manage": ["super"],
  "audit.read": ["super", "admin"],
  "bug.read": ["super", "admin", "content", "qa"],
  "bug.contact": ["super", "admin"],
  "bug.note": ["super", "admin", "content", "qa"],
  "bug.reply": ["super", "admin"],
  "player.search": ["super", "admin"],
  "virtual.review": ["super", "admin"],
  "site.manage": ["super", "admin"],
  "update.edit": ["super", "admin"],
  "player.sanction": ["super", "admin"],
  "player.delete": ["super"],
  "virtual.delete": ["super"],
  "tools.validate": ["super", "admin", "content", "qa"],
  "tools.bench": ["super", "admin", "content", "qa"],
  "tools.achievements": ["super", "admin", "content", "qa"],
  "tools.bulk": ["super", "admin", "content"],
} as const satisfies Record<string, readonly Role[]>;
export type Perm = keyof typeof PERMS;

export const can = (role: Role, perm: Perm) => (PERMS[perm] as readonly Role[]).includes(role);
export const permsOf = (role: Role): Perm[] => (Object.keys(PERMS) as Perm[]).filter((p) => can(role, p));

type SupabaseUser = {
  id?: unknown;
  email?: unknown;
  email_confirmed_at?: unknown;
  user_metadata?: { nickname?: unknown };
  identities?: { provider?: unknown; identity_data?: { email?: unknown; email_verified?: unknown } }[];
};

/** 구글 로그인으로 인증된 이메일. 구글 계정이 아니거나 인증되지 않았으면 빈 글. */
export function googleEmail(u: SupabaseUser): string {
  for (const i of u.identities ?? []) {
    if (i.provider !== "google") continue;
    const d = i.identity_data ?? {};
    const mail = typeof d.email === "string" ? d.email : typeof u.email === "string" ? u.email : "";
    if (mail && (d.email_verified === true || (u.email_confirmed_at && u.email === mail))) return mail.trim().toLowerCase();
  }
  return "";
}

/** 로그인 토큰이 맞으면 계정 번호와 인증된 구글 이메일. 아니면 null. TEST_AUTH_URL 은 시험용(자체 로그인 서버)이고 본서버에는 없다. */
export async function whoami(c: Ctx): Promise<Who | null> {
  const token = (c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) || token.length > 4000) return null;
  const base = c.env.TEST_AUTH_URL?.trim() || SUPABASE_URL;
  try {
    const r = await fetch(`${base}/auth/v1/user`, {
      headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return null;
    const u = (await r.json()) as SupabaseUser;
    const nick = typeof u.user_metadata?.nickname === "string" ? u.user_metadata.nickname : "";
    return typeof u.id === "string" && u.id ? { id: u.id, email: googleEmail(u), nickname: nick } : null;
  } catch (e) {
    console.error("[auth] check failed", String(e));
    return null;
  }
}

export type Staff = { id: string; name: string; role: Role; email: string };

/** 지금 이 요청을 보낸 사람의 운영 등급(회수됐거나 운영진이 아니면 null). */
export async function staffOf(c: Ctx, who?: Who | null): Promise<Staff | null> {
  const u = who === undefined ? await whoami(c) : who;
  if (!u) return null;
  const row = await c.env.DB.prepare("SELECT name, role, email FROM staff WHERE user_id = ? AND status = 'active'").bind(u.id).first<{ name: string; role: string; email: string }>();
  return row && isRole(row.role) ? { id: u.id, name: row.name, role: row.role, email: row.email } : null;
}

/** 이메일을 가려서 보여 준다: ab***@gm***.com */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  const dot = domain.lastIndexOf(".");
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  return `${local.slice(0, 2)}***@${host.slice(0, 2)}***${tld}`;
}

export async function audit(db: D1Database, actor: Staff, action: string, target = "", detail = "") {
  await db
    .prepare("INSERT INTO audit_log (actor_id, actor_name, actor_role, action, target, detail) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(actor.id, actor.name.slice(0, 40), actor.role, action.slice(0, 60), target.slice(0, 120), detail.slice(0, 400))
    .run();
}

export type PlayerRow = { user_id: string; player_id: string; nickname: string; review: string; created_at: string; last_seen: string };

const ID_CHARS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const newPlayerId = () => "P-" + [...crypto.getRandomValues(new Uint8Array(8))].map((b) => ID_CHARS[b % 32]).join("");

/**
 * 플레이어 기록(번호·닉네임)을 가져오고, 없으면 만든다. 예전에 계정 정보에만 있던 닉네임은 지우지 않고 그대로 옮기되,
 * 지금 검사 규칙에 걸리면 review 에 이유를 적어 운영 검토 목록에만 올린다.
 */
export async function ensurePlayer(db: D1Database, who: Who): Promise<PlayerRow> {
  const row = await db.prepare("SELECT * FROM player WHERE user_id = ?").bind(who.id).first<PlayerRow>();
  const t = nowIso();
  if (row) {
    if (row.last_seen < t.slice(0, 13)) await db.prepare("UPDATE player SET last_seen = ? WHERE user_id = ?").bind(t, who.id).run();
    return row;
  }
  const nick = who.nickname.normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 20);
  let review = "";
  if (nick) {
    const v = checkText("nickname", nick);
    if (!v.ok) review = v.code;
  }
  for (let i = 0; i < 6; i++) {
    const pid = newPlayerId();
    try {
      await db.prepare("INSERT INTO player (user_id, player_id, nickname, review, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)").bind(who.id, pid, nick, review, t, t).run();
      break;
    } catch (e) {
      if (await db.prepare("SELECT 1 FROM player WHERE user_id = ?").bind(who.id).first()) break;
      if (i === 5) throw e;
    }
  }
  return (await db.prepare("SELECT * FROM player WHERE user_id = ?").bind(who.id).first<PlayerRow>())!;
}

export const needLogin = (c: Ctx) => c.json({ error: "로그인이 필요해요. 다시 로그인해 주세요." }, 401);
export const noPower = (c: Ctx) => c.json({ error: "이 일을 할 권한이 없어요." }, 403);

/** 운영 권한이 있는 사람만 통과시킨다. 로그인이 없으면 401, 권한이 없으면 403. */
export async function needStaff(c: Ctx, perm: Perm): Promise<{ who: Who; staff: Staff } | Response> {
  const who = await whoami(c);
  if (!who) return needLogin(c);
  const staff = await staffOf(c, who);
  if (!staff || !can(staff.role, perm)) return noPower(c);
  return { who, staff };
}
