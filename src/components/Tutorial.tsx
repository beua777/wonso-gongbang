const touch = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

const STEPS = (t: boolean) => [
  { title: "1. 원소 꺼내기", body: t ? "재료함에서 수소(H)를 한 번 눌러 실험대에 올려 보세요. 아래 '재료함' 탭에 있어요." : "왼쪽 재료함에서 수소(H)를 눌러 실험대에 올려 보세요." },
  { title: "2. 합치기", body: t ? "수소 2개와 산소 1개를 놓고, 손가락으로 끌어서 서로 붙여 한 덩어리로 만들어요. (또는 '모두 한 덩어리로')" : "수소 2개와 산소 1개를 놓고, 마우스로 끌어서 서로 붙여 한 덩어리로 만들어요. (또는 '모두 한 덩어리로')" },
  { title: "3. 물 만들기", body: "한 덩어리가 되면 덩어리의 '조합하기' 버튼을 눌러요." },
  { title: "4. 결과 확인", body: "결과창에서 무엇이 만들어졌는지 보고 닫으면, 물질이 작업대에 카드로 남아요. ▶ 를 누르면 합쳐지는 모습을 다시 봐요." },
  { title: "5. 내 도감 보기", body: "위쪽 '메뉴' → '내 도감과 책갈피'에서 방금 만든 물을 찾아보세요." },
];
export const TUTORIAL_STEPS = STEPS(false).length;

export function Intro({ onStart, onSkip }: { onStart: () => void; onSkip: () => void }) {
  return (
    <div className="tut" role="region" aria-label="처음 안내">
      <b>처음이세요?</b>
      <p>원소를 꺼내 붙여서 물을 만드는 1분짜리 안내예요.</p>
      <div className="tut-btns"><button type="button" className="btn-main" onClick={onStart}>안내 시작</button><button type="button" className="btn-ghost" onClick={onSkip}>건너뛰기</button></div>
    </div>
  );
}

export function Coach({ step, onSkip }: { step: number; onSkip: () => void }) {
  const s = STEPS(touch())[step];
  if (!s) return null;
  return (
    <div className={`tut ${step >= 3 ? "tut-low" : ""}`} role="region" aria-label="안내">
      <small>안내 {step + 1} / {TUTORIAL_STEPS}</small>
      <b>{s.title}</b>
      <p aria-live="polite">{s.body}</p>
      <div className="tut-btns"><button type="button" className="btn-ghost" onClick={onSkip}>안내 건너뛰기</button></div>
    </div>
  );
}
