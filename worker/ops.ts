// 운영 화면이 쓰는 서버 기능: 한눈에 보기, 가상 물질 숨김·복구·강제 삭제, 운영 검토 목록, 플레이어 조회, 개발 도구 확인.
// 모든 요청은 보낸 사람의 지금 등급을 표 staff 에서 다시 읽어 확인하고(needStaff), 바꾸는 일은 감사 기록(audit_log)에 남긴다.
import type { Hono } from "hono";
import { parseFormula } from "../src/game/formula";
import { checkText, suspectCode } from "../src/game/moderation";
import { type Perm, audit, can, needLogin, needStaff, nowIso, whoami } from "./auth";
import { type Bindings, bad, rateLimited } from "./lib";
import { isRealKey } from "./real";

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => "\\" + m);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const KEY = /^(?:[A-Z][a-z]?[1-9]\d{0,3})+$/;
const BULK_MAX = 500;

const CODE_LABEL: Record<string, string> = { profanity: "욕설·비속어", hate: "혐오 표현", sexual: "성적 표현", personal: "개인정보", impersonation: "운영 사칭" };
const TOOLS: Record<string, Perm> = { validate: "tools.validate", bench: "tools.bench", achievements: "tools.achievements", bulk: "tools.bulk" };

const compKey = (c: Record<string, number>) => Object.keys(c).sort().map((k) => `${k}${c[k]}`).join("");

type VRow = { key: string; name: string; creator: string; formula: string; created_at: string; description: string; hidden_by: string | null; reason: string | null; hidden_at: string | null };

