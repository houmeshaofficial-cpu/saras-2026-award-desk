import { useEffect, useMemo, useRef, useState } from "react";
import { COLORS, NAMES, DISTRICTS, unitName, type Stall } from "./lib";
import { layout, W, W0, W1 } from "./layout";
import type { Live } from "./live";

export type Status = "pending" | "done" | "queued" | "revisit" | "none";
type View = { x: number; y: number; k: number };
const KMIN = 0.2, KMAX = 5, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => { const p = hex(a), q = hex(b); return `rgb(${p.map((v, i) => Math.round(v + (q[i] - v) * t)).join()})`; };
const tint = new Map(Object.entries(COLORS).map(([k, c]) => [k, mix(c, "#FFFFFF", 0.84)]));
const PARTY = ["#FFB400", "#E5197D", "#12B981", "#2F6BFF", "#FF6B2C", "#8B3DFF"];
let kept: View | null = null; // the judge's last view, so the map opens where it was left

export default function GroundMap({ stalls, status, onPick, live, focus, plan = [], burst, own = false }: {
  stalls: Stall[]; status?: (id: string) => Status; onPick: (s: Stall) => void; live?: Live; focus?: string; plan?: string[]; burst?: { id: string; n: number }; own?: boolean;
}) {
  const { boxes, labels, H } = useMemo(() => layout(stalls), [stalls]);
  const by = useMemo(() => new Map(stalls.map((s) => [s.id, s])), [stalls]);
  const [theme, setTheme] = useState(false), [q, setQ] = useState(""), [key, setKey] = useState(false), [follow, setFollow] = useState(false);
  const cv = useRef<HTMLCanvasElement>(null), view = useRef<View>({ x: 0, y: 0, k: 0 }), goal = useRef<View | null>(null), dirty = useRef(true);
  const me = useRef<{ x: number; y: number } | null>(null), party = useRef<{ id: string; t: number } | null>(null);
  const hit = q.trim().toUpperCase().replace(/^([A-Z]+)[\s-]?(\d)$/, "$1-0$2").replace(/^([A-Z]+)\s?(\d\d)$/, "$1-$2");
  const themes = stalls.filter((s) => s.is_theme), at = live?.at ?? null;
  const st = useMemo(() => new Map(stalls.map((s) => [s.id, s.eligible || s.unit_of ? status?.(s.unit_of ?? s.id) ?? "none" : "none"] as const)), [stalls, status]);
  const done = stalls.filter((s) => !s.unit_of && ["done", "queued"].includes(st.get(s.id)!)).length;

  const size = () => { const c = cv.current!; return { w: c.clientWidth, h: c.clientHeight }; };
  const centre = (x: number, y: number, k: number): View => { const { w, h } = size(); return { x: x - w / 2 / k, y: y - h / 2 / k, k }; };
  const go = (v: View, jump = false) => { if (jump || still()) { view.current = v; goal.current = null; } else goal.current = v; dirty.current = true; };
  const whole = () => { const { w, h } = size(), k = Math.min(w / 1330, h / (H + 10)); return centre(634, H / 2, k); };
  const zoom = (f: number, px?: number, py?: number) => {
    const { w, h } = size(), v = goal.current ?? view.current, x = px ?? w / 2, y = py ?? h / 2, k = Math.min(KMAX, Math.max(KMIN, v.k * f));
    return { x: v.x + x / v.k - x / k, y: v.y + y / v.k - y / k, k };
  };
  const box = (id?: string) => boxes.find((b) => b.id === id);
  const flyTo = (id: string, k = 1.7, jump = false) => { const b = box(id); if (b) go(centre(b.x + b.w / 2, b.y + b.h / 2, k), jump); };

  useEffect(() => { // opening view
    if (!cv.current || !boxes.length || view.current.k) return;
    const { w } = size();
    if (burst) flyTo(burst.id, 1.5, true);
    else if (focus) { const f = box(focus)!; if (at) { const { h } = size(), k = Math.max(0.35, Math.min(1.6, w / (Math.abs(f.x - at.x) + 160), h / (Math.abs(f.y - at.y) + 200))); go(centre((f.x + at.x) / 2, (f.y + at.y) / 2, k), true); } else flyTo(focus, 1.3, true); }
    else if (own && kept) go(kept, true);
    else go(w < 700 ? centre(at?.x ?? (W0 + W1) / 2, at?.y ?? 330, 0.95) : whole(), true);
  });
  useEffect(() => { if (burst && Date.now() - burst.n < 4000) { party.current = { id: burst.id, t: performance.now() }; flyTo(burst.id, 1.9); } }, [burst]); // eslint-disable-line
  useEffect(() => { if (box(hit)) flyTo(hit); dirty.current = true; }, [hit]); // eslint-disable-line
  useEffect(() => { if (follow && at) go(centre(at.x, at.y, Math.max(1, view.current.k))); }, [follow, at]); // eslint-disable-line

  // ---- drawing ----
  const paint = useRef<(t: number) => boolean>(() => false);
  paint.current = (t) => {
    const c = cv.current!, g = c.getContext("2d")!, r = Math.min(3, devicePixelRatio || 1), { w: cw, h: ch } = size();
    if (c.width !== Math.round(cw * r) || c.height !== Math.round(ch * r)) { c.width = Math.round(cw * r); c.height = Math.round(ch * r); }
    const { x: vx, y: vy, k } = view.current, calm = still(), X = (x: number) => (x - vx) * k, Y = (y: number) => (y - vy) * k;
    let moving = false;
    g.setTransform(r, 0, 0, r, 0, 0); g.fillStyle = "#EEF2FF"; g.fillRect(0, 0, cw, ch);
    const rr = (x: number, y: number, w: number, h: number, q: number) => { g.beginPath(); g.roundRect(x, y, w, h, Math.min(q, w / 2, h / 2)); };
    const text = (s: string, x: number, y: number, px: number, col: string, wt = 700) => { g.font = `${wt} ${px}px "Baloo 2 Variable",system-ui,sans-serif`; g.fillStyle = col; g.fillText(s, x, y); };
    g.textAlign = "center"; g.textBaseline = "middle";
    // ground
    g.fillStyle = "#FFFFFF"; rr(X(-14), Y(10), 1296 * k, (H - 20) * k, 26 * k); g.fill();
    g.fillStyle = "#DDE6FF"; rr(X(W0), Y(14), (W1 - W0) * k, (H - 70) * k, 14 * k); g.fill();
    g.save(); g.translate(X((W0 + W1) / 2), Y(H / 2 + 300)); g.rotate(-Math.PI / 2); text("CENTRAL WALKWAY", 0, 0, Math.max(9, 17 * k), "#5B6FB5"); g.restore();
    const cap = Math.max(9, 14 * k);
    text("▲ ENTRY", X((W0 + W1) / 2), Y(H - 30), cap + 2, "#0B2A86", 800);
    text("TRLM PAVILION & ADMIN", X(W0 - 140), Y(44), cap, "#5B6FB5"); text("TRLM PAVILION & ADMIN", X(W1 + 140), Y(44), cap, "#5B6FB5");
    for (const l of labels) { const s = Math.max(11, 20 * k); text(l.t, X(l.x), Y(l.y - 5), s, "#C4126B", 800); }
    // judge's own route
    const stops = plan.map((id) => box(id)).filter((b) => !!b);
    if (stops.length > 1) { g.strokeStyle = "#8B3DFF"; g.lineWidth = Math.max(2, 3 * k); g.setLineDash([7, 6]); g.beginPath(); stops.forEach((b, i) => g[i ? "lineTo" : "moveTo"](X(b.x + b.w / 2), Y(b.y + b.h / 2))); g.stroke(); g.setLineDash([]); }

    const pop = party.current && t - party.current.t < 1800 ? party.current : null;
    for (const pass of [0, 1]) for (const b of boxes) {
      const s = by.get(b.id)!, a = st.get(b.id)!, lit = a === "done" || a === "queued";
      if ((pass === 1) !== lit) continue;
      let x = X(b.x), y = Y(b.y), w = b.w * k, h = b.h * k;
      if (x > cw + 20 || y > ch + 20 || x + w < -20 || y + h < -20) continue;
      g.globalAlpha = (theme && !s.is_theme && !s.unit_of) || (hit.length > 2 && box(hit) && hit !== s.id) ? 0.22 : 1;
      const rad = 4 * k, col = COLORS[s.affiliation] ?? "#6B7280"; let ink = col;
      if (lit) { // scored: colour wave, sway, shine and a bouncing tick
        moving = true;
        const ph = calm ? 1 : t / 620 + (b.x + b.y) * 0.012, wave = (Math.sin(ph) + 1) / 2;
        const boom = pop?.id === b.id && !calm ? Math.sin(Math.min(1, (t - pop.t) / 700) * Math.PI) * 0.9 : 0;
        const z = 1.03 + 0.07 * wave + boom, dy = calm ? 0 : Math.sin(ph * 1.15) * 2.2 * k;
        x -= (w * (z - 1)) / 2; y -= (h * (z - 1)) / 2 - dy; w *= z; h *= z;
        g.fillStyle = `rgba(255,180,0,${0.25 + 0.45 * wave})`; const o = (2 + 2.5 * wave) * Math.max(0.6, k); rr(x - o, y - o, w + 2 * o, h + 2 * o, rad + o); g.fill();
        const f = g.createLinearGradient(x, y, x + w, y + h);
        if (a === "queued") { f.addColorStop(0, "#C2410C"); f.addColorStop(1, mix("#C2410C", "#9A3412", wave)); }
        else { f.addColorStop(0, mix("#047857", "#0F6FD6", wave)); f.addColorStop(1, mix("#0B8F5A", "#6D28D9", wave)); }
        g.fillStyle = f; rr(x, y, w, h, rad); g.fill();
        if (!calm) { g.save(); rr(x, y, w, h, rad); g.clip(); const p = ((t / 1700 + (b.x + b.y) * 0.004) % 1) * (h + w * 2) - w; g.fillStyle = "rgba(255,255,255,.38)"; g.beginPath(); g.moveTo(x, y + p); g.lineTo(x + w, y + p - w); g.lineTo(x + w, y + p - w + h * 0.22); g.lineTo(x, y + p + h * 0.22); g.fill(); g.restore(); }
        ink = "#FFFFFF";
      } else if (!s.eligible && !s.unit_of) { g.fillStyle = "#E8EAF0"; rr(x, y, w, h, rad); g.fill(); ink = "#6B7280"; }
      else { // not scored: calm and motionless
        g.fillStyle = tint.get(s.affiliation) ?? "#EEE"; rr(x, y, w, h, rad); g.fill();
        g.lineWidth = Math.max(0.6, 1.1 * k); g.strokeStyle = a === "revisit" ? "#C2410C" : col; if (a === "revisit") { g.lineWidth = Math.max(1.5, 2.4 * k); g.setLineDash([4, 3]); } g.stroke(); g.setLineDash([]);
      }
      if (s.is_theme || s.unit_of) { g.strokeStyle = "#F5A400"; g.lineWidth = Math.max(2, 3 * k); rr(x - 1.5, y - 1.5, w + 3, h + 3, rad + 2); g.stroke(); if (w > 8) text("★", x + w / 2, y - Math.max(5, 6 * k), Math.max(10, 13 * k), "#D98A00"); }
      const code = s.affiliation === "VERIFY" ? "?" : s.affiliation === "VAC" ? "0" : s.affiliation;
      if (w >= 11) { const two = h > 24 && w >= 13, px = Math.min(w * 0.6, 15 + k * 2); if (two) text(code, x + w / 2, y + h * 0.33, px, ink, 800); text(String(s.num), x + w / 2, y + h * (two ? 0.7 : 0.54), px, ink, 700); }
      if (lit) { const br = Math.max(3, Math.min(9, w * 0.34)), by_ = y - br * 0.2 + (calm ? 0 : Math.abs(Math.sin(t / 380 + b.x)) * -3 * Math.min(1, k)); g.fillStyle = "#FFC21A"; g.beginPath(); g.arc(x + w - br * 0.3, by_, br, 0, 7); g.fill(); if (br > 3.8) text(a === "queued" ? "↑" : "✓", x + w - br * 0.3, by_ + br * 0.12, br * 1.6, "#0B2A86", 800); }
      else if (a === "revisit" && w > 8) text("!", x + w / 2, y - 6, 13, "#C2410C", 800);
      g.globalAlpha = 1;
    }
    stops.forEach((b, i) => { const x = X(b.x + b.w / 2), y = Y(b.y + b.h) + 4; g.fillStyle = "#6D28D9"; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); text(String(i + 1), x, y + 1, 11, "#fff", 800); });
    const f = box(focus) ?? box(hit);
    for (const u of f ? stalls.filter((s) => s.unit_of === f.id || (by.get(f.id)?.unit_of === s.id)) : []) { const b = box(u.id); if (b) { g.strokeStyle = "#E5197D"; g.lineWidth = 3; rr(X(b.x) - 4, Y(b.y) - 4, b.w * k + 8, b.h * k + 8, 7); g.stroke(); } }
    if (f) { const x = X(f.x + f.w / 2), y = Y(f.y) - 4; g.strokeStyle = "#E5197D"; g.lineWidth = 3; rr(X(f.x) - 4, Y(f.y) - 4, f.w * k + 8, f.h * k + 8, 7); g.stroke();
      g.fillStyle = "#E5197D"; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x - 5, y - 13, x - 15, y - 17, x - 15, y - 29); g.arc(x, y - 29, 15, Math.PI, 0); g.bezierCurveTo(x + 15, y - 17, x + 5, y - 13, x, y); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(x, y - 29, 6, 0, 7); g.fill();
      g.font = '800 14px "Baloo 2 Variable",sans-serif'; const tw = g.measureText(f.id).width + 18; g.fillStyle = "#0B2A86"; rr(x - tw / 2, y - 72, tw, 23, 11); g.fill(); text(f.id, x, y - 60, 14, "#fff", 800); }
    if (at) { // the judge
      const m = (me.current ??= { x: at.x, y: at.y }); m.x += (at.x - m.x) * (calm ? 1 : 0.12); m.y += (at.y - m.y) * (calm ? 1 : 0.12); moving = true;
      const x = X(m.x), y = Y(m.y), p = calm ? 0.5 : (t / 1500) % 1;
      g.fillStyle = "rgba(21,101,255,.13)"; g.beginPath(); g.arc(x, y, Math.min(260, Math.max(16, at.r * k)), 0, 7); g.fill();
      g.strokeStyle = `rgba(21,101,255,${0.7 * (1 - p)})`; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 10 + p * 24, 0, 7); g.stroke();
      g.fillStyle = "#fff"; g.beginPath(); g.arc(x, y, 12, 0, 7); g.fill(); g.fillStyle = "#1565FF"; g.beginPath(); g.arc(x, y, 8.5, 0, 7); g.fill();
      g.fillStyle = "#1565FF"; rr(x - 19, y + 16, 38, 19, 9); g.fill(); text("You", x, y + 26, 12, "#fff", 800);
    } else me.current = null;
    if (pop && !calm) { const b = box(pop.id)!, e = (t - pop.t) / 1000, x0 = X(b.x + b.w / 2), y0 = Y(b.y + b.h / 2); moving = true;
      for (let i = 0; i < 70; i++) { const an = i * 2.399, v = 90 + ((i * 53) % 150), x = x0 + Math.cos(an) * v * e, y = y0 + Math.sin(an) * v * e - 90 * e + 170 * e * e; g.globalAlpha = Math.max(0, 1 - e / 1.7); g.save(); g.translate(x, y); g.rotate(an + e * 7); g.fillStyle = PARTY[i % 6]; g.fillRect(-4, -2.5, 8, 5); g.restore(); } g.globalAlpha = 1; }
    return moving && !(calm && !pop);
  };
  dirty.current = true;
  useEffect(() => {
    let id = 0, last = 0, alive = true;
    const tick = (t: number) => {
      if (!alive) return; id = requestAnimationFrame(tick);
      if (!cv.current?.clientWidth || !view.current.k) return;
      const to = goal.current, v = view.current;
      if (to) { const e = 0.16; v.x += (to.x - v.x) * e; v.y += (to.y - v.y) * e; v.k += (to.k - v.k) * e; if (Math.abs(to.k - v.k) < 0.002 && Math.hypot(to.x - v.x, to.y - v.y) < 0.4) goal.current = null; dirty.current = true; }
      if (!dirty.current && t - last < 32) return; // 30 pictures a second is enough and spares the battery
      last = t; const again = paint.current(t); dirty.current = false;
      if (!again) last = Infinity;
      if (own) kept = { ...v }; cv.current.dataset.k = v.k.toFixed(2);
    };
    id = requestAnimationFrame(tick);
    const ro = new ResizeObserver(() => { dirty.current = true; }); ro.observe(cv.current!);
    document.fonts?.ready.then(() => { dirty.current = true; });
    return () => { alive = false; cancelAnimationFrame(id); ro.disconnect(); };
  }, [own]);

  // ---- fingers, mouse, wheel ----
  useEffect(() => {
    const c = cv.current!, pts = new Map<number, { x: number; y: number }>(); let moved = 0, multi = false, t0 = 0;
    const xy = (e: PointerEvent | WheelEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const down = (e: PointerEvent) => { c.setPointerCapture(e.pointerId); if (!pts.size) { moved = 0; multi = false; t0 = e.timeStamp; } pts.set(e.pointerId, xy(e)); if (pts.size > 1) multi = true; goal.current = null; };
    const move = (e: PointerEvent) => {
      const a = pts.get(e.pointerId); if (!a) return; const n = xy(e), v = view.current, other = [...pts].find(([i]) => i !== e.pointerId)?.[1];
      if (other) {
        const d0 = Math.hypot(a.x - other.x, a.y - other.y) || 1, d1 = Math.hypot(n.x - other.x, n.y - other.y) || 1, m0 = { x: (a.x + other.x) / 2, y: (a.y + other.y) / 2 }, m1 = { x: (n.x + other.x) / 2, y: (n.y + other.y) / 2 };
        const k = Math.min(KMAX, Math.max(KMIN, (v.k * d1) / d0)); view.current = { x: v.x + m0.x / v.k - m1.x / k, y: v.y + m0.y / v.k - m1.y / k, k };
      } else { view.current = { ...v, x: v.x - (n.x - a.x) / v.k, y: v.y - (n.y - a.y) / v.k }; }
      moved += Math.hypot(n.x - a.x, n.y - a.y); if (moved > 8) setFollow(false); pts.set(e.pointerId, n); dirty.current = true;
      const s = view.current, { w, h } = size(); s.x = Math.min(W - 40 / s.k, Math.max(40 / s.k - w / s.k, s.x)); s.y = Math.min(H - 40 / s.k, Math.max(40 / s.k - h / s.k, s.y));
    };
    const up = (e: PointerEvent) => {
      const p = pts.get(e.pointerId); pts.delete(e.pointerId);
      if (!p || e.type === "pointercancel" || multi || moved > 8 || e.timeStamp - t0 > 700) return;
      const v = view.current, wx = v.x + p.x / v.k, wy = v.y + p.y / v.k; let best = "", d = 13 / v.k;
      for (const b of boxes) { const q = Math.hypot(Math.max(b.x - wx, 0, wx - b.x - b.w), Math.max(b.y - wy, 0, wy - b.y - b.h)); if (q < d) { d = q; best = b.id; if (!q) break; } }
      if (best) onPick(by.get(best)!);
    };
    const wheel = (e: WheelEvent) => { if (!own && !e.ctrlKey) return; e.preventDefault(); const p = xy(e); view.current = zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), p.x, p.y); goal.current = null; dirty.current = true; };
    c.addEventListener("pointerdown", down); c.addEventListener("pointermove", move); c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up); c.addEventListener("wheel", wheel, { passive: false });
    return () => { c.removeEventListener("pointerdown", down); c.removeEventListener("pointermove", move); c.removeEventListener("pointerup", up); c.removeEventListener("pointercancel", up); c.removeEventListener("wheel", wheel); };
  });

  return (
    <div className={`gmap ${own ? "own" : ""}`}>
      <div className="gfind">
        <input aria-label="Find a stall on the map" placeholder="Find stall, e.g. D-07" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { const s = by.get(hit); if (s) { setQ(""); onPick(s); } } }} />
        <button aria-pressed={theme} onClick={() => setTheme(!theme)} aria-label={`Theme stalls ${themes.length} of 8`}>★ {themes.length}/8</button>
        <button aria-pressed={key} onClick={() => setKey(!key)}>Key</button>
      </div>
      {theme && <ul className="list themes">{DISTRICTS.map((d) => { const s = themes.find((t) => t.theme_district === d); return (
        <li key={d}><button disabled={!s} onClick={() => s && onPick(s)}><b style={{ background: COLORS[d] }}>{d}</b> {NAMES[d]} · {s ? `★ ${unitName(s, stalls)}` : "Location pending verification"}</button></li>); })}</ul>}
      {key && <p className="legend">
        {status && <><span><i className="k-done" />Scored (moving)</span><span><i className="k-wait" />Not scored (still)</span><span><i className="k-rev" />! Revisit</span></>}
        {[...DISTRICTS, "TU", "VS", "VERIFY"].map((d) => <span key={d}><i style={{ background: COLORS[d] }} />{d === "VERIFY" ? "?" : d} {NAMES[d]}</span>)}
        <span><i style={{ background: "#D5D9E3" }} />Not assessed</span><span>★ District theme stall</span></p>}
      <div className="gview">
        <canvas ref={cv} tabIndex={0} role="application" data-done={done} aria-label={`Ground map. ${done} stalls scored. Use the Stalls list for a text version.`}
          onKeyDown={(e) => { const v = view.current, d = 60 / v.k, m: Record<string, View> = { ArrowLeft: { ...v, x: v.x - d }, ArrowRight: { ...v, x: v.x + d }, ArrowUp: { ...v, y: v.y - d }, ArrowDown: { ...v, y: v.y + d }, "+": zoom(1.4), "=": zoom(1.4), "-": zoom(1 / 1.4) }; if (m[e.key]) { e.preventDefault(); go(m[e.key]); } }} />
        <div className="gbtn">
          <button aria-label="Zoom in" onClick={() => go(zoom(1.5))}>+</button><button aria-label="Zoom out" onClick={() => go(zoom(1 / 1.5))}>−</button>
          <button aria-label="Show the whole ground" onClick={() => { setFollow(false); go(whole()); }}><svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /></svg></button>
          {live && <button aria-label="Go to my location" aria-pressed={follow && !!at} className="loc" onClick={() => { if (live.state === "denied") live.retry(); setFollow(true); if (at) go(centre(at.x, at.y, Math.max(1.2, view.current.k))); }}><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg></button>}
        </div>
        {live && <p className={`gps ${at ? "on" : ""}`} role="status">{live.state === "denied" ? "Location is off. Allow it in your browser, then tap the target button." : at ? `Live · near ${live.near ?? "the ground"} (±${live.acc} m)` : live.state === "on" ? live.ready ? "You are away from the fair ground." : "Location found. The blue dot appears after you score two stalls that are far apart." : "Finding your location…"}</p>}
      </div>
    </div>
  );
}
