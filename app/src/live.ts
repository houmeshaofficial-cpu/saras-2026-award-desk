// Live position on the ground plan. Position is used on the phone only and is never sent to the server.
import { useCallback, useEffect, useMemo, useState } from "react";
import { layout, project, PX, type Box } from "./layout";
import { store, type Cal, type Stall } from "./lib";

type Fix = { lat: number; lng: number; x: number; y: number };
export type Live = { state: "off" | "finding" | "on" | "denied"; at: { x: number; y: number; r: number } | null; near: string | null; acc: number | null; ready: boolean; mark: (id: string) => void; retry: () => void };
const M = PX * 3.281; // plan units per metre
const EAST = (lat: number) => 111320 * Math.cos((lat * Math.PI) / 180);

const turn = (o: Fix, lat: number, lng: number): [number, number] => [(lng - o.lng) * EAST(o.lat) * M, -(lat - o.lat) * 111320 * M];
/** Fits rotation and shift; the plan's scale is known. */
function solve(P: Fix[], lat: number, lng: number) {
  const n = P.length, G = P.map((p) => turn(P[0], p.lat, p.lng)), mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / n;
  const gx = mean(G.map((p) => p[0])), gy = mean(G.map((p) => p[1])), mx = mean(P.map((p) => p.x)), my = mean(P.map((p) => p.y));
  let dot = 0, cross = 0;
  P.forEach((p, i) => { const a = G[i][0] - gx, b = G[i][1] - gy, c = p.x - mx, d = p.y - my; dot += a * c + b * d; cross += a * d - b * c; });
  const t = Math.atan2(cross, dot), [u, v] = turn(P[0], lat, lng), a = u - gx, b = v - gy;
  return { x: mx + a * Math.cos(t) - b * Math.sin(t), y: my + a * Math.sin(t) + b * Math.cos(t) };
}
/** Uses only places that agree with each other, so practice marks made away from the ground are ignored. */
export function fit(points: Fix[]) {
  let best: Fix[] = [];
  for (let i = points.length - 1; i > 0; i--) for (let j = i - 1; j >= 0; j--) {
    const p = points[i], q = points[j], map = Math.hypot(p.x - q.x, p.y - q.y), real = Math.hypot(...turn(p, q.lat, q.lng));
    if (map < 30 * M || real / map < 0.65 || real / map > 1.5) continue;
    const ok = points.filter((r) => { const e = solve([p, q], r.lat, r.lng); return Math.hypot(e.x - r.x, e.y - r.y) < 25 * M; });
    if (ok.length > best.length) best = ok;
  }
  return best.length > 1 ? (lat: number, lng: number) => solve(best, lat, lng) : null;
}
const nearest = (boxes: Box[], x: number, y: number) => {
  let best: string | null = null, d = 60 * M;
  for (const b of boxes) { const e = Math.hypot(b.x + b.w / 2 - x, b.y + b.h / 2 - y); if (e < d) { d = e; best = b.id; } }
  return best;
};

export function useLive(stalls: Stall[], cal: Cal[], uid: string, on = true): Live {
  const key = `desk:${uid}:places`;
  const boxes = useMemo(() => layout(stalls).boxes, [stalls]);
  const [pos, setPos] = useState<{ lat: number; lng: number; acc: number } | null>(null), [state, setState] = useState<Live["state"]>("off"), [run, setRun] = useState(0);
  const [places, setPlaces] = useState<Fix[]>(() => store.get<Fix[]>(key, []));
  useEffect(() => {
    if (!on) { setState("off"); setPos(null); return; }
    if (!("geolocation" in navigator)) return setState("denied");
    setState((s) => (s === "on" ? s : "finding"));
    const id = navigator.geolocation.watchPosition(
      (p) => { setPos({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); setState("on"); },
      (e) => { if (e.code === 1) { setState("denied"); setPos(null); } else setState((s) => (s === "on" ? s : "finding")); },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [on, run]);
  const learned = useMemo(() => fit([...cal, ...places]), [cal, places]);
  const at = useMemo(() => {
    if (!pos) return null;
    const p = project(cal, pos.lat, pos.lng) ?? learned?.(pos.lat, pos.lng);
    return p && p.x > -300 && p.x < 1800 && p.y > -300 && p.y < 1500 ? { ...p, r: pos.acc * M } : null; // outside the ground: no dot
  }, [pos, cal, learned]);
  // Standing at a known stall teaches the phone how the ground lies; a few spread-out places are kept, with no times.
  const mark = useCallback((id: string) => {
    const b = boxes.find((x) => x.id === id);
    if (!b || !pos || pos.acc > 25) return;
    const here = { lat: pos.lat, lng: pos.lng, x: b.x + b.w / 2, y: b.y + b.h / 2 };
    setPlaces((o) => { const n = [...o.filter((p) => Math.hypot(p.x - here.x, p.y - here.y) > 15 * M), here].slice(-12); store.set(key, n); return n; });
  }, [boxes, pos, key]);
  return { state, at, near: at ? nearest(boxes, at.x, at.y) : null, acc: pos ? Math.round(pos.acc) : null, ready: cal.length > 2 || !!learned, mark, retry: () => setRun((r) => r + 1) };
}
