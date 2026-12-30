import { euro, fmt } from "../game/chem";
import { displayName, realOfKey } from "../game/engine";
import { useExtraReady } from "../game/extra";
import type { ServerNote } from "../game/shared";
import type { Note } from "../game/store";
import { dayKo } from "./Shared";

export type NoticeItem = { key: string; at: string; formula: string; name?: string; serverId?: number; replaced: boolean };

/** 이 브라우저의 도감에서 바뀐 기록과, 내가 등록했던 가상 물질의 해제 알림을 한 목록으로 합친다(같은 구성은 한 줄). */
export function noticeItems(local: Note[], server: ServerNote[]): NoticeItem[] {
  const items = new Map<string, NoticeItem>();
  for (const n of server) items.set(n.key, { key: n.key, at: n.at, formula: n.formula, name: n.name, serverId: n.id, replaced: false });
  for (const n of local) {
    const it = items.get(n.key);
    if (it) it.replaced = true;
    else items.set(n.key, { key: n.key, at: n.at, formula: n.formula, replaced: true });
  }
  return [...items.values()].sort((a, b) => b.at.localeCompare(a.at));
}

export function NoticeList({ items, onOpen, onClear }: { items: NoticeItem[]; onOpen: (id: string) => void; onClear: () => void }) {
  useExtraReady();
  if (items.length === 0) return <p className="text-[15px] text-[#4d5e72]" role="status">새 알림이 없어요.</p>;
  return (
    <div>
      <p className="text-[14px] leading-relaxed text-[#3b4c60]">
        물질 자료가 늘어 가상 물질이 실제 물질로 확인되거나, 검사 규칙이 강해져 가상 물질로 인정되지 않게 되면 여기에 알려 드려요.
      </p>
      <ul className="mt-3 grid gap-2">
        {items.map((it) => {
          const real = realOfKey(it.key);
          const realName = real ? displayName(real.s) : "";
          if (!real)
            return (
              <li key={it.key} className="notice-item">
                <div className="notice-top">
                  <span className="badge badge-fail">검사 강화로 해제</span>
                  <span className="notice-day">{dayKo(it.at)}</span>
                </div>
                <p className="notice-h">
                  {it.name ? `내가 등록한 가상 물질 '${it.name}'` : "도감에 담아 둔 가상 물질"} <span className="notice-f">{fmt(it.formula)}</span>
                </p>
                <p className="notice-body">
                  가상 물질 검사 규칙이 더 엄격해져서, 이 구성은 더 이상 가상 물질로 인정되지 않아요.
                  {it.name ? " 등록은 해제했어요." : ""}
                  {it.replaced ? " 도감에서도 뺐어요." : ""} 같은 구성을 다시 만들 수는 없어요.
                </p>
              </li>
            );
          return (
            <li key={it.key} className="notice-item">
              <div className="notice-top">
                <span className="badge badge-real">실제 물질로 확인</span>
                <span className="notice-day">{dayKo(it.at)}</span>
              </div>
              <p className="notice-h">
                {it.name ? `내가 등록한 가상 물질 '${it.name}'` : "도감에 담아 둔 가상 물질"} <span className="notice-f">{fmt(it.formula)}</span>
              </p>
              <p className="notice-body">
                {realName ? `실제 물질 '${realName}'${euro(realName)} 확인됐어요.` : "실제 물질로 확인됐어요."}
                {it.name ? " 가상 물질 등록은 해제했어요." : ""}
                {it.replaced ? " 도감에는 실제 물질로 바꿔 뒀어요." : ""}
              </p>
              {real && (
                <div>
                  <button type="button" className="btn-sm" onClick={() => onOpen(real.s.id)}>실제 물질 보기</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-4 flex justify-end">
        <button type="button" className="btn-main" onClick={onClear}>모두 확인</button>
      </div>
    </div>
  );
}
