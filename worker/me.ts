// 로그인한 사람 자신의 정보: 플레이어 번호, 닉네임, 운영 등급(있으면). 닉네임은 저장하기 전에 서버가 검사한다.
import type { Hono } from "hono";
import { checkText } from "../src/game/moderation";
import { ROLES, ensurePlayer, maskEmail, needLogin, permsOf, staffOf, whoami } from "./auth";
import { type Bindings, bad, rateLimited } from "./lib";

/** 운영 등급이 있는 계정이 하나도 없어서 최초 총관리자를 지정할 수 있는 상태인지 */
export async function bootstrapOpen(db: D1Database): Promise<boolean> {
  const row = await db.prepare("SELECT 1 AS x FROM staff WHERE role = 'super' AND status = 'active' LIMIT 1").first();
  return !row;
}

export function mountMe(app: Hono<{ Bindings: Bindings }>) {
  app.get("/me", async (c) => {
    const who = await whoami(c);
    if (!who) return needLogin(c);
    if (await rateLimited(c, "me", 600, 3600, who.id)) return bad(c, "잠시 뒤 다시 시도해 주세요", 429);
    const p = await ensurePlayer(c.env.DB, who);
    const staff = await staffOf(c, who);
    return c.json({
      playerId: p.player_id,
      nickname: p.nickname,
      needNickname: !p.nickname,
      google: !!who.email,
      emailMasked: who.email ? maskEmail(who.email) : "",
      staff: staff ? { name: staff.name, role: staff.role, roleLabel: ROLES[staff.role], perms: permsOf(staff.role) } : null,
      setupOpen: !!who.email && !!c.env.DEV_MODE_PASSWORD?.trim() && (await bootstrapOpen(c.env.DB)),
    });
  });

  app.post("/me/nickname", async (c) => {
    const who = await whoami(c);
    if (!who) return needLogin(c);
    if (await rateLimited(c, "nick", 20, 3600, who.id)) return bad(c, "닉네임을 너무 자주 바꾸고 있어요. 잠시 뒤 다시 해 주세요.", 429);
    const b = (await c.req.json().catch(() => ({}))) as { nickname?: unknown };
    const v = checkText("nickname", b.nickname);
    if (!v.ok) return c.json({ error: v.message, code: v.code }, 400);
    const p = await ensurePlayer(c.env.DB, who);
    await c.env.DB.prepare("UPDATE player SET nickname = ?, review = '' WHERE user_id = ?").bind(v.text, who.id).run();
    return c.json({ nickname: v.text, playerId: p.player_id });
  });
}
