import { useCallback, useEffect, useState } from "react";
import { START_ELEMENTS, type Substance, hill } from "./chem";
import { QUESTS, type Quest, questNeeds } from "./data";
import { type Outcome, countsOfKey, getSubstance, realOfKey, recheckVirtual, virtualOf } from "./engine";
import { useExtraReady } from "./extra";
import { HINT_STEPS } from "./hint";
import { type Tutorial, bookmarkIds } from "./progress";
import { useProgressSync } from "./sync";

/** 도감의 가상 물질이 실제 물질로 확인되어 바뀐 기록. 알림 목록에 보이고, 사람이 '확인'하면 지운다. */
export type Note = { key: string; formula: string; realId: string; at: string };

export type Save = {
  unlocked: string[];
  completed: string[];
  discovered: string[];
  virtuals: Record<string, Substance>;
  seen: string[];
  notes: Note[];
  /** 도전과제마다 지금까지 펼친 힌트 단계 수(과제 id → 0~HINT_STEPS) */
  hints: Record<string, number>;
  /** 계정에서 '새 게임'을 한 횟수(서버가 정한 값을 따라간다). 로그인하지 않은 브라우저는 0 */
  epoch?: number;
  /** 도감에서 실제 물질로 바뀌어 더는 쓰지 않는 가상 물질 번호(다른 기기의 옛 기록이 되살리지 못하게) */
  dropped?: string[];
  /** 가상 물질 현실성 검사를 마지막으로 다시 돌린 규칙 버전(바뀌면 도감의 가상 물질을 한 번 더 검사한다) */
  vchk?: string;
  /** 책갈피: 물질 번호 → 바꾼 시각(양수 저장, 음수 뺌). 옛 저장값에는 없다 */
  bm?: Record<string, number>;
  /** 첫 실행 튜토리얼 진행. 옛 저장값에는 없다(없으면 처음 온 사람으로 본다) */
  tut?: Tutorial | null;
};

export type Events = {
  newSubs: Substance[];
  doneQuests: Quest[];
  unlocked: string[];
  revealed: Quest[];
};

const KEY = "wonso-gongbang:v1";
const fresh = (): Save => ({ unlocked: [...START_ELEMENTS], completed: [], discovered: [], virtuals: {}, seen: [], notes: [], hints: {}, epoch: 0, dropped: [], bm: {}, tut: null });

function load(): Save {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (raw && Array.isArray(raw.unlocked)) {
      const hints = raw.hints && typeof raw.hints === "object" && !Array.isArray(raw.hints) ? raw.hints : {};
      const epoch = Number.isInteger(raw.epoch) && raw.epoch >= 0 ? raw.epoch : 0;
      const bm = raw.bm && typeof raw.bm === "object" && !Array.isArray(raw.bm) ? raw.bm : {};
      const tut = raw.tut && typeof raw.tut === "object" && Number.isFinite(raw.tut.t) ? raw.tut : null;
      return { ...fresh(), ...raw, notes: Array.isArray(raw.notes) ? raw.notes : [], hints, epoch, dropped: Array.isArray(raw.dropped) ? raw.dropped : [], bm, tut };
    }
  } catch {
    /* 저장값이 깨졌으면 새 게임으로 시작 */
  }
  return fresh();
}

/**
 * 도감의 가상 물질 가운데 지금은 실제 물질로 알려진 것을 실제 물질로 바꾸고(이미 도감에 있으면 가상 물질만 지운다),
 * 바뀐 것마다 알림 기록을 남긴다. 바꿀 게 없으면 null.
 */
export function convertReal(save: Save): Save | null {
  let next: Save | null = null;
  for (const id of save.discovered) {
    if (!id.startsWith("v:")) continue;
    const key = id.slice(2);
    const real = realOfKey(key);
    if (!real) continue;
    next ??= { ...save, discovered: [...save.discovered], virtuals: { ...save.virtuals }, notes: [...save.notes], dropped: [...(save.dropped ?? [])] };
    next.discovered.splice(next.discovered.indexOf(id), 1, ...(next.discovered.includes(real.s.id) ? [] : [real.s.id]));
    next.dropped?.push(id);
    delete next.virtuals[id];
    next.notes.push({ key, formula: save.virtuals[id]?.formula ?? hill(countsOfKey(key)), realId: real.s.id, at: new Date().toISOString() });
  }
  return next;
}

export const VCHK = "2.6.1";

/**
 * 도감의 가상 물질을 지금 규칙으로 다시 검사해, 통과하지 못하는 것은 도감에서 없애고 알림 기록을 남긴다.
 * 규칙 버전(VCHK)별로 한 번만 돌고, 바꿀 게 없어도 검사했다는 표시는 남긴다.
 */
export function purgeImplausible(save: Save): Save | null {
  if (save.vchk === VCHK) return null;
  const next: Save = { ...save, discovered: [...save.discovered], virtuals: { ...save.virtuals }, notes: [...save.notes], dropped: [...(save.dropped ?? [])], vchk: VCHK };
  for (const id of save.discovered) {
    if (!id.startsWith("v:")) continue;
    const key = id.slice(2);
    if (realOfKey(key)) continue;
    const c = countsOfKey(key);
    if (recheckVirtual(c) === null) {
      // 통과한 것은 지금 규칙으로 구조(2D 좌표)를 다시 만들어 바꿔 둔다. 이름·등록 정보는 그대로 둔다.
      const old = save.virtuals[id];
      const fresh = virtualOf(c);
      if (old && typeof fresh !== "string") next.virtuals[id] = { ...old, model: fresh.model, assess: fresh.assess, blurb: fresh.blurb ?? old.blurb, ionic: fresh.ionic };
      continue;
    }
    next.discovered.splice(next.discovered.indexOf(id), 1);
    next.dropped?.push(id);
    delete next.virtuals[id];
    next.notes.push({ key, formula: save.virtuals[id]?.formula ?? hill(c), realId: "", at: new Date().toISOString() });
  }
  return next;
}

