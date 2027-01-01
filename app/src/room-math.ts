export interface Level { at: number; v: number }
/** True when the last 3 seconds were mostly louder than the limit. One bang, or too little to go on, is not enough. */
export function heard(levels: Level[], limit: number) {
  const end = levels.at(-1)?.at ?? 0, near = levels.filter((l) => l.at > end - 3000);
  return near.length >= 10 && near.filter((l) => l.v > limit).length >= near.length * 0.6;
}
/** Share of a small grey picture that changed, after taking out a change of light over the whole picture. 0 to 1. */
export function moved(a: Uint8Array, b: Uint8Array) {
  const diffs = Array.from(a, (v, i) => b[i] - v), light = [...diffs].sort((x, y) => x - y)[diffs.length >> 1];
  return diffs.filter((d) => Math.abs(d - light) > 25).length / a.length;
}