export function mountOps(app: Hono<{ Bindings: Bindings }>) {
  // 한눈에 보기: 내 등급으로 볼 수 있는 것만 센다.
  app.get("/staff/overview", async (c) => {
    const g = await needStaff(c, "bug.read");
    if (g instanceof Response) return g;
    const db = c.env.DB;
    const rows = (await db.prepare("SELECT COALESCE(m.status, 'new') AS st, COUNT(*) AS n FROM bug_report r LEFT JOIN bug_meta m ON m.report_id = r.id GROUP BY st").all<{ st: string; n: number }>()).results;
    const out: Record<string, unknown> = { bugs: Object.fromEntries(rows.map((r) => [r.st, r.n])) };
    if (can(g.staff.role, "virtual.review")) {
      const v = await db.prepare("SELECT (SELECT COUNT(*) FROM virtual_substance) AS total, (SELECT COUNT(*) FROM virtual_hidden) AS hidden").first<{ total: number; hidden: number }>();
      out.virtual = { total: v?.total ?? 0, hidden: v?.hidden ?? 0 };
    }
    if (can(g.staff.role, "staff.manage")) {
      const now = nowIso();
      const s = await db.prepare("SELECT (SELECT COUNT(*) FROM staff WHERE status = 'active') AS active, (SELECT COUNT(*) FROM staff_invite WHERE status = 'pending' AND expires_at > ?) AS pending").bind(now).first<{ active: number; pending: number }>();
      out.staff = { active: s?.active ?? 0, pending: s?.pending ?? 0 };
    }
    return c.json(out);
  });

  // ── 등록된 가상 물질 관리 ────────────────────────────────
  app.get("/staff/virtual", async (c) => {
    const g = await needStaff(c, "virtual.review");
    if (g instanceof Response) return g;
    const q = text(c.req.query("q"), 30);
    const state = c.req.query("state") ?? "";
    const before = text(c.req.query("before"), 40);
    const wh: string[] = [];
    const args: unknown[] = [];
    if (q) { wh.push("(v.name LIKE ? ESCAPE '\\' OR v.creator LIKE ? ESCAPE '\\' OR v.formula LIKE ? ESCAPE '\\')"); args.push(...Array(3).fill(`%${likeEscape(q)}%`)); }
    if (state === "hidden") wh.push("h.key IS NOT NULL");
    if (state === "shown") wh.push("h.key IS NULL");
    if (before) { wh.push("v.created_at < ?"); args.push(before); }
    const rows = (
      await c.env.DB
        .prepare(
          `SELECT v.key, v.name, v.creator, v.formula, v.created_at, COALESCE(d.description, '') AS description, h.hidden_by, h.reason, h.hidden_at
           FROM virtual_substance v LEFT JOIN virtual_desc d ON d.key = v.key LEFT JOIN virtual_hidden h ON h.key = v.key
           ${wh.length ? "WHERE " + wh.join(" AND ") : ""} ORDER BY v.created_at DESC, v.rowid DESC LIMIT 31`,
        )
        .bind(...args)
        .all<VRow>()
    ).results;
    return c.json({
      more: rows.length > 30,
      canDelete: can(g.staff.role, "virtual.delete"),
      rows: rows.slice(0, 30).map((r) => ({ key: r.key, name: r.name, creator: r.creator, formula: r.formula, description: r.description, at: r.created_at, hidden: r.hidden_at !== null, hiddenAt: r.hidden_at ?? "", reason: r.reason ?? "" })),
    });
  });

  app.post("/staff/virtual/:key/hide", async (c) => {
    const g = await needStaff(c, "virtual.review");
    if (g instanceof Response) return g;
    const key = c.req.param("key");
    const b = (await c.req.json().catch(() => ({}))) as { reason?: unknown };
    const reason = text(b.reason, 120);
    if (reason.length < 2) return bad(c, "숨기는 이유를 적어 주세요.");
    const db = c.env.DB;
    const row = await db.prepare("SELECT name FROM virtual_substance WHERE key = ?").bind(key).first<{ name: string }>();
    if (!row) return bad(c, "등록된 가상 물질이 아니에요.", 404);
    const res = await db.prepare("INSERT OR IGNORE INTO virtual_hidden (key, hidden_by, reason, hidden_at) VALUES (?, ?, ?, ?)").bind(key, g.staff.id, reason, nowIso()).run();
    if (res.meta.changes !== 1) return bad(c, "이미 숨겨져 있어요.", 409);
    await audit(db, g.staff, "virtual.hide", `${row.name} (${key})`, reason);
    return c.json({ ok: true });
  });

  app.post("/staff/virtual/:key/restore", async (c) => {
    const g = await needStaff(c, "virtual.review");
    if (g instanceof Response) return g;
    const key = c.req.param("key");
    const db = c.env.DB;
    const row = await db.prepare("SELECT name FROM virtual_substance WHERE key = ?").bind(key).first<{ name: string }>();
    if (!row) return bad(c, "등록된 가상 물질이 아니에요.", 404);
    const res = await db.prepare("DELETE FROM virtual_hidden WHERE key = ?").bind(key).run();
    if (res.meta.changes !== 1) return bad(c, "숨겨진 상태가 아니에요.", 409);
    await audit(db, g.staff, "virtual.restore", `${row.name} (${key})`);
    return c.json({ ok: true });
  });

  // 강제 삭제 전에 영향 범위를 보여 준다(총관리자 전용).
  app.get("/staff/virtual/:key/impact", async (c) => {
    const g = await needStaff(c, "virtual.delete");
    if (g instanceof Response) return g;
    const key = c.req.param("key");
    const db = c.env.DB;
    const row = await db.prepare("SELECT name, creator, formula, created_at FROM virtual_substance WHERE key = ?").bind(key).first<{ name: string; creator: string; formula: string; created_at: string }>();
    if (!row) return bad(c, "등록된 가상 물질이 아니에요.", 404);
    const notices = await db.prepare("SELECT COUNT(*) AS n FROM virtual_notice WHERE key = ?").bind(key).first<{ n: number }>();
    const progress = await db.prepare("SELECT COUNT(*) AS n FROM user_progress WHERE data LIKE ? ESCAPE '\\'").bind(`%"v:${likeEscape(key)}"%`).first<{ n: number }>();
    return c.json({ key, name: row.name, creator: row.creator, formula: row.formula, at: row.created_at, notices: notices?.n ?? 0, players: progress?.n ?? 0 });
  });

  app.delete("/staff/virtual/:key", async (c) => {
    const g = await needStaff(c, "virtual.delete");
    if (g instanceof Response) return g;
    if (await rateLimited(c, "vdel", 30, 3600, g.who.id)) return bad(c, "삭제를 너무 많이 했어요. 잠시 뒤 다시 해 주세요.", 429);
    const key = c.req.param("key");
    const b = (await c.req.json().catch(() => ({}))) as { confirmName?: unknown };
    const db = c.env.DB;
    const row = await db.prepare("SELECT name, creator, formula FROM virtual_substance WHERE key = ?").bind(key).first<{ name: string; creator: string; formula: string }>();
    if (!row) return bad(c, "등록된 가상 물질이 아니에요.", 404);
    if (typeof b.confirmName !== "string" || b.confirmName.trim() !== row.name) return bad(c, "확인용 이름이 맞지 않아요. 삭제할 물질의 이름을 그대로 적어 주세요.", 409);
    await db.batch([
      db.prepare("DELETE FROM virtual_substance WHERE key = ?").bind(key),
      db.prepare("DELETE FROM virtual_desc WHERE key = ?").bind(key),
      db.prepare("DELETE FROM virtual_hidden WHERE key = ?").bind(key),
      db.prepare("DELETE FROM virtual_notice WHERE key = ?").bind(key),
      db.prepare("DELETE FROM review_ack WHERE kind = 'virtual' AND ref = ?").bind(key),
    ]);
    await audit(db, g.staff, "virtual.delete", `${row.name} (${key})`, `${row.formula}, 만든 사람 ${row.creator}`);
    return c.json({ ok: true });
  });

  // ── 운영 검토 목록: 예전에 올라온 이름·닉네임 가운데 지금 규칙에 걸리는 것(지우지 않고 목록에만 올린다) ──
  app.get("/staff/review", async (c) => {
    const g = await needStaff(c, "virtual.review");
    if (g instanceof Response) return g;
    const db = c.env.DB;
    const acked = new Set((await db.prepare("SELECT kind, ref FROM review_ack").all<{ kind: string; ref: string }>()).results.map((r) => `${r.kind}:${r.ref}`));
    const showAcked = c.req.query("acked") === "1";
    const items: { kind: "virtual" | "player"; ref: string; label: string; why: string[]; at: string; acked: boolean; hidden?: boolean; formula?: string; creator?: string }[] = [];
    const vs = (await db.prepare("SELECT v.key, v.name, v.creator, v.formula, v.created_at, COALESCE(d.description, '') AS description, (h.key IS NOT NULL) AS hidden FROM virtual_substance v LEFT JOIN virtual_desc d ON d.key = v.key LEFT JOIN virtual_hidden h ON h.key = v.key ORDER BY v.created_at DESC LIMIT 5000").all<{ key: string; name: string; creator: string; formula: string; created_at: string; description: string; hidden: number }>()).results;
    for (const v of vs) {
      const why = [suspectCode("substance", v.name), suspectCode("creator", v.creator), v.description ? suspectCode("description", v.description) : null].filter((x): x is string => !!x);
      if (!why.length) continue;
      const a = acked.has(`virtual:${v.key}`);
      if (a && !showAcked) continue;
      items.push({ kind: "virtual", ref: v.key, label: v.name, why: [...new Set(why)].map((w) => CODE_LABEL[w] ?? w), at: v.created_at, acked: a, hidden: !!v.hidden, formula: v.formula, creator: v.creator });
    }
    const ps = (await db.prepare("SELECT player_id, nickname, review, created_at FROM player WHERE review != '' ORDER BY created_at DESC LIMIT 2000").all<{ player_id: string; nickname: string; review: string; created_at: string }>()).results;
    for (const p of ps) {
      const a = acked.has(`player:${p.player_id}`);
      if (a && !showAcked) continue;
      items.push({ kind: "player", ref: p.player_id, label: p.nickname, why: [CODE_LABEL[p.review] ?? p.review], at: p.created_at, acked: a });
    }
    items.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
    return c.json({ rows: items.slice(0, 200), total: items.length });
  });

  app.post("/staff/review/ack", async (c) => {
    const g = await needStaff(c, "virtual.review");
    if (g instanceof Response) return g;
    const b = (await c.req.json().catch(() => ({}))) as { kind?: unknown; ref?: unknown; undo?: unknown };
    const kind = b.kind === "virtual" || b.kind === "player" ? b.kind : "";
    const ref = text(b.ref, 120);
    if (!kind || !ref) return bad(c, "항목을 찾을 수 없어요.");
    const db = c.env.DB;
    if (b.undo === true) await db.prepare("DELETE FROM review_ack WHERE kind = ? AND ref = ?").bind(kind, ref).run();
    else await db.prepare("INSERT OR REPLACE INTO review_ack (kind, ref, acked_by, acked_at) VALUES (?, ?, ?, ?)").bind(kind, ref, g.staff.id, nowIso()).run();
    await audit(db, g.staff, b.undo === true ? "review.unack" : "review.ack", `${kind === "virtual" ? "가상 물질" : "플레이어"} ${ref}`);
    return c.json({ ok: true });
  });

  // ── 플레이어 조회: 검색해야 결과가 나오고, 상세는 사유나 제보 번호가 있어야 열리며, 연 기록이 남는다 ──
  app.get("/staff/players", async (c) => {
    const g = await needStaff(c, "player.search");
    if (g instanceof Response) return g;
    if (await rateLimited(c, "psearch", 120, 600, g.who.id)) return bad(c, "검색을 너무 많이 했어요. 잠시 뒤 다시 해 주세요.", 429);
    const q = text(c.req.query("q"), 30).normalize("NFC");
    if (q.length === 1) return c.json({ rows: [], need: "닉네임이나 플레이어 ID를 두 글자 이상 적어서 검색해 주세요." });
    const off = Math.max(0, Math.min(100000, Math.floor(Number(c.req.query("off")) || 0)));
    const sort = c.req.query("sort") === "joined" ? "p.created_at DESC" : c.req.query("sort") === "name" ? "p.nickname COLLATE NOCASE" : "p.last_seen DESC";
    const onlyReview = c.req.query("review") === "1" ? " AND p.review != '' AND a.ref IS NULL" : "";
    const id = q.toUpperCase().replace(/\s+/g, "");
    const rows = (
      await c.env.DB
        .prepare(
          `SELECT p.player_id, p.nickname, p.review, p.created_at, p.last_seen, (a.ref IS NOT NULL) AS acked, (SELECT 1 FROM player_sanction s WHERE s.user_id = p.user_id AND s.kind = 'limit' AND s.revoked = 0 AND s.until > ? LIMIT 1) AS lim, (SELECT 1 FROM player_gone g WHERE g.user_id = p.user_id) AS gone FROM player p LEFT JOIN review_ack a ON a.kind = 'player' AND a.ref = p.player_id
           WHERE (? = '' OR p.nickname LIKE ? ESCAPE '\\' OR p.player_id = ? OR p.player_id LIKE ? ESCAPE '\\')${onlyReview} ORDER BY ${sort} LIMIT 21 OFFSET ?`,
        )
        .bind(nowIso(), q, `%${likeEscape(q)}%`, id, `${likeEscape(id)}%`, off)
        .all<{ player_id: string; nickname: string; review: string; created_at: string; last_seen: string; acked: number; lim: number | null; gone: number | null }>()
    ).results;
    return c.json({
      more: rows.length > 20,
      rows: rows.slice(0, 20).map((r) => ({ playerId: r.player_id, nickname: r.nickname || "(닉네임 없음)", status: r.gone ? "삭제됨" : r.lim ? "이용 제한 중" : r.review && !r.acked ? "닉네임 검토 필요" : "정상", joinedAt: r.created_at, lastSeen: r.last_seen })),
    });
  });

  app.post("/staff/players/:pid/open", async (c) => {
    const g = await needStaff(c, "player.search");
    if (g instanceof Response) return g;
    if (await rateLimited(c, "popen", 60, 600, g.who.id)) return bad(c, "너무 많이 열었어요. 잠시 뒤 다시 해 주세요.", 429);
    const pid = c.req.param("pid").toUpperCase();
    const b = (await c.req.json().catch(() => ({}))) as { reason?: unknown; bug?: unknown };
    const reason = text(b.reason, 200);
    const bugNo = Number(b.bug);
    const hasBug = b.bug !== undefined && b.bug !== "" && b.bug !== null;
    if (!hasBug && reason.length < 5) return bad(c, "플레이어 정보를 여는 이유를 5자 이상 적거나, 관련 제보 번호를 넣어 주세요.");
    const db = c.env.DB;
    const p = await db.prepare("SELECT user_id, player_id, nickname, review, created_at, last_seen FROM player WHERE player_id = ?").bind(pid).first<{ user_id: string; player_id: string; nickname: string; review: string; created_at: string; last_seen: string }>();
    if (!p) return bad(c, "플레이어를 찾을 수 없어요.", 404);
    let why = reason;
    if (hasBug) {
      if (!Number.isInteger(bugNo) || bugNo < 1) return bad(c, "제보 번호를 확인해 주세요.");
      const m = await db.prepare("SELECT 1 AS x FROM bug_meta WHERE report_id = ? AND user_id = ?").bind(bugNo, p.user_id).first();
      if (!m) return bad(c, "이 플레이어가 낸 제보가 아니에요. 번호를 확인하거나 이유를 적어 주세요.", 409);
      why = `제보 #${bugNo}${reason ? ` · ${reason}` : ""}`;
    }
    await audit(db, g.staff, "player.view", p.player_id, why);
    const reports = (await db.prepare("SELECT report_id FROM bug_meta WHERE user_id = ? ORDER BY report_id DESC LIMIT 50").bind(p.user_id).all<{ report_id: number }>()).results;
    const v = await db.prepare("SELECT COUNT(*) AS n FROM virtual_substance WHERE user_id = ?").bind(p.user_id).first<{ n: number }>();
    const acked = await db.prepare("SELECT 1 AS x FROM review_ack WHERE kind = 'player' AND ref = ?").bind(p.player_id).first();
    return c.json({
      playerId: p.player_id,
      nickname: p.nickname || "(닉네임 없음)",
      status: p.review && !acked ? "닉네임 검토 필요" : "정상",
      joinedAt: p.created_at,
      lastSeen: p.last_seen,
      virtualCount: v?.n ?? 0,
      reportIds: reports.map((r) => r.report_id),
    });
  });

  // ── 개발 도구 ───────────────────────────────────────────
  // 도구를 열 때 서버가 내 등급을 다시 확인한다(화면의 버튼이 보인다고 열리지는 않는다).
  app.post("/staff/tools/open", async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { tool?: unknown };
    const perm = typeof b.tool === "string" && Object.hasOwn(TOOLS, b.tool) ? TOOLS[b.tool] : null;
    if (!perm) {
      if (!(await whoami(c))) return needLogin(c);
      return bad(c, "도구를 찾을 수 없어요.", 404);
    }
    const g = await needStaff(c, perm);
    if (g instanceof Response) return g;
    return c.json({ ok: true });
  });

  // 대량 등록 미리보기: 줄마다 검사하고, 한 줄이라도 안 맞으면 전부 중단한다. 어디에도 저장하지 않는다.
  app.post("/staff/tools/bulk-preview", async (c) => {
    const g = await needStaff(c, "tools.bulk");
    if (g instanceof Response) return g;
    if (await rateLimited(c, "bulk", 30, 600, g.who.id)) return bad(c, "너무 자주 검사했어요. 잠시 뒤 다시 해 주세요.", 429);
    const b = (await c.req.json().catch(() => ({}))) as { rows?: unknown };
    if (!Array.isArray(b.rows) || !b.rows.length) return bad(c, "검사할 줄이 없어요. 줄마다 '이름, 화학식, 설명'을 적어 주세요.");
    if (b.rows.length > BULK_MAX) return bad(c, `한 번에 ${BULK_MAX}줄까지 검사할 수 있어요.`);
    const db = c.env.DB;
    const names = new Set((await db.prepare("SELECT name FROM virtual_substance").all<{ name: string }>()).results.map((r) => r.name.toLowerCase()));
    const seenKey = new Map<string, number>();
    const seenName = new Map<string, number>();
    const failures: { line: number; field: string; message: string }[] = [];
    const ok: { line: number; name: string; formula: string; key: string }[] = [];
    const fail = (line: number, field: string, message: string) => { if (failures.length < 100) failures.push({ line, field, message }); };
    for (let i = 0; i < b.rows.length; i++) {
      const line = i + 1;
      const r = (b.rows[i] ?? {}) as Record<string, unknown>;
      const nv = checkText("catalog", r.name);
      if (!nv.ok) { fail(line, "이름", nv.message); continue; }
      const dv = checkText("description", r.description ?? "");
      if (!dv.ok) { fail(line, "설명", dv.message); continue; }
      const f = typeof r.formula === "string" ? parseFormula(r.formula) : "화학식을 적어 주세요.";
      if (typeof f === "string") { fail(line, "화학식", f); continue; }
      const key = compKey(f);
      if (!KEY.test(key)) { fail(line, "화학식", "원자 구성을 읽을 수 없어요."); continue; }
      if (Object.values(f).reduce((x, y) => x + y, 0) < 2) { fail(line, "화학식", "원자가 두 개 이상이어야 해요."); continue; }
      if (await isRealKey(db, key)) { fail(line, "화학식", "이미 실제 물질로 들어 있는 원자 구성이에요."); continue; }
      const nl = nv.text.toLowerCase();
      if (names.has(nl)) { fail(line, "이름", "이미 등록된 가상 물질 이름이에요."); continue; }
      const dupKey = seenKey.get(key);
      if (dupKey) { fail(line, "화학식", `${dupKey}번째 줄과 원자 구성이 같아요.`); continue; }
      const dupName = seenName.get(nl);
      if (dupName) { fail(line, "이름", `${dupName}번째 줄과 이름이 같아요.`); continue; }
      seenKey.set(key, line);
      seenName.set(nl, line);
      ok.push({ line, name: nv.text, formula: String(r.formula).trim().slice(0, 60), key });
    }
    const passed = failures.length === 0;
    await audit(db, g.staff, "tools.bulk.preview", `${b.rows.length}줄`, passed ? "모두 통과(저장 안 함)" : `중단: 안 맞는 줄 ${failures.length}개 이상`);
    return c.json({ ok: passed, total: b.rows.length, aborted: !passed, failures, rows: passed ? ok : [] });
  });

  // ── 미등록 가상 물질: 플레이어 도감에서 모인 구성(등록하지 않은 것 포함) ──
  app.get("/staff/virtual/seen", async (c) => {
    const g = await needStaff(c, "virtual.review");
    if (g instanceof Response) return g;
    const off = Math.max(0, Number(c.req.query("offset")) || 0);
    const rows = (await c.env.DB.prepare("SELECT s.key, s.n, s.first_at, s.last_at, (v.key IS NOT NULL) AS registered FROM virtual_seen s LEFT JOIN virtual_substance v ON v.key = s.key ORDER BY s.last_at DESC LIMIT 1000 OFFSET ?").bind(off).all<{ key: string; n: number; first_at: string; last_at: string; registered: number }>()).results;
    const tot = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM virtual_seen").first<{ n: number }>();
    return c.json({ rows, total: tot?.n ?? 0 });
  });

  // 로그인한 사람들의 진행 기록에서 가상 물질 구성을 한꺼번에 모은다(예전에 발견한 것까지).
  app.post("/staff/virtual/collect", async (c) => {
    const g = await needStaff(c, "virtual.review");
    if (g instanceof Response) return g;
    const db = c.env.DB;
    const keys = new Set<string>();
    let off = 0;
    for (;;) {
      const part = (await db.prepare("SELECT data FROM user_progress LIMIT 50 OFFSET ?").bind(off).all<{ data: string }>()).results;
      if (!part.length) break;
      for (const r of part) {
        try {
          const d = JSON.parse(r.data) as { discovered?: unknown };
          if (Array.isArray(d.discovered)) for (const id of d.discovered) if (typeof id === "string" && id.startsWith("v:") && KEY.test(id.slice(2))) keys.add(id.slice(2));
        } catch { /* 깨진 기록은 건너뜀 */ }
      }
      off += 50;
      if (off > 5000) break;
    }
    const all = [...keys];
    for (let i = 0; i < all.length; i += 90) await db.batch(all.slice(i, i + 90).map((k) => db.prepare("INSERT INTO virtual_seen (key) VALUES (?) ON CONFLICT(key) DO NOTHING").bind(k)));
    await audit(db, g.staff, "virtual.collect", "진행 기록에서 수집", `${all.length}개 구성`);
    return c.json({ ok: true, found: all.length });
  });

  // 등록된 가상 물질 전체(재검사용): 이름·구성 키만.
  app.get("/staff/virtual/keys", async (c) => {
    const g = await needStaff(c, "virtual.review");
    if (g instanceof Response) return g;
    const rows = (await c.env.DB.prepare("SELECT key, name FROM virtual_substance LIMIT 20000").all<{ key: string; name: string }>()).results;
    return c.json({ rows });
  });

  // 재검사에서 통과하지 못한 가상 물질 정리: 등록은 해제하고 등록자에게 알림을 남기고, 수집 목록에서도 뺀다.
  app.post("/staff/virtual/purge", async (c) => {
    const g = await needStaff(c, "virtual.delete");
    if (g instanceof Response) return g;
    if (await rateLimited(c, "vpurge", 20, 3600, g.who.id)) return bad(c, "너무 많이 했어요. 잠시 뒤 다시 해 주세요.", 429);
    const b = (await c.req.json().catch(() => ({}))) as { keys?: unknown };
    if (!Array.isArray(b.keys)) return bad(c, "정리할 구성이 없어요.", 400);
    const keys = [...new Set(b.keys.filter((k): k is string => typeof k === "string" && KEY.test(k)))].slice(0, BULK_MAX);
    const db = c.env.DB;
    let registered = 0;
    for (let i = 0; i < keys.length; i += 90) {
      const part = keys.slice(i, i + 90);
      const marks = part.map(() => "?").join(",");
      const have = (await db.prepare(`SELECT COUNT(*) AS n FROM virtual_substance WHERE key IN (${marks})`).bind(...part).first<{ n: number }>())?.n ?? 0;
      registered += have;
      await db.batch([
        db.prepare(`INSERT OR IGNORE INTO virtual_notice (user_id, key, name, creator, formula) SELECT user_id, key, name, creator, formula FROM virtual_substance WHERE key IN (${marks})`).bind(...part),
        db.prepare(`DELETE FROM virtual_substance WHERE key IN (${marks})`).bind(...part),
        db.prepare(`DELETE FROM virtual_desc WHERE key IN (${marks})`).bind(...part),
        db.prepare(`DELETE FROM virtual_hidden WHERE key IN (${marks})`).bind(...part),
        db.prepare(`DELETE FROM virtual_seen WHERE key IN (${marks})`).bind(...part),
      ]);
    }
    await audit(db, g.staff, "virtual.purge", `${keys.length}개 구성`, `등록 해제 ${registered}건, 규칙 재검사 탈락`);
    return c.json({ ok: true, removed: keys.length, registered });
  });
}
