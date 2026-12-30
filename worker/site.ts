// 공지사항과 점검(접속 막기). 누구나 읽고, 운영진(site.manage)만 바꾼다.
import type { Hono } from "hono";
import { audit, needStaff, nowIso } from "./auth";
import type { Bindings } from "./lib";

type Row = { notice: string; notice_on: number; lock_on: number; lock_msg: string; updated_at: string };
const read = async (db: D1Database) => {
  const r = await db.prepare("SELECT notice, notice_on, lock_on, lock_msg, updated_at FROM site_status WHERE id = 1").first<Row>();
  return { notice: r?.notice ?? "", noticeOn: !!r?.notice_on, lockOn: !!r?.lock_on, lockMsg: r?.lock_msg ?? "", updatedAt: r?.updated_at ?? "" };
};

export function mountSite(app: Hono<{ Bindings: Bindings }>) {
  app.get("/site-status", async (c) => {
    const s = await read(c.env.DB);
    const pp = await c.env.DB.prepare("SELECT text, rev FROM site_popup WHERE id = 1").first<{ text: string; rev: number }>();
    return c.json({ popup: pp?.text ?? "", rev: pp?.rev ?? 0, notice: s.noticeOn ? s.notice : "", lock: s.lockOn ? s.lockMsg || "점검 중이에요. 잠시 뒤에 다시 들어와 주세요." : "" });
  });
  app.get("/staff/site", async (c) => {
    const g = await needStaff(c, "site.manage");
    if (g instanceof Response) return g;
    return c.json(await read(c.env.DB));
  });
  app.put("/staff/site", async (c) => {
    const g = await needStaff(c, "site.manage");
    if (g instanceof Response) return g;
    const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const notice = String(b?.notice ?? "").trim().slice(0, 300), lockMsg = String(b?.lockMsg ?? "").trim().slice(0, 300);
    const noticeOn = !!b?.noticeOn && notice.length > 0, lockOn = !!b?.lockOn;
    const before = await read(c.env.DB);
    await c.env.DB.prepare(
      "INSERT INTO site_status (id, notice, notice_on, lock_on, lock_msg, updated_at) VALUES (1, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET notice = excluded.notice, notice_on = excluded.notice_on, lock_on = excluded.lock_on, lock_msg = excluded.lock_msg, updated_at = excluded.updated_at",
    ).bind(notice, noticeOn ? 1 : 0, lockOn ? 1 : 0, lockMsg, nowIso()).run();
    if (lockOn !== before.lockOn) await audit(c.env.DB, g.staff, lockOn ? "site.lock" : "site.unlock", "접속 막기", lockOn ? lockMsg : "");
    if (noticeOn !== before.noticeOn || (noticeOn && notice !== before.notice)) await audit(c.env.DB, g.staff, noticeOn ? "site.notice" : "site.notice.off", "공지사항", noticeOn ? notice : "");
    return c.json(await read(c.env.DB));
  });

  // 공지 삭제: 띠 공지와 알림창을 모두 비운다.
  app.delete("/staff/site/notice", async (c) => {
    const g = await needStaff(c, "site.manage");
    if (g instanceof Response) return g;
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE site_status SET notice = '', notice_on = 0 WHERE id = 1"),
      c.env.DB.prepare("INSERT INTO site_popup (id, text, rev) VALUES (1, '', 0) ON CONFLICT(id) DO UPDATE SET text = ''"),
    ]);
    await audit(c.env.DB, g.staff, "site.notice.delete", "공지사항");
    return c.json({ ok: true });
  });

  // 알림창: 문구를 저장하면 번호(rev)가 올라가 모든 플레이어에게 한 번씩 뜬다. 문구를 비우면 내린다.
  app.get("/staff/site/popup", async (c) => {
    const g = await needStaff(c, "site.manage");
    if (g instanceof Response) return g;
    const r = await c.env.DB.prepare("SELECT text, rev FROM site_popup WHERE id = 1").first<{ text: string; rev: number }>();
    return c.json({ text: r?.text ?? "", rev: r?.rev ?? 0 });
  });
  app.put("/staff/site/popup", async (c) => {
    const g = await needStaff(c, "site.manage");
    if (g instanceof Response) return g;
    const b = (await c.req.json().catch(() => null)) as { text?: unknown } | null;
    const text = String(b?.text ?? "").trim().slice(0, 500);
    await c.env.DB.prepare("INSERT INTO site_popup (id, text, rev) VALUES (1, ?, 1) ON CONFLICT(id) DO UPDATE SET text = excluded.text, rev = rev + 1").bind(text).run();
    await audit(c.env.DB, g.staff, text ? "site.popup" : "site.popup.off", "공지 알림창", text);
    const r = await c.env.DB.prepare("SELECT text, rev FROM site_popup WHERE id = 1").first<{ text: string; rev: number }>();
    return c.json({ text: r?.text ?? "", rev: r?.rev ?? 0 });
  });

  // 업데이트 기록 고치기·지우기: 앱에 들어 있는 기록 위에 덮어 보여 준다.
  app.get("/update-edits", async (c) => {
    const { results } = await c.env.DB.prepare("SELECT version, deleted, title, items FROM update_edit").all<{ version: string; deleted: number; title: string; items: string }>();
    return c.json({ edits: results.map((r) => ({ version: r.version, deleted: !!r.deleted, title: r.title, items: (() => { try { return JSON.parse(r.items); } catch { return []; } })() })) });
  });
  app.put("/staff/updates/:version", async (c) => {
    const g = await needStaff(c, "update.edit");
    if (g instanceof Response) return g;
    const version = c.req.param("version").slice(0, 20);
    const b = (await c.req.json().catch(() => null)) as { deleted?: unknown; title?: unknown; items?: unknown } | null;
    const deleted = !!b?.deleted;
    const title = String(b?.title ?? "").trim().slice(0, 100);
    const items = (Array.isArray(b?.items) ? b!.items as { kind?: unknown; text?: unknown }[] : [])
      .map((n) => ({ kind: ["new", "better", "fix"].includes(String(n.kind)) ? String(n.kind) : "better", text: String(n.text ?? "").trim().slice(0, 200) }))
      .filter((n) => n.text).slice(0, 40);
    if (!deleted && (!title || !items.length)) return c.json({ error: "제목과 내용을 한 줄 이상 적어 주세요." }, 400);
    await c.env.DB.prepare("INSERT INTO update_edit (version, deleted, title, items, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(version) DO UPDATE SET deleted = excluded.deleted, title = excluded.title, items = excluded.items, updated_at = excluded.updated_at")
      .bind(version, deleted ? 1 : 0, title, JSON.stringify(items), nowIso()).run();
    await audit(c.env.DB, g.staff, deleted ? "update.delete" : "update.edit", `v${version}`, deleted ? "" : title);
    return c.json({ ok: true });
  });
  app.delete("/staff/updates/:version", async (c) => {
    const g = await needStaff(c, "update.edit");
    if (g instanceof Response) return g;
    const version = c.req.param("version").slice(0, 20);
    await c.env.DB.prepare("DELETE FROM update_edit WHERE version = ?").bind(version).run();
    await audit(c.env.DB, g.staff, "update.restore", `v${version}`, "고친 내용을 되돌림");
    return c.json({ ok: true });
  });
}
