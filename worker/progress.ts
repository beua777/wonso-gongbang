// 로그인한 사람의 진행 상황(해금한 원소, 완료한 과제, 도감, 힌트)을 계정에 저장한다. 같은 계정으로 로그인한 다른 기기도 같은 한 줄을 읽는다.
// 기기마다 따로 진행해도 하나로 합쳐지게 서버는 받은 기록을 저장된 기록에 '더하기만' 한다(src/game/progress.ts 의 unionProgress).
// 지우는 길은 '새 게임'(/progress/reset) 하나뿐이고, 그때 epoch 가 1 올라 이전 epoch 로 온 기록은 버린다.
import type { Context, Hono } from "hono";
import { type Bindings, bad, rateLimited } from "./lib";
import { whoami } from "./virtual";
import { type Progress, emptyProgress, fingerprint, parseProgress, unionProgress } from "../src/game/progress";

type Ctx = Context<{ Bindings: Bindings }>;
type Stored = { progress: Progress; rev: number };

const MAX_BODY = 1_500_000;
const MAX_DATA = 1_900_000;
const TRIES = 6;

const needLogin = (c: Ctx) => c.json({ error: "로그인이 필요해요. 다시 로그인해 주세요." }, 401);
const tooBig = (c: Ctx) => c.json({ error: "저장할 진행 상황이 너무 커서 계정에 저장하지 못했어요." }, 413);
const busy = (c: Ctx) => c.json({ error: "잠시 뒤 다시 시도해 주세요." }, 409);

async function read(db: D1Database, uid: string): Promise<Stored | null> {
  const row = await db.prepare("SELECT epoch, rev, data FROM user_progress WHERE user_id = ?").bind(uid).first<{ epoch: number; rev: number; data: string }>();
  if (!row) return null;
  let progress: Progress | null = null;
  try {
    progress = parseProgress({ ...JSON.parse(row.data), epoch: row.epoch });
  } catch {
    progress = null;
  }
  return { progress: progress ?? emptyProgress(row.epoch), rev: row.rev };
}

/** prev 가 null 이면 새로 넣고, 아니면 읽었을 때의 rev 가 그대로일 때만 바꾼다. 그 사이 다른 요청이 썼으면 false. */
async function write(db: D1Database, uid: string, p: Progress, prev: Stored | null): Promise<boolean | "big"> {
  const { epoch, ...rest } = p;
  const data = JSON.stringify(rest);
  if (data.length > MAX_DATA) return "big";
  const r = prev
    ? await db
        .prepare("UPDATE user_progress SET epoch = ?, data = ?, rev = rev + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE user_id = ? AND rev = ?")
        .bind(epoch, data, uid, prev.rev)
        .run()
    : await db.prepare("INSERT OR IGNORE INTO user_progress (user_id, epoch, rev, data) VALUES (?, ?, 1, ?)").bind(uid, epoch, data).run();
  return r.meta.changes === 1;
}

export function mountProgress(app: Hono<{ Bindings: Bindings }>) {
  app.get("/progress", async (c) => {
    const me = await whoami(c);
    if (!me) return needLogin(c);
    if (await rateLimited(c, "progress-get", 120, 600, me.id)) return bad(c, "요청이 너무 많아요. 잠시 뒤에 다시 해 주세요.", 429);
    const cur = await read(c.env.DB, me.id);
    return c.json({ progress: cur?.progress ?? null });
  });

  app.put("/progress", async (c) => {
    const me = await whoami(c);
    if (!me) return needLogin(c);
    if (await rateLimited(c, "progress-put", 150, 600, me.id)) return bad(c, "요청이 너무 많아요. 잠시 뒤에 다시 해 주세요.", 429);
    if (Number(c.req.header("content-length") ?? 0) > MAX_BODY) return tooBig(c);
    const text = await c.req.text();
    if (text.length > MAX_BODY) return tooBig(c);
    let body: { progress?: unknown } | null = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    const incoming = parseProgress(body?.progress);
    if (!incoming) return bad(c, "저장할 진행 상황의 모양이 맞지 않아요.");

    for (let i = 0; i < TRIES; i++) {
      const cur = await read(c.env.DB, me.id);
      if (cur && incoming.epoch < cur.progress.epoch) return c.json({ progress: cur.progress });
      // 새 게임 횟수(epoch)는 /progress/reset 에서만 올린다. 저장된 것보다 큰 값이 와도 올리지 않는다.
      const next = cur ? unionProgress(cur.progress, { ...incoming, epoch: cur.progress.epoch }) : incoming;
      if (cur && fingerprint(next) === fingerprint(cur.progress)) return c.json({ progress: cur.progress });
      const done = await write(c.env.DB, me.id, next, cur);
      if (done === "big") return tooBig(c);
      if (done) return c.json({ progress: next });
    }
    return busy(c);
  });

  app.post("/progress/reset", async (c) => {
    const me = await whoami(c);
    if (!me) return needLogin(c);
    if (await rateLimited(c, "progress-reset", 20, 600, me.id)) return bad(c, "요청이 너무 많아요. 잠시 뒤에 다시 해 주세요.", 429);
    for (let i = 0; i < TRIES; i++) {
      const cur = await read(c.env.DB, me.id);
      const next = emptyProgress((cur?.progress.epoch ?? 0) + 1);
      if ((await write(c.env.DB, me.id, next, cur)) === true) return c.json({ progress: next });
    }
    return busy(c);
  });
}
