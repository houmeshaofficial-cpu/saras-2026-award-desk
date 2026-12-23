import { useEffect, useMemo, useRef, useState } from "react";
import { COLORS, NAMES, DISTRICTS, type Stall, type Settings } from "./lib";
import { layout, project, W, W0, W1 } from "./layout";

export type Status = "pending" | "done" | "queued" | "revisit" | "none";
const MARK: Record<Status, string> = { pending: "", done: "✓", queued: "⇪", revisit: "!", none: "" };

export default function GroundMap({ stalls, status, next, onPick, cal = [] }: {
  stalls: Stall[]; status?: (id: string) => Status; next?: string; onPick: (s: Stall) => void; cal?: Settings["calibration"];
}) {
  const { boxes, labels, H } = useMemo(() => layout(stalls), [stalls]);
  const by = useMemo(() => new Map(stalls.map((s) => [s.id, s])), [stalls]);
  const [zoom, setZoom] = useState(() => (window.innerWidth < 600 ? 0.7 : 1)), [themeOnly, setThemeOnly] = useState(false), [q, setQ] = useState("");
  const [dot, setDot] = useState<{ x: number; y: number; acc: number } | null>(null), [gps, setGps] = useState("");
  const watch = useRef<number | null>(null), view = useRef<HTMLDivElement>(null);
  useEffect(() => () => { if (watch.current !== null) navigator.geolocation.clearWatch(watch.current); }, []);
  useEffect(() => { // bring the next stall into view
    const b = boxes.find((x) => x.id === next), v = view.current;
    if (b && v) v.scrollTo({ left: b.x * zoom - v.clientWidth / 2, top: b.y * zoom - v.clientHeight / 2 });
  }, [next, boxes, zoom]);

  const locate = () => {
    if (!("geolocation" in navigator)) return setGps("This device has no location service. Use search.");
    if (watch.current !== null) { navigator.geolocation.clearWatch(watch.current); watch.current = null; setDot(null); setGps(""); return; }
    setGps("Finding location…");
    watch.current = navigator.geolocation.watchPosition((p) => {
      const at = project(cal, p.coords.latitude, p.coords.longitude), acc = Math.round(p.coords.accuracy);
      if (!at) return setGps(`Location found (±${acc} m) but the map is not calibrated yet. Use search.`);
      const m = cal.length ? Math.hypot(cal[1].x - cal[0].x, cal[1].y - cal[0].y) / Math.max(1, Math.hypot((cal[1].lat - cal[0].lat) * 111320, (cal[1].lng - cal[0].lng) * 102000)) : 1;
      setDot({ ...at, acc: acc * m }); setGps(`You are near the blue dot (±${acc} m). GPS cannot tell which stall you are at.`);
    }, () => setGps("Location is unavailable or denied. Use search."), { enableHighAccuracy: true, maximumAge: 5000 });
  };
  const hit = q.trim().toUpperCase().replace(/^([A-Z])-?(\d)$/, "$1-0$2").replace(/^([A-Z])(\d\d)$/, "$1-$2");
  const themes = stalls.filter((s) => s.is_theme);

  return (
    <div>
      <div className="bar">
        <input aria-label="Find a stall on the map" placeholder="Stall no. e.g. D-07" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { const s = by.get(hit); if (s) onPick(s); } }} />
        <button onClick={() => setZoom((z) => Math.max(0.3, z - 0.2))} aria-label="Zoom out">−</button>
        <button onClick={() => setZoom((z) => Math.min(2.4, z + 0.2))} aria-label="Zoom in">+</button>
        <button onClick={locate}>◎ Locate me</button>
        <button aria-pressed={themeOnly} onClick={() => setThemeOnly(!themeOnly)}>★ Theme stalls ({themes.length}/8)</button>
      </div>
      {gps && <p className="note" role="status">{gps}</p>}
      {themeOnly && <ul className="list themes">{DISTRICTS.map((d) => { const s = themes.find((t) => t.theme_district === d); return (
        <li key={d}><button disabled={!s} onClick={() => s && onPick(s)}><b style={{ background: COLORS[d] }}>{d}</b> {NAMES[d]} · {s ? `★ ${s.id} · verified` : "Location pending verification"}</button></li>); })}</ul>}
      <div className="mapview" ref={view}>
        <svg width={W * zoom} height={H * zoom} viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Fair ground plan">
          <rect x={W0} y={10} width={W1 - W0} height={H - 66} className="walk" />
          <text className="cap" transform={`translate(${(W0 + W1) / 2},${H / 2}) rotate(-90)`}>CENTRAL WALKWAY</text>
          <text className="cap" x={(W0 + W1) / 2} y={H - 24}>▲ ENTRY</text>
          <text className="cap" x={W0 - 140} y={40}>TRLM PAVILION &amp; ADMIN</text><text className="cap" x={W1 + 140} y={40}>TRLM PAVILION &amp; ADMIN</text>
          {labels.map((l) => <text key={l.t} x={l.x} y={l.y} className="rowlab">{l.t}</text>)}
          {boxes.map((b) => {
            const s = by.get(b.id)!, st = status?.(b.id) ?? "none", out = !s.eligible;
            const dim = (themeOnly && !s.is_theme) || (!!q && hit !== s.id);
            const label = `${s.affiliation} ${s.id}${s.is_theme ? " theme stall" : ""}, ${out ? s.reason : st}`;
            return (
              <g key={b.id} className={`st ${st} ${out ? "out" : ""} ${dim ? "dim" : ""}`} tabIndex={0} role="button" aria-label={label}
                onClick={() => onPick(s)} onKeyDown={(e) => e.key === "Enter" && onPick(s)}>
                <title>{label}</title>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={3} fill={out ? "#E5E7EB" : COLORS[s.affiliation]} />
                <text x={b.x + b.w / 2} y={b.y + b.h / 2 - 3}>{s.affiliation === "VERIFY" ? "?" : s.affiliation === "VAC" ? "0" : s.affiliation}</text>
                <text x={b.x + b.w / 2} y={b.y + b.h / 2 + 9}>{MARK[st]}{s.num}</text>
                {next === s.id && <rect className="next" x={b.x - 3} y={b.y - 3} width={b.w + 6} height={b.h + 6} rx={5} />}
              </g>
            );
          })}
          {boxes.filter((b) => by.get(b.id)!.is_theme).map((b) => { const s = by.get(b.id)!; return (
            <g key={"t" + b.id} className="theme" onClick={() => onPick(s)}>
              <rect className="gold" x={b.x - 2} y={b.y - 2} width={b.w + 4} height={b.h + 4} rx={4} />
              <rect className="tag" x={b.x + b.w / 2 - 62} y={b.y - 17} width={124} height={14} rx={3} />
              <text x={b.x + b.w / 2} y={b.y - 7}>★ {s.theme_district} THEME · {s.id}</text>
            </g>); })}
          {dot && <g><circle cx={dot.x} cy={dot.y} r={Math.min(300, dot.acc)} className="acc" /><circle cx={dot.x} cy={dot.y} r={9} className="me" /></g>}
        </svg>
      </div>
      <p className="legend">
        {[...DISTRICTS, "TU", "VS", "VERIFY"].map((k) => <span key={k}><i style={{ background: COLORS[k] }} />{k === "VERIFY" ? "?" : k} {NAMES[k]}</span>)}
        <span><i style={{ background: "#E5E7EB" }} />Excluded / vacant</span><span className="goldkey">★ District Theme Stall</span><span>✓ done · ⇪ waiting to send · ! revisit</span>
      </p>
    </div>
  );
}
