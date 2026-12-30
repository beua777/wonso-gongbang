import { Ranking } from "../components/Ranking";
import { useRankReport } from "../game/rank";
import { useReportVirtuals } from "../game/seen";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parseFormula } from "../game/formula";
import { substanceList } from "../game/data";
import { ELEMENTS, EL, type Substance, composition, euro, hill } from "../game/chem";
import { combine, displayName, getSubstance, totalOf, type Item, type Outcome } from "../game/engine";
import { ensureExtra, lookupFound, useExtraReady } from "../game/extra";
import { currentUser, initAccount, signOut, useAccount } from "../game/account";
import { useDevMode } from "../game/devmode";
import { useMe } from "../game/me";
import { usePrefs } from "../game/prefs";
import { playSfx } from "../game/sound";
import { progressOf } from "../game/achievements";
import { levelOf, xpOf } from "../game/level";
import { dismissNotes, serverNotes, startShared, useSharedVersion } from "../game/shared";
import { hasLinkedAccount, onRestored, resetAccountProgress } from "../game/sync";
import { type Events, VCHK, useGame } from "../game/store";
import { type BenchHandle, Workbench } from "../components/Workbench";
import { Detail, ElementCard, Help, Inventory, Modal, PeriodicTable, QuestPanel } from "../components/Panels";
import { type Result } from "../components/Bench";
import { Stage } from "../components/Stage";
import { AccountBar, AuthDialog, SyncBadge } from "../components/Account";
import { MenuButton, type MenuItem } from "../components/Menu";
import { Settings } from "../components/Settings";
import { Codex, type CodexTab } from "../components/Codex";
import { AchievementCenter } from "../components/Achievements";
import { ResultModal } from "../components/ResultModal";
import { Coach, Intro, TUTORIAL_STEPS } from "../components/Tutorial";
import { SharedList } from "../components/Shared";
import { NoticeList, noticeItems } from "../components/Notice";
import { UpdateList } from "../components/Updates";
import { BugReport } from "../components/BugReport";
import { IS_TEST, usePending } from "../game/updates";

type MTab = "bench" | "inv" | "quest";
type Made = [string, number][];
type StageState = { outcome: Outcome; events: Events; notices: boolean; result: Result; bench?: { gid: number; made: Made } };
const madeOf = (o: Outcome): Made | null =>
  o.type === "real" ? o.recipe.products.map((p) => [p.id, p.qty]) : o.type === "virtual" ? [[o.substance.id, 1]] : null;

const EN_NAME = /영어 이름: ([^.]+)\./;
const nameKeys = (x: Substance) => {
  const en = x.blurb ? EN_NAME.exec(x.blurb)?.[1] : undefined;
  return en ? [x.name.toLowerCase(), en.toLowerCase()] : [x.name.toLowerCase()];
};
/** 개발자 모드에서 이름으로 찾기: 한국어 이름과 영어 이름 둘 다, 정확히 같은 것을 먼저 */
function findByName(q: string): Substance | undefined {
  const all = substanceList().filter((x) => x.kind !== "element");
  return all.find((x) => nameKeys(x).includes(q)) ?? (q.length >= 2 ? all.find((x) => nameKeys(x).some((k) => k.includes(q))) : undefined);
}

