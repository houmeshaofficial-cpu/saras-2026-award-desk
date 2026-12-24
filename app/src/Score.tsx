import { useEffect, useState, type CSSProperties } from "react";
import { NAMES, COLORS, store, type Stall } from "./lib";
import { Ring, Pin } from "./ui";

export const COMMON = [["Product display", "Layout, visibility, clarity of product information"], ["Product variety", "Range, uses and availability"], ["Innovation and packaging", "Originality, protection, packaging quality"], ["Pricing", "Displayed price and reasonable value"]];
export const PRES = [["Presentation and decoration", "Highlights products effectively"], ["Arrangement of products", "Logical grouping, easy browsing"], ["Visibility and access", "Easy to see and reach"], ["Product information and prices", "Readable labels and prices"], ["Overall customer appeal", "Ease of browsing and comparing"]];
export const PRODUCT = [["Innovation and uniqueness", ""], ["Packaging quality and appeal", ""], ["Labelling and branding", ""], ["Pricing and value for money", ""], ["Marketability", ""]];
const ORIGINS = [["SHG-made", "SHG-made"], ["Resale", "Resale of finished goods"], ["Mixed", "Mixed"], ["Pending", "Pending verification"]];
export type Marks = (number | null)[];
export const blank = (n: number): Marks => Array(n).fill(null);
export const total = (m: Marks) => m.reduce<number>((a, b) => a + (b ?? 0), 0);
export const full = (m: Marks) => m.every((x) => x !== null);

export function Criteria({ list, value, set, id }: { list: string[][]; value: Marks; set: (m: Marks) => void; id: string }) {
  return <>{list.map(([name, hint], i) => (
    <fieldset key={name} className={`crit ${value[i] === null ? "" : "set"}`}>
      <legend>{name}{value[i] !== null && <b className="val" key={value[i]}>{value[i]}</b>} <small>{hint}</small></legend>
      <div className="marks">{Array.from({ length: 11 }, (_, v) => (
        <label key={v} className={value[i] === v ? "on" : value[i] !== null && v < value[i]! ? "under" : ""}>
          <input type="radio" name={`${id}-${i}`} checked={value[i] === v} onChange={() => set(value.map((x, j) => (j === i ? v : x)))} />{v}
        </label>))}</div>
    </fieldset>))}</>;
}

export type Entry = { key: string; name: string; sub: string };
export function Remarks({ id, value, set }: { id: string; value: string; set: (v: string) => void }) {
  return <section className="remarks"><label htmlFor={`r-${id}`}>Remarks <small>optional</small></label>
    <textarea id={`r-${id}`} rows={3} maxLength={1000} placeholder="Anything the committee should know" value={value} onChange={(e) => set(e.target.value)} /></section>;
}
type Draft = { common: Record<string, { c: Marks; origin: string; reason: string }>; pres: Marks; remarks?: string };

