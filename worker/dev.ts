// 개발자 모드 비밀번호 확인. 비밀번호는 환경 변수 DEV_MODE_PASSWORD(설정 > 환경 변수)에만 있고 화면 코드에는 없다.
// 맞으면 30일짜리 서명 토큰을 돌려주고, 화면은 그 토큰이 맞는 동안만 개발자 모드를 켠다.
// 비밀번호를 바꾸면 이미 나눠 준 토큰은 모두 맞지 않게 된다. 비밀번호가 없으면 아무도 켤 수 없다.
import type { Hono } from "hono";
import { type Bindings, bad, rateLimited, sameToken, sha256 } from "./lib";

const DAYS = 30;
const enc = new TextEncoder();

async function sign(password: string, exp: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`wonso-dev:${exp}`));
  return [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export async function makeToken(password: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + DAYS * 86400;
  return `${exp}.${await sign(password, exp)}`;
}

export async function tokenOk(password: string, token: string, now = Date.now()) {
  const m = /^(\d{10,12})\.([0-9a-f]{64})$/.exec(token);
  if (!m || Number(m[1]) * 1000 < now) return false;
  return sameToken(await sign(password, Number(m[1])), m[2]);
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export function mountDev(app: Hono<{ Bindings: Bindings }>) {
  app.post("/dev/unlock", async c => {
    const secret = c.env.DEV_MODE_PASSWORD?.trim();
    if (!secret) return c.json({ error: "지금은 개발자 모드를 켤 수 없어요." }, 503);
    if (await rateLimited(c, "devpw", 10, 600)) return bad(c, "비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 해 주세요.", 429);
    const body = (await c.req.json().catch(() => ({}))) as { password?: unknown };
    const given = text(body.password, 200).trim();
    if (!given || !sameToken(await sha256(given), await sha256(secret))) return bad(c, "비밀번호가 맞지 않아요.", 403);
    return c.json({ token: await makeToken(secret) });
  });

  app.post("/dev/check", async c => {
    const secret = c.env.DEV_MODE_PASSWORD?.trim();
    const body = (await c.req.json().catch(() => ({}))) as { token?: unknown };
    return c.json({ ok: !!secret && (await tokenOk(secret, text(body.token, 100))) });
  });
}