export default function Home() {
  const { save: realSave, apply, markSeen, reset, convert, clearNotes, showHint, toggleBookmark, setTutorial } = useGame();
  const { dev, allowed, toggle } = useDevMode();
  const prefs = usePrefs();
  const { me } = useMe();
  const [groupsNow, setGroupsNow] = useState<Record<string, number>[]>([]);
  const [keep, setKeep] = useState<{ gid: number; made: Made } | null>(null);
  const [cdxTab, setCdxTab] = useState<CodexTab>("all");
  const [lvl, setLvl] = useState(() => levelOf(0));
  const lvRef = useRef<number | null>(null);
  const [gained, setGained] = useState<string[]>([]);
  const [fText, setFText] = useState("");
  const [fErr, setFErr] = useState("");
  const save = useMemo(() => (dev ? { ...realSave, unlocked: ELEMENTS.map((e) => e.sym) } : realSave), [dev, realSave]);
  const [mtab, setMtab] = useState<MTab>("bench");
    const { user } = useAccount();
  const benchRef = useRef<BenchHandle>(null);
  const [addQty, setAddQty] = useState(1);
  const [count, setCount] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [stage, setStage] = useState<StageState | null>(null);
  const [quiet, setQuiet] = useState(false);
  const [modal, setModal] = useState<null | "table" | "help" | "reset" | "shared" | "notice" | "updates" | "bug" | "settings" | "codex" | "achv" | "rank" | { detail: string } | { element: string }>(null);
  const pending = usePending(modal === "updates");
  const [fresh, setFresh] = useState<string[]>([]);
  const [toast, setToast] = useState("");
  const toastT = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [resetting, setResetting] = useState(false);
  const [resetErr, setResetErr] = useState("");

  const extraReady = useExtraReady();
  const sharedVer = useSharedVersion();
  useEffect(() => { void ensureExtra(); initAccount(); startShared(currentUser()); }, []);
  const get = useCallback((id: string) => getSubstance(id, save.virtuals), [save.virtuals, extraReady, sharedVer]);
  const say = (m: string, ms = 1800) => { setToast(m); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(""), ms); };
  useEffect(() => onRestored(({ discovered, completed }) => {
    const parts = [discovered && `물질 ${discovered.toLocaleString("ko-KR")}개`, completed && `도전과제 ${completed}개`].filter(Boolean);
    say(`계정에 저장된 진행 상황을 불러왔어요 (${parts.join(", ")})`, 4500);
  }), []);
  const startOver = async () => {
    if (resetting) return;
    setResetting(true);
    setResetErr("");
    const r = await resetAccountProgress();
    setResetting(false);
    if ("error" in r) return setResetErr(r.error);
    reset(r.epoch ?? undefined);
    benchRef.current?.clear();
    setResult(null);
    setFresh([]);
    setModal(null);
  };
  const toggleDev = () => { setFErr(""); toggle(); say(dev ? "개발자 모드를 껐어요." : "개발자 모드를 켰어요. 진행 기록에는 반영되지 않아요.", 2600); };

  // 도전과제: 처음 계산한 값은 '이미 달성한 것'으로 조용히 두고, 그 뒤 새로 달성한 것만 알려 준다(소급 반영).
  const [rankStat, setRankStat] = useState({ xp: 0, achieved: 0 });
  useRankReport(!!user, extraReady, rankStat.xp, rankStat.achieved);
  const doneRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!extraReady) return;
    const ids = new Set(progressOf(realSave).rows.filter((r) => r.done).map((r) => r.a.id));
    const metaN = [...ids].filter((id) => id.startsWith("meta-")).length;
    const L = levelOf(xpOf(realSave.discovered.length, ids.size, metaN));
    setLvl(L);
    setRankStat({ xp: L.xp, achieved: ids.size });
    if (lvRef.current !== null && L.level > lvRef.current) { setTimeout(() => { say(`레벨 ${L.level} 달성! 🎉`, 3200); playSfx("level"); }, 700); setGained((g) => [...g, `레벨 ${L.level} 달성`]); }
    lvRef.current = L.level;
    const prev = doneRef.current;
    doneRef.current = ids;
    if (!prev) return;
    const fresh = [...ids].filter((id) => !prev.has(id) && !id.startsWith("meta-")).length;
    const metas = [...ids].filter((id) => !prev.has(id) && id.startsWith("meta-")).length;
    if (fresh + metas > 0) { setGained((g) => [...g, `업적 ${fresh + metas}개 달성`]); say(`업적 ${fresh + metas}개 달성! 메뉴의 '도전과제'에서 볼 수 있어요`, 3200); playSfx("reward"); }
  }, [extraReady, realSave.discovered, realSave.completed, realSave.unlocked, realSave.bm, realSave.tut]); // eslint-disable-line

  // 도감의 가상 물질이 실제 물질로 확인됐으면 실제 물질로 바꾼다(자료를 다 불러온 뒤, 도감이 바뀔 때마다 확인).
  useEffect(() => { if (extraReady) convert(); }, [extraReady, realSave.discovered, convert]);
  useReportVirtuals(realSave.discovered, extraReady && realSave.vchk === VCHK);
  const notices = useMemo(() => noticeItems(save.notes, serverNotes()), [save.notes, sharedVer]);
  // 안내 문구는 같은 알림에 대해 이 탭에서 한 번만 띄운다(새로고침해도 다시 안 띄움).
  useEffect(() => {
    if (!notices.length) return;
    let told: string[] = [];
    try { told = JSON.parse(sessionStorage.getItem("notice-told") ?? "[]"); } catch { /* 저장소를 못 쓰면 매번 알려 준다 */ }
    if (!Array.isArray(told)) told = [];
    const newer = notices.filter((n) => !told.includes(n.key));
    if (!newer.length) return;
    say(`가상 물질 ${newer.length}개가 실제 물질로 확인됐어요 · 위쪽 '알림'에서 볼 수 있어요`, 5000);
    try { sessionStorage.setItem("notice-told", JSON.stringify([...told, ...newer.map((n) => n.key)])); } catch { /* 위와 같음 */ }
  }, [notices]);
  const stageRef = useRef<StageState | null>(null);
  const openStage = (st: StageState | null) => { stageRef.current = st; setStage(st); };

  /** 조합이 끝나면 실험대 덩어리를 만들어진 물질로 바꾼다. */
  const toBench = (gid: number, made: Made, from: Result) => {
    if (made.some(([id]) => !get(id))) return;
    benchRef.current?.transform(gid, made, from);
    setKeep(null);
    const names = [...new Set(made.map(([id]) => displayName(get(id)!)))];
    say(`재료가 ${names.join(", ")}${euro(names[names.length - 1])} 바뀌었어요 · ▶ 로 다시 볼 수 있어요`, 3200);
  };

  useEffect(() => {
    if ((prefs.autoKeep || quiet) && keep && result && !stage) toBench(keep.gid, keep.made, result);
  }, [prefs.autoKeep, quiet, keep, result, stage]); // eslint-disable-line

  const put = (id: string) => {
    benchRef.current?.add(id);
    playSfx("tap");
    const s = get(id);
    say(`실험대에 놓았어요: ${s ? displayName(s) : id}${addQty > 1 ? ` ×${addQty}` : ""}`);
  };

  const run = async (items: Item[], gid?: number) => {
    if (items.length === 0) return;
    if (!extraReady) { say("물질 목록을 아직 불러오는 중이에요. 잠시 뒤에 다시 눌러 주세요."); void ensureExtra(); return; }
    const ctx = { discovered: save.discovered, hints: prefs.virtualHints };
    setGained([]);
    let outcome = combine(items, save.virtuals, ctx);
    const ids = new Set(items.map((i) => i.id));
    const total = outcome.type === "real" || (ids.size === 1 && [...ids][0].length > 2) ? null : totalOf(items, save.virtuals);
    if (total && Object.keys(total).length >= 2) {
      say("알려진 물질인지 자료를 찾아보는 중이에요…");
      if (await lookupFound(hill(total))) outcome = combine(items, save.virtuals, ctx);
      setToast("");
    }
    const events = apply(outcome);
    const r: Result = { outcome, events };
    const key = outcome.type === "fail" ? "fail" : outcome.type === "real" ? outcome.recipe.id : "virtual";
    const made = gid !== undefined ? madeOf(outcome) : null;
    playSfx(outcome.type === "fail" ? "fail" : events.newSubs.length ? "discover" : "merge");
    if (!prefs.autoSkip && (outcome.type === "fail" || events.newSubs.length)) {
      markSeen(key);
      setResult(null);
      setKeep(null);
      openStage({ outcome, events, notices: true, result: r, bench: gid !== undefined && made ? { gid, made } : undefined });
    } else {
      if (outcome.type === "fail" || events.newSubs.length) markSeen(key);
      setResult(r);
      setKeep(gid !== undefined && made ? { gid, made } : null);
    }
    if (events.revealed.length) setFresh((f) => [...f, ...events.revealed.map((q) => q.id)]);
    setMtab("bench");
  };
  const makeFormula = (e: React.FormEvent) => {
    e.preventDefault();
    if (!extraReady) { say("물질 목록을 아직 불러오는 중이에요. 잠시 뒤에 다시 눌러 주세요."); void ensureExtra(); return; }
    let r = parseFormula(fText);
    if (typeof r === "string") {
      const q = dev ? fText.trim().toLowerCase() : "";
      const hit = q ? findByName(q) : undefined;
      if (!hit) {
        const nameLike = /[가-힣]|[a-z]{3,}/.test(fText);
        setFErr(!nameLike ? r : dev ? "그 이름의 물질을 찾지 못했어요. 물질 하나를 가리키는 한국어·영어 이름이나 화학식으로 적어 주세요. (분류 이름은 찾을 수 없어요)" : "이름으로는 만들 수 없어요. 화학식으로 적어 주세요. 예: C6H12O6");
        return;
      }
      r = composition(hit.model);
    }
    const locked = Object.keys(r).filter((el) => !save.unlocked.includes(el));
    if (locked.length) { setFErr(`아직 잠겨 있는 원소가 있어요: ${locked.map((x) => `${EL[x].name}(${x})`).join(", ")}`); return; }
    setFErr("");
    const items: Item[] = Object.entries(r).map(([id, qty]) => ({ id, qty }));
    const gid = benchRef.current?.addGroup(items.map((i) => [i.id, i.qty]));
    setMtab("bench");
    void run(items, gid);
  };
  const finishRef = useRef<() => void>(() => {});
  finishRef.current = () => {
    const st = stageRef.current;
    if (!st) return;
    openStage(null);
    setResult(st.result);
    setKeep(st.bench ?? null);
  };
  const finish = useCallback(() => { setQuiet(false); finishRef.current(); }, []);
  const closeQuiet = useCallback(() => { setQuiet(true); finishRef.current(); }, []);
  const replayOf = (r: Result) => openStage({ outcome: r.outcome, events: r.events, notices: false, result: r });
  const replay = () => result && replayOf(result);

  const replaySub = (sub: Substance) => {
    const items: Item[] = Object.entries(composition(sub.model)).map(([id, qty]) => ({ id, qty }));
    if (!items.length) { say("이 물질은 합쳐지는 모습을 보여 줄 수 없어요.", 2600); return; }
    const outcome = combine(items, save.virtuals);
    if (outcome.type === "fail") { say("이 물질은 합쳐지는 모습을 보여 줄 수 없어요.", 2600); return; }
    const events = { newSubs: [], doneQuests: [], unlocked: [], revealed: [] };
    setModal(null);
    setQuiet(false);
    openStage({ outcome, events, notices: false, result: { outcome, events } });
  };
  const openDetail = (id: string) => {
    if (get(id)) setModal({ detail: id });
    else say("이 가상 물질은 지금 규칙으로는 구조를 그릴 수 없어요.", 2600);
  };
  const detailSub = useMemo(() => (modal && typeof modal === "object" && "detail" in modal ? get(modal.detail) : undefined), [modal, get]);
  const hasFresh = fresh.length > 0;

  const inv = <Inventory save={save} onPick={(id) => { put(id); }} onPickMany={(items) => { items.forEach(([id, n]) => benchRef.current?.add(id, n)); say(`${items.length}종을 실험대에 놓았어요`); }} onOpenDetail={(id) => setModal(EL[id] ? { element: id } : { detail: id })} onOpenTable={() => setModal("table")} />;
  const quests = <QuestPanel save={save} fresh={fresh} onHint={showHint} hints={prefs.hints} />;

  useEffect(() => {
    const f = (e: MouseEvent) => {
      const t = (e.target as HTMLElement | null)?.closest?.("button");
      if (!t || (t as HTMLButtonElement).disabled) return;
      if (t.matches(".tab, [role=tab]")) playSfx("tab");
      else if (t.matches(".seg button, .menu-item")) playSfx("select");
      else if (/비우기|치우기/.test(t.textContent ?? "")) playSfx("clear");
    };
    document.addEventListener("click", f);
    return () => document.removeEventListener("click", f);
  }, []);

  const mark = (id: string) => { playSfx(realSave.bm?.[id] ? "unmark" : "mark"); toggleBookmark(id); };
  const menuItems: MenuItem[] = [
    { id: "codex", label: "도감", hint: `전체 · 내 도감 ${save.discovered.length.toLocaleString("ko-KR")}종 · 책갈피`, onSelect: () => { setCdxTab("mine"); setModal("codex"); } },
    { id: "achv", label: "도전과제", onSelect: () => setModal("achv") },
    { id: "rank", label: "랭킹", hint: "레벨 · 도전과제 · 발견 물질 · 최초 발견", onSelect: () => setModal("rank") },
    { id: "table", label: "주기율표", onSelect: () => setModal("table") },
    { id: "shared", label: "등록된 가상 물질", onSelect: () => setModal("shared") },
    { id: "settings", label: "설정", onSelect: () => setModal("settings") },
    { id: "updates", label: "업데이트 내역", badge: pending && pending.length > 0 ? <span className="upd-n">{pending.length}</span> : undefined, onSelect: () => setModal("updates") },
    { id: "bug", label: "버그 제보", onSelect: () => setModal("bug") },
    { id: "help", label: "도움말", onSelect: () => setModal("help") },
    ...(user ? [{ id: "out", label: "로그아웃", onSelect: () => void signOut() }] : []),
    ...(allowed ? [{ id: "dev", label: dev ? "개발자 모드 끄기" : "개발자 모드 켜기", hint: "운영 등급 전용 테스트 작업대", group: "staff" as const, onSelect: toggleDev }] : []),
    ...(me?.staff ? [{ id: "admin", label: "운영 화면", hint: me.staff.roleLabel, group: "staff" as const, onSelect: () => { location.assign("/admin"); } }] : []),
  ];

  // 튜토리얼: 처음이고 아무것도 발견하지 않았을 때만 권하고, 하는 일에 따라 한 단계씩 넘어간다.
  const tut = save.tut;
  const tutActive = !!tut && !tut.done;
  const step = tut?.step ?? 0;
  useEffect(() => {
    if (!tutActive) return;
    const go = (n: number) => step < n && setTutorial({ step: n, done: n >= TUTORIAL_STEPS });
    if (step === 0 && count > 0) go(1);
    else if (step === 1 && groupsNow.some((g) => Object.keys(g).length >= 2 && Object.values(g).reduce((a, b) => a + b, 0) >= 3)) go(2);
    else if (step === 2 && (result || stage)) go(3);
    else if (step === 3 && result === null && !stage && save.discovered.length > 0) go(4);
    else if (step === 4 && modal === "codex") go(5);
  }, [tutActive, step, count, groupsNow, result, stage, modal, save.discovered.length]); // eslint-disable-line

  return (
    <div className="lab">
      <header className="hdr border-b border-[#dde5ed] px-4 py-3 md:px-6">
        <div>
          <h1 className="brand">원소공방{IS_TEST && <span className="env-pill" title="미리보기 화면이에요. 본서버에는 '업데이트'라고 할 때만 올라가요.">테스트 서버</span>}</h1>
          <p className="hidden text-[14px] text-[#5b6c7f] sm:block">원소를 실험대에 꺼내 놓고 끌어 붙여서 새 물질을 만들어요</p>
        </div>
        <div className="hdr-acct">
          {notices.length > 0 && (
            <button className="btn-ghost notice-btn" onClick={() => setModal("notice")}>알림 <span className="notice-n" aria-label={`${notices.length}개`}>{notices.length}</span></button>
          )}
          <div className="lv-chip" title={`경험치 ${lvl.xp.toLocaleString("ko-KR")} · 다음 레벨까지 ${(lvl.need - lvl.into).toLocaleString("ko-KR")}`} role="img" aria-label={`레벨 ${lvl.level}, 다음 레벨까지 ${lvl.pct}퍼센트`}>
            <b>Lv.{lvl.level}</b><span className="lv-bar"><i style={{ width: `${lvl.pct}%` }} /></span>
          </div>
          <AccountBar />
          <MenuButton items={menuItems} dot={!!pending && pending.length > 0} top={user ? <div className="sync-row"><SyncBadge full /></div> : undefined} />
        </div>
      </header>

      <main data-tab={mtab} className="grid min-h-0 flex-1 gap-4 p-3 pb-24 md:grid-cols-[300px_minmax(0,1fr)_310px] md:p-4 md:pb-4">
        <aside className={`panel ${mtab === "inv" ? "flex" : "hidden"} md:flex`}>
          <h2 className="panel-h">재료함</h2>
          {inv}
        </aside>

        <section className={`bench ${mtab === "bench" ? "block" : "hidden"} md:block`} aria-label="실험대">
          <h2 className="panel-h">실험대</h2>
          <form onSubmit={makeFormula} className="mb-3">
            <label className="block text-[13px] font-semibold text-[#3b4c60]" htmlFor="formula-in">
              {dev ? "화학식(또는 이름)으로 바로 만들기" : "화학식으로 바로 만들기"}
              {dev && <span className="ml-1.5 rounded bg-[#e8f0ff] px-1.5 py-0.5 align-middle text-[11px] font-bold text-[#1f4fc4]">개발자 모드</span>}
            </label>
            <div className="mt-1 flex gap-2">
              <input id="formula-in" className="field min-w-0 flex-1" value={fText} onChange={(e) => { setFText(e.target.value); setFErr(""); }} placeholder={dev ? "예: C6H12O6, 암모니아" : "예: C6H12O6"} autoComplete="off" spellCheck={false} />
              <button type="submit" className="btn-main">만들기</button>
            </div>
            {fErr && <p role="alert" className="mt-1 text-[13px] text-[#c0392b]">{fErr}</p>}
          </form>
          <Workbench ref={benchRef} get={get} onRun={run} onReplay={replayOf} onDetail={(id) => { const x = get(id); if (x?.kind === "element") setModal({ element: id }); else openDetail(id); }} onCount={setCount} onGroups={setGroupsNow} confirmClear={prefs.confirmClear} addQty={addQty} setAddQty={setAddQty} />
          <div className="mt-5" aria-live="polite">
            {!stage && <div className="result result-empty"><p className="text-[15px] text-[#5b6c7f]">{result ? "결과창을 닫았어요. 조합한 재료는 실험대에 그대로 있어요." : "조합 결과가 여기에 나타나요. 수소 2개와 산소 1개를 놓고 가까이 끌어 붙인 뒤 조합해 보세요."}</p></div>}
          </div>
        </section>

        <aside className={`panel ${mtab === "quest" ? "flex" : "hidden"} md:flex`}>
          <h2 className="panel-h">도전과제</h2>
          {quests}
        </aside>
      </main>

      <nav className="tabbar md:hidden" aria-label="화면 전환">
        <button className={mtab === "inv" ? "on" : ""} aria-current={mtab === "inv"} onClick={() => setMtab("inv")}>재료함</button>
        <button className={mtab === "bench" ? "on" : ""} aria-current={mtab === "bench"} onClick={() => setMtab("bench")}>
          실험대{count > 0 && mtab !== "bench" && <span className="tab-n" aria-label={`실험대에 재료 ${count}개`}>{count > 99 ? "99+" : count}</span>}
        </button>
        <button className={mtab === "quest" ? "on" : ""} aria-current={mtab === "quest"} onClick={() => { setMtab("quest"); setFresh([]); }}>
          도전과제{hasFresh && <span className="dot" aria-label="새 과제" />}
        </button>
      </nav>

      {toast && <div className="toast" role="status">{toast}</div>}
      {stage && <Stage outcome={stage.outcome} events={stage.events} get={get} onDone={finish} onClose={closeQuiet} withNotices={stage.notices} />}

      {modal === "table" && (
        <Modal title="주기율표 · 원소 118개" wide onClose={() => setModal(null)}>
          <PeriodicTable save={save} onPick={(id) => setModal({ element: id })} />
        </Modal>
      )}
      {modal === "bug" && <Modal title="버그 제보" onClose={() => setModal(null)}><BugReport onClose={() => setModal(null)} /></Modal>}
      {modal === "help" && <Modal title="이렇게 해 보세요" onClose={() => setModal(null)}><Help /></Modal>}
      {modal === "settings" && <Modal title="설정" onClose={() => setModal(null)}><Settings onNewGame={() => setModal("reset")} onTutorial={() => { setTutorial({ step: 0, done: false }); setModal(null); setMtab("bench"); }} /></Modal>}
      {modal === "codex" && (
        <Modal title="도감" wide onClose={() => setModal(null)}>
          <Codex tab={cdxTab} onTab={setCdxTab} save={save} get={get} onOpen={openDetail} onUse={(id) => { put(id); setModal(null); setMtab("bench"); }} onMark={mark} />
        </Modal>
      )}
      {modal === "rank" && <Modal title="랭킹" onClose={() => setModal(null)}><Ranking signedIn={!!user} /></Modal>}
      {modal === "achv" && <Modal title="도전과제" wide onClose={() => setModal(null)}><AchievementCenter save={save} /></Modal>}
      {result && !stage && !quiet && (
        <ResultModal r={result} get={get} gained={gained} canKeep={!!keep} autoClose={prefs.autoClose}
          onKeep={() => { if (keep) toBench(keep.gid, keep.made, result); setResult(null); }}
          onClose={() => setResult(null)} onOpen={(id) => { setResult(null); openDetail(id); }} onReplay={replay} />
      )}
      {tutActive ? <Coach step={step} onSkip={() => setTutorial({ step, done: true })} /> : !tut && save.discovered.length === 0 && <Intro onStart={() => setTutorial({ step: 0, done: false })} onSkip={() => setTutorial({ step: 0, done: true })} />}
      {modal === "updates" && <Modal title="업데이트 내역" onClose={() => setModal(null)}><UpdateList pending={pending} /></Modal>}
      {modal === "shared" && <Modal title="등록된 가상 물질" onClose={() => setModal(null)}><SharedList onOpen={openDetail} /></Modal>}
      {modal === "notice" && (
        <Modal title="알림" onClose={() => setModal(null)}>
          <NoticeList items={notices} onOpen={openDetail} onClear={() => { clearNotes(); void dismissNotes(serverNotes().map((n) => n.id)); setModal(null); }} />
        </Modal>
      )}
      {modal === "reset" && (
        <Modal title="새 게임을 시작할까요?" onClose={() => { if (!resetting) { setResetErr(""); setModal(null); } }}>
          <p className="text-[15px] text-[#2a3a4d]">해금한 원소, 완료한 과제, 도감이 모두 지워져요. 서버에 등록한 가상 물질과 로그인은 그대로 남아요.</p>
          {user && <p className="mt-2 text-[14px] font-semibold text-[#9a3412]">로그인 중이라 계정에 저장된 진행 상황도 함께 지워져요. 다른 기기에서도 처음부터 시작해요.</p>}
          {!user && hasLinkedAccount() && <p className="mt-2 text-[13px] text-[#5b6c7f]">로그인하지 않은 상태라 이 브라우저의 진행만 지워져요. 계정에 저장된 진행은 그대로라서, 다시 로그인하면 합쳐져요.</p>}
          {resetErr && <p role="alert" className="mt-2 text-[13px] text-[#c0392b]">{resetErr}</p>}
          <div className="mt-4 flex gap-2">
            <button className="btn-main" disabled={resetting} onClick={() => void startOver()}>{resetting ? "지우는 중…" : "모두 지우고 시작"}</button>
            <button className="btn-ghost" disabled={resetting} onClick={() => { setResetErr(""); setModal(null); }}>취소</button>
          </div>
        </Modal>
      )}
      {modal && typeof modal === "object" && "element" in modal && (
        <Modal title="원소 설명" wide onClose={() => setModal(null)}>
          <ElementCard sym={modal.element} unlocked={save.unlocked.includes(modal.element)} onUse={(id) => { put(id); setModal(null); setMtab("bench"); }} />
        </Modal>
      )}
      {detailSub && (
        <Modal title="물질 자세히 보기" wide onClose={() => setModal(null)}>
          <Detail s={detailSub as Substance} owned={save.discovered.includes(detailSub.id)} onUse={(id) => { put(id); setModal(null); setMtab("bench"); }} onReplay={replaySub} />
        </Modal>
      )}
      <AuthDialog />
    </div>
  );
}