export const isRevealed = (q: Quest, unlocked: string[]) => questNeeds(q).every((e) => unlocked.includes(e));

/** 지금 책갈피에 담긴 물질 번호들 */
export const bookmarksOf = (s: Save) => bookmarkIds(s.bm ?? {});

const GAVE_UP = new Set<string>();

/**
 * 다른 기기에서 가져온 가상 물질은 번호(원자 구성)만 오고 구조 그림이 없다. 구조는 원자 구성에서 다시 만들 수 있어서,
 * 화면이 멈추지 않게 하나씩 쉬어 가며 이 기기 저장값에 채운다(한 번 채우면 다시 만들지 않는다).
 */
function useRebuildVirtuals(save: Save, setSave: (f: (s: Save) => Save) => void) {
  const ready = useExtraReady();
  useEffect(() => {
    if (!ready) return;
    const todo = save.discovered.filter((id) => id.startsWith("v:") && !save.virtuals[id] && !GAVE_UP.has(id) && !getSubstance(id, save.virtuals));
    if (!todo.length) return;
    let dead = false;
    let found: Record<string, Substance> = {};
    const flush = () => {
      const add = found;
      found = {};
      if (Object.keys(add).length)
        setSave((s) => {
          const fit = Object.keys(add).filter((id) => !s.virtuals[id] && s.discovered.includes(id));
          return fit.length ? { ...s, virtuals: { ...s.virtuals, ...Object.fromEntries(fit.map((id) => [id, add[id]])) } } : s;
        });
    };
    void (async () => {
      let last = Date.now();
      for (const id of todo) {
        await new Promise((r) => setTimeout(r, 0));
        if (dead) return;
        const v = virtualOf(countsOfKey(id.slice(2)));
        if (typeof v === "string") GAVE_UP.add(id);
        else found[id] = v;
        if (Date.now() - last > 250) {
          flush();
          last = Date.now();
        }
      }
      flush();
    })();
    return () => {
      dead = true;
      flush();
    };
  }, [ready, save.discovered]);
}

export function useGame() {
  const [save, setSave] = useState<Save>(load);
  useProgressSync(save, setSave);
  useRebuildVirtuals(save, setSave);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(save));
    } catch {
      /* 저장 공간이 없으면 이번 탭에서만 유지 */
    }
  }, [save]);

  const apply = useCallback(
    (o: Outcome): Events => {
      const ev: Events = { newSubs: [], doneQuests: [], unlocked: [], revealed: [] };
      if (o.type === "fail") return ev;
      const next: Save = { ...save, discovered: [...save.discovered], virtuals: { ...save.virtuals }, unlocked: [...save.unlocked], completed: [...save.completed], seen: [...save.seen] };
      const subs = o.type === "real" ? o.products : [o.substance];
      for (const s of subs) {
        if (next.discovered.includes(s.id)) continue;
        next.discovered.push(s.id);
        if (s.kind === "virtual") {
          const { shared, ...own } = s;
          next.virtuals[s.id] = shared ? { ...own, name: "" } : s; // 서버에 등록된 이름은 내 저장값에 복사하지 않는다
        }
        ev.newSubs.push(s);
      }
      const before = QUESTS.filter((q) => isRevealed(q, save.unlocked));
      for (const q of QUESTS) {
        if (next.completed.includes(q.id) || !isRevealed(q, next.unlocked)) continue;
        if (!next.discovered.includes(q.target)) continue;
        next.completed.push(q.id);
        ev.doneQuests.push(q);
        if (!next.unlocked.includes(q.reward)) {
          next.unlocked.push(q.reward);
          ev.unlocked.push(q.reward);
        }
      }
      ev.revealed = QUESTS.filter((q) => isRevealed(q, next.unlocked) && !before.includes(q));
      setSave(next);
      return ev;
    },
    [save],
  );

  const markSeen = useCallback((k: string) => setSave((s) => (s.seen.includes(k) ? s : { ...s, seen: [...s.seen, k] })), []);
  const reset = useCallback((epoch?: number) => setSave((s) => ({ ...fresh(), epoch: epoch ?? s.epoch ?? 0, tut: s.tut ?? null })), []);
  /** 책갈피 켜고 끄기. 끈 기록은 음수로 남겨 두 기기에서 다시 살아나지 않게 한다. */
  const toggleBookmark = useCallback(
    (id: string) =>
      setSave((s) => {
        const bm = { ...(s.bm ?? {}) };
        const on = (bm[id] ?? 0) > 0;
        const prev = Math.abs(bm[id] ?? 0);
        const t = Math.max(Date.now(), prev + 1);
        bm[id] = on ? -t : t;
        return { ...s, bm };
      }),
    [],
  );
  const setTutorial = useCallback((p: { step: number; done: boolean }) => setSave((s) => ({ ...s, tut: { step: p.step, done: p.done, t: Math.max(Date.now(), (s.tut?.t ?? 0) + 1) } })), []);
  const convert = useCallback(() => setSave((s) => { const a = convertReal(s) ?? s; return purgeImplausible(a) ?? a; }), []);
  const clearNotes = useCallback(() => setSave((s) => (s.notes.length ? { ...s, notes: [] } : s)), []);
  const showHint = useCallback(
    (id: string) =>
      setSave((s) => {
        const n = Number(s.hints[id]) || 0;
        return n >= HINT_STEPS ? s : { ...s, hints: { ...s.hints, [id]: n + 1 } };
      }),
    [],
  );
  return { save, apply, markSeen, reset, convert, clearNotes, showHint, toggleBookmark, setTutorial };
}