export default function ScoreStall({ stall, title, entries, uid, baseVersion, initial, onSubmit, onBack, onSkip, onWhere }: {
  stall: Stall; title: string; entries: Entry[]; uid: string; baseVersion: number; initial?: Draft; onBack: () => void;
  onSubmit: (args: Record<string, unknown>) => void; onSkip: (reason: string) => void; onWhere: () => void;
}) {
  const key = `desk:${uid}:draft:${stall.id}`;
  const [d, setD] = useState<Draft>(() => store.get<Draft>(key, initial ?? { common: {}, pres: blank(5) }));
  const [err, setErr] = useState("");
  useEffect(() => { if (Object.keys(d.common).length || d.pres.some((x) => x !== null) || d.remarks) store.set(key, d); }, [d, key]);
  useEffect(() => setErr(""), [d]);
  const get = (k: string) => d.common[k] ?? { c: blank(4), origin: "", reason: "" };
  const put = (k: string, p: Partial<Draft["common"][string]>) => setD((o) => ({ ...o, common: { ...o.common, [k]: { ...(o.common[k] ?? { c: blank(4), origin: "", reason: "" }), ...p } } }));
  const missing = entries.reduce((n, e) => n + get(e.key).c.filter((x) => x === null).length + (get(e.key).origin ? 0 : 1), 0) + d.pres.filter((x) => x === null).length;

  const all = entries.length * 5 + 5;
  const submit = () => {
    const noReason = entries.find((e) => !["", "SHG-made"].includes(get(e.key).origin) && !get(e.key).reason.trim());
    if (missing) return setErr(`${missing} item(s) still blank. Every mark and origin is required.`);
    if (noReason) return setErr(`Write the reason for the origin choice of ${noReason.name}.`);
    onSubmit({ p_idem: crypto.randomUUID(), p_stall: stall.id, p_pres: d.pres, p_base_version: baseVersion, p_remarks: (d.remarks ?? "").trim(),
      p_common: entries.map((e) => ({ key: e.key, c: get(e.key).c, origin: get(e.key).origin, reason: get(e.key).reason.trim() })) });
  };

  return (
    <main className="score">
      <header className="hero" style={{ "--c": COLORS[stall.affiliation] } as CSSProperties}>
        <div className="herobar"><button onClick={onBack}>← Map</button><button onClick={onWhere}><Pin /> Where is this?</button></div>
        <h2>{title}<span className="chip">{NAMES[stall.affiliation]}{stall.state && ` · ${stall.state}`}</span>{stall.is_theme && <span className="gold-chip">★ {stall.theme_district} DISTRICT THEME STALL</span>}</h2>
        <p>{stall.size} ft · Counts for: {stall.is_theme ? "District, Best Stall" : stall.affiliation === "TU" ? "TULM, Best Stall" : stall.affiliation === "VS" ? "Best State, Best Stall" : "District, Block, SHG, Best Stall"}</p>
        <progress max={all} value={all - missing} aria-label={`${all - missing} of ${all} filled`} />
      </header>
      {!entries.length && <p className="warn">No SHG is mapped to this stall. Ask the admin to fix the roster.</p>}
      {entries.map((e) => { const v = get(e.key); return (
        <section key={e.key}>
          <div className="sec"><div><h3>{e.name}</h3><small>{e.sub}</small><p>Common assessment</p></div><Ring v={total(v.c)} of={40} /></div>
          <Criteria id={e.key} list={COMMON} value={v.c} set={(c) => put(e.key, { c })} />
          <fieldset className="crit"><legend>Product origin (check, no marks) <small>Bought raw materials are fine</small></legend>
            <div className="origins">{ORIGINS.map(([val, text]) => <label key={val} className={v.origin === val ? "on" : ""}><input type="radio" name={`o-${e.key}`} checked={v.origin === val} onChange={() => put(e.key, { origin: val })} />{text}</label>)}</div>
            {v.origin && v.origin !== "SHG-made" && <input placeholder="Reason (required)" value={v.reason} onChange={(x) => put(e.key, { reason: x.target.value })} />}
          </fieldset>
        </section>); })}
      <section>
        <div className="sec"><div><h3>Best Stall</h3><small>whole stall, once</small><p>Presentation</p></div><Ring v={total(d.pres)} of={50} /></div>
        <Criteria id="pres" list={PRES} value={d.pres} set={(pres) => setD((o) => ({ ...o, pres }))} />
      </section>
      <Remarks id="stall" value={d.remarks ?? ""} set={(remarks) => setD((o) => ({ ...o, remarks }))} />
      <p className="skip">Cannot assess now?{" "}
        {["Stall closed", "Wrong listing", "Members absent"].map((r) => <button key={r} onClick={() => onSkip(r)}>{r}</button>)}</p>
      <footer>
        {err && <p className="warn" role="alert">{err}</p>}
        <button className="where" aria-label="See where this stall is on the map" onClick={onWhere}><Pin /><small>Map</small></button>
        <span>{entries.map((e) => `${total(get(e.key).c)}/40`).join(" · ")} · Stall {total(d.pres)}/50<small>{missing ? `${missing} left to fill` : "Ready to submit"}</small></span>
        <button className="primary" disabled={!entries.length} onClick={submit}>Submit</button>
      </footer>
    </main>
  );
}
