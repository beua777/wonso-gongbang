// 레벨과 경험치. 따로 저장하지 않고 저장값(발견한 물질, 달성한 도전과제)에서 계산해서, 예전 기록도 그대로 반영된다.
export const XP_DISCOVER = 20;
export const XP_ACHIEVE = 15;
export const XP_META = 15;

/** 그 레벨에 도달하는 데 필요한 누적 경험치 */
export const xpAt = (level: number) => Math.round(40 * Math.pow(level - 1, 1.7));

export function xpOf(discovered: number, achieved: number, metas: number) {
  return discovered * XP_DISCOVER + (achieved - metas) * XP_ACHIEVE + metas * XP_META;
}

export function levelOf(xp: number) {
  let lv = 1;
  while (lv < 99 && xp >= xpAt(lv + 1)) lv++;
  const from = xpAt(lv), to = xpAt(lv + 1);
  return { level: lv, xp, into: xp - from, need: to - from, pct: lv >= 99 ? 100 : Math.min(100, Math.round(((xp - from) / (to - from)) * 100)) };
}
