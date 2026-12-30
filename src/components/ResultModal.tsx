import { useEffect, useState } from "react";
import { EL, type Substance } from "../game/chem";
import { Modal } from "./Panels";
import { ResultPanel, type Result } from "./Bench";

/** 합성 결과창: 닫을 때까지 남는다. '작업대에 두기'는 만든 물질을 실험대 카드로 바꾼다. */
export function ResultModal({ r, get, gained, canKeep, autoClose, onKeep, onClose, onOpen, onReplay }: {
  r: Result; get: (id: string) => Substance | undefined; gained: string[]; canKeep: boolean; autoClose: boolean;
  onKeep: () => void; onClose: () => void; onOpen: (id: string) => void; onReplay: () => void;
}) {
  const [left, setLeft] = useState(autoClose ? 6 : 0);
  useEffect(() => {
    if (!autoClose) return;
    if (left <= 0) { (canKeep ? onKeep : onClose)(); return; }
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [autoClose, left]); // eslint-disable-line
  const ev = r.events;
  const lines = [
    ...ev.newSubs.map((s) => `새로 발견: ${s.name || s.formula}`),
    ...ev.doneQuests.map((q) => `원소 해금 과제 완료: ${q.name}`),
    ...ev.unlocked.map((e) => `원소 해금: ${EL[e].name}(${e})`),
    ...ev.revealed.map((q) => `새 도전과제: ${q.name}`),
    ...gained,
  ];
  return (
    <Modal title="합성 결과" onClose={onClose}>
      <div className="rm">
        <ResultPanel r={r} get={get} onReplay={onReplay} onOpen={onOpen} />
        {lines.length > 0 && (
          <ul className="rm-gain" aria-label="이번에 얻은 것">
            {lines.map((l) => <li key={l}>{l}</li>)}
          </ul>
        )}
        <div className="rm-btns">
          {canKeep && <button type="button" className="btn-main" autoFocus onClick={onKeep}>작업대에 두기</button>}
          <button type="button" className={canKeep ? "btn-ghost" : "btn-main"} autoFocus={!canKeep} onClick={onClose}>닫기</button>
          {autoClose && left > 0 && <span className="rm-auto" role="status">{left}초 뒤 저절로 닫혀요</span>}
        </div>
      </div>
    </Modal>
  );
}
