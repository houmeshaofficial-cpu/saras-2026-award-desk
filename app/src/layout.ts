// Ground plan geometry, ported from the existing SARAS dashboard so positions match it.
import type { Stall } from "./lib";
export type Box = { id: string; x: number; y: number; w: number; h: number };
export const PX = 3.3, RH = 34, W = 1420, W0 = 752, W1 = 822;
const ftw = (s: Stall) => parseFloat(s.size) || 5;
export function layout(stalls: Stall[]) {
  const boxes: Box[] = [], labels: { t: string; x: number; y: number }[] = [];
  const inRow = (b: string) => stalls.filter((s) => s.row_code === b).sort((a, c) => a.num - c.num);
  const put = (s: Stall, x: number, y: number, w: number, h: number) => boxes.push({ id: s.id, x, y, w, h });
  const row = (b: string, y: number, left: boolean) => {
    let x = left ? W0 - 6 : W1 + 6;
    inRow(b).forEach((s) => { const w = ftw(s) * PX, x0 = left ? x - w : x; put(s, x0 + 1, y, w - 2, RH); x = left ? x - w : x + w; });
    labels.push({ t: b, x: left ? W0 + 18 : W1 - 18, y: y + 22 });
  };
  let y = 106;
  let x = W0 - 6;
  ["L", "K"].forEach((b) => { inRow(b).forEach((s) => { const w = ftw(s) * PX; put(s, x - w + 1, y, w - 2, RH); x -= w; }); x -= 14; });
  labels.push({ t: "K·L", x: W0 + 18, y: y + 22 });
  row("I", y, false);
  y += RH + 60;
  const pairs = (p: string[][], left: boolean) => { let yy = y; p.forEach(([a, b]) => { row(a, yy, left); row(b, yy + RH + 2, left); yy += RH * 2 + 60; }); return yy; };
  const ly = pairs([["M", "N"], ["O", "P"], ["Q", "R"], ["S", "T"]], true), ry = pairs([["H", "G"], ["F", "E"], ["D", "C"], ["B", "A"]], false);
  inRow("V").forEach((s, i) => put(s, 8, y - 30 + i * 28, 46, 26));
  labels.push({ t: "V", x: 31, y: y - 42 });
  const fx = 150, fy = Math.max(ly, ry) + 6, cw = 50, ch = 26, bw = 30, bh = 50;
  inRow("FS").forEach((s, i) => {
    const k = i + 1;
    const [X, Y, w, h] = k <= 6 ? [fx, fy + (k - 1) * ch, cw, ch] : k <= 16 ? [fx + cw + (k - 7) * bw, fy + 6 * ch - bh + ch, bw, bh] : [fx + cw + 10 * bw, fy + (6 - (k - 16)) * ch, cw, ch];
    put(s, X + 1, Y + 1, w - 2, h - 2);
  });
  const H = fy + 7 * ch + 70;
  return { boxes, labels, H };
}
/** Suggested walking order: aisle by aisle, alternating direction. */
export function serpentine(stalls: Stall[]) {
  const { boxes } = layout(stalls);
  const at = new Map(boxes.map((b) => [b.id, b]));
  const key = (s: Stall) => { const b = at.get(s.id); return b ? { left: b.x < W0 ? 0 : 1, band: Math.round(b.y / 100), x: b.x, y: b.y } : { left: 2, band: 0, x: 0, y: 0 }; };
  return [...stalls].sort((a, b) => { const p = key(a), q = key(b); return p.left - q.left || p.band - q.band || (p.band % 2 ? q.x - p.x : p.x - q.x) || p.y - q.y; });
}
/** Least-squares affine fit from GPS to map position, from 3 or more measured points. */
export function project(cal: { lat: number; lng: number; x: number; y: number }[], lat: number, lng: number) {
  if (cal.length < 3) return null;
  const la = cal[0].lat, ln = cal[0].lng;
  const rows = cal.map((c) => [(c.lng - ln) * 1e5, (c.lat - la) * 1e5, 1]);
  const solve = (v: number[]) => {
    const M = [0, 1, 2].map((i) => [...[0, 1, 2].map((j) => rows.reduce((a, r) => a + r[i] * r[j], 0)), rows.reduce((a, r, k) => a + r[i] * v[k], 0)]);
    for (let i = 0; i < 3; i++) {
      let p = i; for (let k = i + 1; k < 3; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
      [M[i], M[p]] = [M[p], M[i]];
      if (Math.abs(M[i][i]) < 1e-9) return null;
      for (let k = 0; k < 3; k++) if (k !== i) { const f = M[k][i] / M[i][i]; for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j]; }
    }
    return [0, 1, 2].map((i) => M[i][3] / M[i][i]);
  };
  const a = solve(cal.map((c) => c.x)), b = solve(cal.map((c) => c.y));
  if (!a || !b) return null;
  const u = (lng - ln) * 1e5, w = (lat - la) * 1e5;
  return { x: a[0] * u + a[1] * w + a[2], y: b[0] * u + b[1] * w + b[2] };
}
