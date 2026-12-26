import { isValidElement, useCallback, useEffect, useState, type ReactNode } from "react";
import { sb, all, rpc, photoUrl, f2, ist, store, NAMES, unitName, DISTRICTS, COLORS, type Profile, type Stall, type Shg, type Link, type Nom, type Settings } from "./lib";
import GroundMap from "./Map";
import { useLive } from "./live";
import { Emblem } from "./ui";
import { layout, serpentine } from "./layout";
import { buildRoster, compare } from "./roster";
import { AWARDS, workbook, backup, download, parseNominations, guessPhoto, recipients } from "./export";

const DASH = "https://script.google.com/macros/s/AKfycbzJGWFkvvbWJRQ7HqbS9SX8WDzevm07vumxwfrUj4g8SfJcvsFDJUbvwyaUwNv3L-Yk/exec";
type Row = Record<string, unknown>;
type Visit = { id: string; judge: string; stall_id: string; p: number[]; version: number; reopened: boolean; submitted_at: string; remarks?: string };
type All = { settings: Settings; stalls: Stall[]; shgs: Shg[]; links: Link[]; noms: Nom[]; profiles: Profile[]; assigns: { judge: string; stall_id: string; seq: number }[];
  visits: Visit[]; common: { visit_id: string; shg_key: string; c: number[]; origin: string; origin_reason: string }[];
  evals: { judge: string; nomination_id: string; m: number[]; reopened: boolean; remarks?: string }[]; launches: Row[]; skips: Row[];
  results: Record<string, Row[]>; issues: { discrepancy: Row[]; origin: Row[]; blocked: Row[]; reopened: number; testRows: number } };
async function loadAll(): Promise<All> {
  const [s, stalls, shgs, links, noms, profiles, assigns, visits, common, evals, launches, skips, results, issues] = await Promise.all([
    all<Settings>("settings", "roster_version"), all<Stall>("stalls", "id"), all<Shg>("shgs", "id"), all<Link>("stall_shgs", "stall_id,shg_id"), all<Nom>("nominations", "id"),
    all<Profile>("profiles", "login_id"), all<All["assigns"][number]>("assignments", "judge,stall_id"), all<Visit>("visits", "id"), all<All["common"][number]>("common_scores", "visit_id,shg_key"),
    all<All["evals"][number]>("product_evals", "judge,nomination_id"), all<Row>("launches", "id"), all<Row>("skips", "judge,stall_id"),
    rpc<All["results"]>("compute_results"), rpc<All["issues"]>("admin_issues")]);
  return { settings: s[0], stalls, shgs, links, noms, profiles, assigns, visits, common, evals, launches, skips, results, issues };
}
const TABS = ["Overview", "Map & Roster", "Judges & Assignments", "Nominations", "Launches & Verification", "Results", "Exports", "Audit"];

export default function Admin({ me, signOut }: { me: Profile; signOut: () => void }) {
  const [d, setD] = useState<All | null>(null), [tab, setTab] = useState(TABS[0]), [msg, setMsg] = useState("");
  const refresh = useCallback(() => loadAll().then(setD).catch((e) => setMsg(e.message)), []);
  useEffect(() => { refresh(); const t = setInterval(refresh, 30000); return () => clearInterval(t); }, [refresh]);
  const act = async (f: () => Promise<unknown>, ok = "Saved") => { setMsg("Working…"); try { await f(); setMsg(ok); await refresh(); } catch (e) { setMsg((e as Error).message); } };
  if (!d) return <main><p>{msg || "Loading…"}</p><button onClick={signOut}>Sign out</button></main>;
  const p = { d, act };
  return (
    <main className="admin">
      <header className="top"><Emblem /><div><b>Award Desk · Admin</b><small>{me.display_name} · roster v{d.settings.roster_version} {d.settings.roster_locked ? "🔒 locked" : "unlocked"} · {d.settings.test_mode ? "TEST MODE" : "LIVE"}</small></div>
        <button onClick={refresh}>↻ Refresh</button><button onClick={signOut}>Sign out</button></header>
      <nav>{TABS.map((t) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}</nav>
      {msg && <p className="note" role="status">{msg}</p>}
      {tab === "Overview" && <Overview {...p} />}
      {tab === "Map & Roster" && <Roster {...p} />}
      {tab === "Judges & Assignments" && <Judges {...p} />}
      {tab === "Nominations" && <Noms {...p} />}
      {tab === "Launches & Verification" && <Launches {...p} />}
      {tab === "Results" && <Results {...p} />}
      {tab === "Exports" && <Exports {...p} />}
      {tab === "Audit" && <AuditView />}
    </main>
  );
}
type P = { d: All; act: (f: () => Promise<unknown>, ok?: string) => Promise<void> };

const cell = (v: unknown): ReactNode => (typeof v === "boolean" ? (v ? "yes" : "no") : isValidElement(v) ? v : typeof v === "object" && v !== null ? JSON.stringify(v) : (v as ReactNode));
function Table({ rows, cols, max = 400 }: { rows: Row[]; cols?: string[]; max?: number }) {
  const [q, setQ] = useState("");
  const c = cols ?? Object.keys(rows[0] ?? {});
  const f = rows.filter((r) => !q || JSON.stringify(r).toLowerCase().includes(q.toLowerCase()));
  if (!rows.length) return <p className="note">Nothing here.</p>;
  return <><input placeholder={`Filter ${rows.length} rows`} value={q} onChange={(e) => setQ(e.target.value)} />
    <div className="scroll"><table><thead><tr>{c.map((k) => <th key={k}>{k}</th>)}</tr></thead>
      <tbody>{f.slice(0, max).map((r, i) => <tr key={i}>{c.map((k) => <td key={k}>{cell(r[k])}</td>)}</tr>)}</tbody></table></div></>;
}

function Overview({ d }: P) {
  const judges = d.profiles.filter((x) => x.role === "judge" && x.active);
  const st = d.results.stalls;
  const group = (label: string, key: (s: Row) => string[]) => {
    const m = new Map<string, { n: number; done: number; exp: number; got: number }>();
    st.forEach((s) => key(s).forEach((k) => { const v = m.get(k) ?? { n: 0, done: 0, exp: 0, got: 0 }; v.n++; v.done += s.complete ? 1 : 0; v.exp += Number(s.expected); v.got += Number(s.received); m.set(k, v); }));
    return <details><summary>Coverage by {label}</summary><Table rows={[...m].sort().map(([k, v]) => ({ [label]: k, "Stalls": v.n, "Marked": v.done, "Not marked": v.n - v.done, "Marks received": v.got }))} /></details>;
  };
  const blocksOf = (id: unknown) => [...new Set(d.links.filter((l) => l.stall_id === id).map((l) => d.shgs.find((h) => h.id === l.shg_id)!).filter((h) => h.block).map((h) => `${h.affiliation} · ${h.block}`))];
  const done = st.filter((s) => s.complete).length;
  return <>
    <div className="cards">{[["Stalls in the final list", st.length], ["Marked", done], ["Not marked yet", st.length - done], ["Marks received", st.reduce((a, s) => a + Number(s.received), 0)], ["Products marked", `${new Set(d.evals.map((e) => e.nomination_id)).size} / ${d.noms.length}`], ["Roster problems", d.issues.blocked.length], ["Marks ≥3 apart", d.issues.discrepancy.length], ["Origin flags", d.issues.origin.length]].map(([t, v]) => <div key={t as string}><b>{v}</b><small>{t}</small></div>)}</div>
    <h3>Judges</h3>
    <Table rows={judges.map((j) => { const all = d.visits.filter((x) => x.judge === j.user_id), inList = new Set(st.map((x) => String(x.id))), v = all.filter((x) => inList.has(x.stall_id) && !x.reopened), last = all.map((x) => x.submitted_at).sort().pop(), pr = d.evals.filter((e) => e.judge === j.user_id).length; return { Judge: j.display_name, Status: all.length || pr ? "Present" : "Absent", "Stalls marked": `${v.length}/${st.length}`, "Marked outside the list": all.length - all.filter((x) => inList.has(x.stall_id)).length, Products: `${pr}/${d.noms.length}`, "Last submission": last ? ist(last) : "none" }; })} />
    <p className="note">Submissions still queued on a judge's phone cannot be seen here until that phone reconnects. Ask each judge to check “0 queued” at the end of every session.</p>
    {group("district / group", (s) => [NAMES[s.affiliation as string]])}
    {group("row", (s) => [String(s.id).split("-")[0]])}
    {group("block", (s) => blocksOf(s.id))}
    <details><summary>Revisit notes ({d.skips.length})</summary><Table rows={d.skips.map((s) => ({ Judge: d.profiles.find((x) => x.user_id === s.judge)?.display_name, Stall: s.stall_id, Reason: s.reason, At: ist(s.at as string) }))} /></details>
    {(() => { const who = (id: string) => d.profiles.find((x) => x.user_id === id)?.display_name ?? "";
      const said = [...d.visits.filter((v) => v.remarks).map((v) => ({ For: d.stalls.filter((x) => x.id === v.stall_id).map((x) => unitName(x, d.stalls))[0], Judge: who(v.judge), Remarks: v.remarks })), ...d.evals.filter((e) => e.remarks).map((e) => ({ For: `${e.nomination_id} · ${d.noms.find((n) => n.id === e.nomination_id)?.product ?? ""}`, Judge: who(e.judge), Remarks: e.remarks }))];
      return <details><summary>Judges' remarks ({said.length})</summary>{said.length ? <Table rows={said} /> : <p>No remarks yet.</p>}</details>; })()}
    <details open={!!d.issues.blocked.length}><summary>Roster problems ({d.issues.blocked.length})</summary><Table rows={d.issues.blocked} /></details>
    <details><summary>Judges differ by 3 or more on a criterion ({d.issues.discrepancy.length})</summary><Table rows={d.issues.discrepancy} /></details>
    <details><summary>Product origin flags ({d.issues.origin.length})</summary><Table rows={d.issues.origin} /></details>
  </>;
}

function Roster({ d, act }: P) {
  const [preview, setPreview] = useState<ReturnType<typeof buildRoster> | null>(null), [sel, setSel] = useState<Stall | null>(null), [note, setNote] = useState("");
  const locked = d.settings.roster_locked;
  const [gps, setGps] = useState(false), live = useLive(d.stalls, d.settings.calibration, "admin", gps);
  const count = (rows: { affiliation: string }[]) => Object.entries(rows.reduce<Record<string, number>>((a, s) => ({ ...a, [s.affiliation]: (a[s.affiliation] ?? 0) + 1 }), {})).map(([k, v]) => `${k} ${v}`).join(" · ");
  const fetchDash = () => act(async () => { const j = await (await fetch(`${DASH}?t=${Date.now()}`)).json(); setPreview(buildRoster(j)); }, "Preview ready. Check it, then import.");
  const shared = d.stalls.filter((s) => d.links.filter((l) => l.stall_id === s.id).length > 1);
  return <>
    <div className="bar">
      <button disabled={locked} onClick={fetchDash}>Read the SARAS dashboard (preview)</button>
      <button onClick={() => { const why = locked ? prompt("Reason for unlocking the roster:") : ""; if (locked && !why) return; act(() => rpc("admin_settings", { p: { roster_locked: !locked }, p_reason: why })); }}>{locked ? "Unlock roster" : "Validate and lock roster"}</button>
    </div>
    {preview && <div className="sheet"><h3>Import preview</h3><p>{preview.stalls.length} stalls · {preview.stalls.filter((s) => s.eligible).length} eligible · {count(preview.stalls)}<br />{preview.shgs.length} stall–SHG records. Existing stalls are not overwritten. Member names and phone numbers are not imported.</p>
      <details><summary>{preview.warnings.length} warnings</summary><ul>{preview.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></details>
      {!!d.stalls.length && (() => { const diff = compare(preview, d.stalls, (id) => d.links.filter((l) => l.stall_id === id).map((l) => d.shgs.find((h) => h.id === l.shg_id)?.name ?? "")); return diff.length ? <><p className="warn">{diff.length} stall(s) differ from the dashboard. Tap the stall on the map below to correct it.</p><Table rows={diff} /></> : <p className="note"><b>All {preview.stalls.length} stalls match the dashboard.</b></p>; })()}
      <button className="primary" onClick={() => act(() => rpc("admin_import_roster", { p_stalls: preview.stalls, p_shgs: preview.shgs }), "Imported").then(() => setPreview(null))}>Import into the Award Desk</button></div>}
    <p>{d.stalls.length} stalls · {d.stalls.filter((s) => s.eligible).length} eligible · {count(d.stalls)} · {shared.length} shared stalls</p>
    <h3>District theme stalls ({d.stalls.filter((s) => s.is_theme).length}/8)</h3>
    <div className="scroll"><table><thead><tr><th>District</th><th>Stall</th><th>Confirmed by (source)</th><th>Verified</th><th></th></tr></thead><tbody>
      {DISTRICTS.map((c) => { const s = d.stalls.find((x) => x.theme_district === c); return <tr key={c}><td><b style={{ color: COLORS[c] }}>{c}</b> {NAMES[c]}</td><td>{s ? unitName(s, d.stalls) : "Location pending verification"}</td><td>{s?.theme_source}</td><td>{s?.theme_verified_at ? `${ist(s.theme_verified_at)} · ${d.profiles.find((x) => x.user_id === (s as unknown as Row).theme_verified_by)?.display_name ?? ""}` : ""}</td>
        <td><button disabled={locked} onClick={() => { const id = prompt(`Physical stall number of the ${NAMES[c]} theme stall (blank to remove):`, s?.id ?? ""); if (id === null) return; const src = id ? prompt("Who confirmed it, and how? (e.g. organiser ground plan, name, date)") : ""; if (id && !src) return; act(() => rpc("admin_theme", { p_district: c, p_stall: id.trim().toUpperCase(), p_source: src })); }}>Set</button>{s && <button disabled={locked} onClick={() => { const old = d.stalls.find((x) => x.unit_of === s.id), id = prompt(`Second stall scored together with ${s.id} (blank to separate):`, old?.id ?? ""); if (id === null || (!id.trim() && !old)) return; act(() => rpc("admin_pair", { p_main: id.trim() ? s.id : "", p_partner: id.trim().toUpperCase() || old!.id, p_reason: "Admin" })); }}>Join</button>}</td></tr>; })}
    </tbody></table></div>
    {sel && <StallEdit key={sel.id} s={d.stalls.find((x) => x.id === sel.id)!} d={d} act={act} close={() => setSel(null)} />}
    <p className="note">Tap a stall to see or correct it.</p>
    <button aria-pressed={gps} onClick={() => setGps(!gps)}>◎ Check live location</button>
    <GroundMap stalls={d.stalls} onPick={setSel} live={gps ? live : undefined} />
    <details><summary>Location calibration ({d.settings.calibration.length} points, 3 or more needed)</summary>
      <p className="note">Stand at a known spot (entry, a row end), then tap the button and type the stall you are beside.</p>
      <input placeholder="Stall you are beside, e.g. A-12" value={note} onChange={(e) => setNote(e.target.value.toUpperCase())} />
      <button onClick={() => navigator.geolocation.getCurrentPosition((pos) => {
        const b = layout(d.stalls).boxes.find((x) => x.id === note);
        if (!b) return alert("Type a stall number first"); 
        const at = { lat: pos.coords.latitude, lng: pos.coords.longitude, x: b.x + b.w / 2, y: b.y + b.h / 2, label: `${note} ±${Math.round(pos.coords.accuracy)}m` };
        act(() => rpc("admin_settings", { p: { calibration: [...d.settings.calibration, at] } }));
      }, () => alert("Location not available"), { enableHighAccuracy: true })}>Record this point</button>
      <button onClick={() => act(() => rpc("admin_settings", { p: { calibration: [] } }))}>Clear points</button>
      <ul>{d.settings.calibration.map((c, i) => <li key={i}>{c.label}</li>)}</ul></details>
  </>;
}
function StallEdit({ s, d, act, close }: { s: Stall; d: All; act: P["act"]; close: () => void }) {
  const names = d.links.filter((l) => l.stall_id === s.id).map((l) => d.shgs.find((h) => h.id === l.shg_id)!);
  const [aff, setAff] = useState(s.affiliation), [el, setEl] = useState(s.eligible), [state, setState] = useState(s.state), [reason, setReason] = useState(s.reason), [why, setWhy] = useState("");
  const [list, setList] = useState(names.map((n) => `${n.name} | ${n.block}`).join("\n"));
  return <div className="sheet"><h3>{s.id} {s.is_theme && `★ ${s.theme_district} theme`}</h3>
    <label>Affiliation<select value={aff} onChange={(e) => setAff(e.target.value)}>{Object.entries(NAMES).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select></label>
    {aff === "VS" && <label>State<input value={state} onChange={(e) => setState(e.target.value)} /></label>}
    <label className="inline"><input type="checkbox" checked={el} onChange={(e) => setEl(e.target.checked)} /> Eligible for judging</label>
    {!el && <label>Reason shown to judges<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
    <label>SHGs, one per line: name | block<textarea rows={4} value={list} onChange={(e) => setList(e.target.value)} /></label>
    <label>Why this change (audit)<input value={why} onChange={(e) => setWhy(e.target.value)} /></label>
    <button disabled={d.settings.roster_locked || !why} onClick={() => act(async () => {
      await rpc("admin_stall", { p_id: s.id, p: { affiliation: aff, state, eligible: el, reason: el ? "" : reason || "Excluded by admin" }, p_reason: why });
      await rpc("admin_stall_shgs", { p_id: s.id, p: list.split("\n").map((l) => l.split("|")).filter((x) => x[0]?.trim()).map(([name, block]) => ({ name, block: block ?? "" })), p_reason: why });
    }).then(close)}>Save</button> <button onClick={close}>Close</button></div>;
}

async function fn(body: Row) {
  const { data, error } = await sb.functions.invoke("admin-users", { body });
  if (error) { const t = await (error as { context?: Response }).context?.json?.().catch(() => null); throw new Error(t?.error ?? error.message); }
  return data as { login_id: string; password?: string };
}
function Judges({ d, act }: P) {
  const [names, setNames] = useState(""), [creds, setCreds] = useState<{ name: string; login_id: string; password: string }[]>([]), [mode, setMode] = useState("all");
  const judges = d.profiles.filter((x) => x.role === "judge");
  const active = judges.filter((j) => j.active);
  const eligible = serpentine(d.stalls.filter((s) => s.eligible));
  const panels = [...new Set(active.map((j) => j.panel || j.login_id))].sort();
  const create = () => act(async () => {
    let n = judges.length;
    for (const line of names.split("\n").filter((l) => l.trim())) {
      const [name, panel] = line.split("|").map((x) => x.trim());
      const login = `judge${String(++n).padStart(2, "0")}`;
      const r = await fn({ action: "create", login_id: login, display_name: name, panel: panel ?? "" });
      setCreds((c) => [...c, { name, login_id: r.login_id, password: r.password! }]);
    }
    setNames("");
  }, "Accounts created. Download the passwords now: they are not shown again.");
  const assign = () => act(async () => {
    const out: Row[] = [];
    active.forEach((j) => {
      let mine = eligible;
      if (mode === "panels") { const i = panels.indexOf(j.panel || j.login_id), size = Math.ceil(eligible.length / panels.length); mine = eligible.slice(i * size, (i + 1) * size); }
      mine.forEach((s, seq) => out.push({ judge: j.user_id, stall: s.id, seq }));
    });
    await rpc("admin_assign", { p: out });
  }, "Routes created");
  return <>
    <h3>Create judge accounts</h3>
    <p className="note">One per line: name or position | panel. Example: Director, ICA | Pair 1. Every judge gets an own login and a random password.</p>
    <textarea rows={5} value={names} onChange={(e) => setNames(e.target.value)} />
    <button disabled={!names.trim()} onClick={create}>Create accounts</button>
    {!!creds.length && <div className="sheet"><h3>Private handover — shown once</h3><Table rows={creds} />
      <button onClick={() => download("judge-credentials-PRIVATE.csv", "Name,Login ID,Password\n" + creds.map((c) => `"${c.name.replace(/"/g, '""')}",${c.login_id},${c.password}`).join("\n"))}>Download CSV</button>
      <button onClick={() => setCreds([])}>I have saved them</button></div>}
    <Table rows={judges.map((j) => ({ Login: j.login_id, Name: j.display_name, Panel: j.panel, Active: j.active, Assigned: d.assigns.filter((a) => a.judge === j.user_id).length, Actions: <>
      <button onClick={() => act(async () => { const r = await fn({ action: "reset", user_id: j.user_id }); setCreds((c) => [...c, { name: j.display_name, login_id: r.login_id, password: r.password! }]); }, "Password reset; see the handover box")}>Reset password</button>
      <button onClick={() => { const panel = prompt("Panel name:", j.panel); if (panel !== null) act(() => fn({ action: "update", user_id: j.user_id, panel })); }}>Panel</button>
      <button onClick={() => act(() => fn({ action: "update", user_id: j.user_id, active: !j.active }))}>{j.active ? "Deactivate" : "Activate"}</button></> }))} />
    <h3>Routes</h3>
    <label><select value={mode} onChange={(e) => setMode(e.target.value)}><option value="panels">Split stalls between panels (equal, adjacent stalls)</option><option value="all">Every judge scores every stall</option></select></label>
    <p>{eligible.length} eligible stalls · {active.length} active judges · {panels.length} panels → about <b>{mode === "all" ? eligible.length : Math.ceil(eligible.length / Math.max(1, panels.length))}</b> stalls per judge ({Math.round(((mode === "all" ? eligible.length : eligible.length / Math.max(1, panels.length)) * 3) / 6) / 10} hours at 3 minutes each).{mode === "panels" && " Note: panels may mark more or less strictly than each other."}</p>
    <button disabled={d.settings.assignments_locked || !active.length} onClick={() => { if (!d.assigns.length || confirm("Replace all current routes?")) assign(); }}>Create routes</button>
    <button onClick={() => { const why = d.settings.assignments_locked ? prompt("Reason for unlocking:") : ""; if (d.settings.assignments_locked && !why) return; act(() => rpc("admin_settings", { p: { assignments_locked: !d.settings.assignments_locked }, p_reason: why })); }}>{d.settings.assignments_locked ? "Unlock assignments" : "Lock assignments"}</button>
    <details><summary>Move one stall between judges</summary><Move d={d} act={act} /></details>
    <h3>Reopen a submission</h3><Reopen d={d} act={act} />
  </>;
}
function Move({ d, act }: P) {
  const [stall, setStall] = useState(""), [to, setTo] = useState<string[]>([]);
  return <><input placeholder="Stall number" value={stall} onChange={(e) => { const v = e.target.value.toUpperCase(); setStall(v); setTo(d.assigns.filter((a) => a.stall_id === v).map((a) => a.judge)); }} />
    {d.profiles.filter((x) => x.role === "judge" && x.active).map((j) => <label className="inline" key={j.user_id}><input type="checkbox" checked={to.includes(j.user_id)} onChange={(e) => setTo(e.target.checked ? [...to, j.user_id] : to.filter((x) => x !== j.user_id))} />{j.display_name}</label>)}
    <button disabled={d.settings.assignments_locked || !d.stalls.some((s) => s.id === stall && s.eligible)} onClick={() => act(() => rpc("admin_assign", { p: [...d.assigns.filter((a) => a.stall_id !== stall).map((a) => ({ judge: a.judge, stall: a.stall_id, seq: a.seq })), ...to.map((j) => ({ judge: j, stall, seq: 9999 }))] }))}>Save reviewers</button></>;
}
function Reopen({ d, act }: P) {
  const [j, setJ] = useState(""), [t, setT] = useState(""), [why, setWhy] = useState("");
  return <div className="bar"><select value={j} onChange={(e) => setJ(e.target.value)}><option value="">Judge…</option>{d.profiles.filter((x) => x.role === "judge").map((x) => <option key={x.user_id} value={x.user_id}>{x.display_name}</option>)}</select>
    <input placeholder="Stall or nomination ID" value={t} onChange={(e) => setT(e.target.value.toUpperCase())} /><input placeholder="Reason" value={why} onChange={(e) => setWhy(e.target.value)} />
    <button disabled={!j || !t || !why} onClick={() => act(() => rpc("admin_reopen", { p_judge: j, p_target: t, p_reason: why }), "Reopened. The original is kept in history.")}>Reopen</button></div>;
}

/** Finds the picture inside the plain dark frame a browser draws around an opened photo. */
function inside(img: ImageBitmap) {
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  const g = c.getContext("2d", { willReadFrequently: true })!; g.drawImage(img, 0, 0);
  const { data } = g.getImageData(0, 0, img.width, img.height), W = img.width, H = img.height;
  const dark = (x: number, y: number) => { const i = (y * W + x) * 4; return Math.abs(data[i] - 14) < 5 && Math.abs(data[i + 1] - 14) < 5 && Math.abs(data[i + 2] - 14) < 5; };
  const all_ = { x: 0, y: 0, w: W, h: H };
  if (![[2, 2], [W - 3, 2], [2, H - 3], [W - 3, H - 3]].some(([x, y]) => dark(x, y))) return all_;
  const line = (n: number, at: (i: number) => boolean) => { let k = 0; for (let i = 0; i < n; i += 3) if (at(i)) k++; return k > (n / 3) * 0.985; };
  let l = W >> 1, r = W >> 1, t = H >> 1, b = H >> 1;
  while (l > 0 && !line(H, (y) => dark(l - 1, y))) l--;
  while (r < W - 1 && !line(H, (y) => dark(r + 1, y))) r++;
  while (t > 0 && !line(r - l, (x) => dark(l + x, t - 1))) t--;
  while (b < H - 1 && !line(r - l, (x) => dark(l + x, b + 1))) b++;
  return r - l < W * 0.12 || b - t < H * 0.12 ? all_ : { x: l + 1, y: t + (t ? 1 : 0), w: r - l - 1, h: b - t - (t ? 1 : 0) };
}
async function compress(file: File): Promise<Blob> {
  const img = await createImageBitmap(file), a = inside(img), k = Math.min(1, 1600 / Math.max(a.w, a.h));
  const c = document.createElement("canvas"); c.width = Math.round(a.w * k); c.height = Math.round(a.h * k);
  c.getContext("2d")!.drawImage(img, a.x, a.y, a.w, a.h, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Could not read the photo"))), "image/jpeg", 0.88));
}
async function upload(id: string, file: File) {
  const path = `display/${id}-${Date.now()}.jpg`;
  const small = await compress(file);
  const a = await sb.storage.from("photos").upload(path, small, { contentType: "image/jpeg" });
  if (a.error) throw new Error(a.error.message);
  const b = await sb.storage.from("photos").upload(`original/${id}-${Date.now()}-${file.name.replace(/[^\w.]/g, "_")}`, file);
  if (b.error) throw new Error(b.error.message);
  return path;
}
function Noms({ d, act }: P) {
  const [staged, setStaged] = useState<ReturnType<typeof parseNominations> | null>(null), [edit, setEdit] = useState<{ district: string; official: string; slots: Partial<Nom>[] } | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => { d.noms.forEach((n) => n.photo_path && !urls[n.photo_path] && photoUrl(n.photo_path).then((u) => setUrls((o) => ({ ...o, [n.photo_path!]: u })))); }, [d.noms, urls]);
  const [shots, setShots] = useState<{ file: File; id: string }[]>([]);
  const save = (n: Row) => rpc("admin_nomination", { p: { ...n, stall_id: d.stalls.some((s) => s.id === n.stall_id) ? n.stall_id : "" } });
  const plain = (t: string) => t.toLowerCase().replace(/\b(trlm|shg|mahila|dal|self help group)\b/g, "").replace(/[^a-z0-9]/g, "");
  const check = (n: { shg_name: string; stall_id: string | null; district: string }) => {
    const s = d.stalls.find((x) => x.id === n.stall_id);
    if (!s) return { ok: false, t: n.stall_id ? `Stall ${n.stall_id} is not on the map` : "Stall number missing or not on the map" };
    if ((s.is_theme || s.unit_of) && s.affiliation === n.district) return { ok: true, t: `Shown at the district theme stall ${s.id}` };
    const l = d.links.filter((x) => x.stall_id === s.id).map((x) => d.shgs.find((h) => h.id === x.shg_id)!), names = l.map((h) => h.name).join(", ") || "no SHG";
    if (!l.some((h) => { const a = plain(h.name), b = plain(n.shg_name); return !!b && (a === b || (b.length > 3 && a.includes(b)) || (a.length > 3 && b.includes(a))); })) return { ok: false, t: `Stall ${s.id} is registered to ${names}` };
    return s.affiliation === n.district || s.affiliation === "VERIFY" ? { ok: true, t: `SHG and stall ${s.id} match the map` } : { ok: false, t: `Stall ${s.id} belongs to ${NAMES[s.affiliation]}` };
  };
  const Q = [["product", "Product name"], ["shg_name", "Producing SHG (full name)"], ["block", "Block"], ["stall_id", "Stall number"], ["unique_text", "What makes it unique?"]] as const;
  const of = (c: string, slot: number) => d.noms.find((x) => x.district === c && x.slot === slot);
  const attach = (n: Nom, f: File) => { if (f.size > 10e6) throw new Error(`${f.name} is over 10 MB`); return upload(n.id, f).then((photo_path) => save({ ...n, photo_path })); };
  const waiting = d.noms.filter((n) => !n.photo_path && n.photo_link), [pull, setPull] = useState("");
  const pullAll = () => act(async () => {
    const bad: string[] = [];
    for (const [i, n] of waiting.entries()) {
      setPull(`Bringing photo ${i + 1} of ${waiting.length}…`);
      try {
        const { data, error } = await sb.functions.invoke("form-photo", { body: { id: n.id } });
        if (error) throw new Error("the server did not answer");
        if (!(data instanceof Blob)) throw new Error(data?.reason ?? data?.error ?? "no photo");
        await attach(n, new File([data], `${n.id}-form.jpg`, { type: "image/jpeg" }));
      } catch (e) { bad.push(`${NAMES[n.district]} ${n.slot}: ${(e as Error).message}`); }
    }
    setPull(bad.length ? `${waiting.length - bad.length} photo(s) saved. Not saved: ${bad.join("; ")}` : `${waiting.length} photo(s) saved.`);
  });
  return <>
    <p>{d.noms.length} of 24 nominations · {d.noms.filter((n) => n.photo_path).length} with photo · {DISTRICTS.filter((c) => [1, 2, 3].every((k) => of(c, k))).length} of 8 districts complete</p>
    <details open={!d.noms.length}><summary>1. Bring in the district form responses</summary>
      <p className="note">Open the response sheet, press Ctrl+A then Ctrl+C, click in the box below and press Ctrl+V.</p>
      <textarea rows={3} placeholder="Paste the response sheet here" value="" onChange={(e) => setStaged(parseNominations(e.target.value))} />
      <label>Or choose the downloaded CSV file<input type="file" accept=".csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setStaged(parseNominations(await f.text())); e.target.value = ""; }} /></label></details>
    {staged && <div className="sheet"><h3>Preview: {staged.noms.length} nominations</h3><ul>{staged.problems.map((x) => <li key={x}>{x}</li>)}</ul>
      <Table rows={staged.noms.map((n) => ({ District: NAMES[n.district], "No.": n.slot, Product: n.product, SHG: n.shg_name, Block: n.block, Stall: n.stall_id, Unique: n.unique_text, "Nominating official": n.official, Check: check(n as unknown as Nom).t }))} />
      <button className="primary" disabled={!staged.noms.length} onClick={() => act(async () => { for (const n of staged.noms) await save(n); setStaged(null); }, "Nominations saved. Now add the photos.")}>Save these nominations</button><button onClick={() => setStaged(null)}>Cancel</button></div>}
    <details open={d.noms.some((n) => !n.photo_path)}><summary>2. Add the product photos ({d.noms.filter((n) => !n.photo_path).length} missing)</summary>
      <button className="primary" disabled={!waiting.length} onClick={pullAll}>Bring {waiting.length} photo(s) from the form</button>{pull && <p className="note" role="status">{pull}</p>}
      <p className="note">Or choose photos saved on this computer, all together. Check each match before saving.</p>
      <input type="file" accept="image/*" multiple disabled={!d.noms.length} onChange={(e) => { setShots([...(e.target.files ?? [])].map((file) => ({ file, id: guessPhoto(file.name, d.noms) }))); e.target.value = ""; }} />
      {!!shots.length && <div className="sheet">{shots.map((s, i) => <div className="shot" key={s.file.name + i}><Thumb file={s.file} /><span>{s.file.name}</span><select aria-label={`Product for ${s.file.name}`} value={s.id} onChange={(e) => setShots(shots.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)))}><option value="">Choose the product…</option>{d.noms.map((n) => <option key={n.id} value={n.id}>{NAMES[n.district]} {n.slot} · {n.product} · {n.shg_name}</option>)}</select></div>)}
        {new Set(shots.filter((s) => s.id).map((s) => s.id)).size < shots.filter((s) => s.id).length && <p className="warn">Two photos point to the same product.</p>}
        <button className="primary" disabled={shots.some((s) => !s.id) || new Set(shots.map((s) => s.id)).size < shots.length} onClick={() => act(async () => { for (const s of shots) await attach(d.noms.find((n) => n.id === s.id)!, s.file); setShots([]); }, "Photos saved")}>Save {shots.length} photo(s)</button><button onClick={() => setShots([])}>Cancel</button></div>}</details>
    <h3>Nominations by district</h3>
    {DISTRICTS.map((c) => { const have = [1, 2, 3].map((k) => of(c, k)), official = have.find((n) => n?.official)?.official; return <section className="distnom" key={c} style={{ borderColor: COLORS[c] }}>
      <div className="sec"><div><h3>{NAMES[c]}</h3><small>{official ? `Nominated by ${official}` : "No response yet"}</small></div><button onClick={() => setEdit({ official: official ?? "", district: c, slots: [1, 2, 3].map((k) => ({ ...(of(c, k) ?? { district: c, slot: k }) })) })}>{have.some(Boolean) ? "Edit" : "Fill in"}</button></div>
      {edit?.district === c ? <form className="sheet" onSubmit={(e) => { e.preventDefault(); act(async () => { for (const n of edit.slots) if (n.product?.trim()) await save({ ...n, official: edit.official } as Row); }, `${NAMES[c]} saved`).then(() => setEdit(null)); }}>
        <label>Nominating official: name and designation<input required value={edit.official} onChange={(e) => setEdit({ ...edit, official: e.target.value })} /></label>
        {edit.slots.map((n, i) => <fieldset key={i}><legend>Product {i + 1}</legend>{Q.map(([k, t]) => <label key={k}>{t}<input required={!!n.product && k !== "unique_text"} value={n[k] ?? ""} onChange={(e) => setEdit({ ...edit, slots: edit.slots.map((x, j) => (j === i ? { ...x, [k]: k === "stall_id" ? e.target.value.toUpperCase() : e.target.value } : x)) })} /></label>)}
          {n.product && n.stall_id && <small>{check(n as Nom).ok ? "✓" : "⚠"} {check(n as Nom).t}</small>}</fieldset>)}
        <button className="primary">Save {NAMES[c]}</button><button type="button" onClick={() => setEdit(null)}>Close</button></form>
      : <div className="grid">{have.map((n, i) => n ? <div key={i} className="nom">{n.photo_path ? <img src={urls[n.photo_path]} alt={n.product} /> : <p className="warn">Photo missing{/^https:\/\/drive\.google\.com\//.test(n.photo_link) && <> · <a href={n.photo_link} target="_blank" rel="noreferrer">open form photo</a></>}</p>}
          <b>{i + 1}. {n.product}</b><small>{n.shg_name}</small><small>{n.block}{n.block && " block"} · stall {n.stall_id ?? "?"}</small>{n.unique_text && <small>“{n.unique_text}”</small>}
          <small className={check(n).ok ? "okay" : "warn"}>{check(n).ok ? "✓" : "⚠"} {check(n).t}</small>
          <label className="attach">{n.photo_path ? "Change photo" : "Add photo"}<input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) act(() => attach(n, f), "Photo saved"); }} /></label></div>
        : <div key={i} className="nom"><b>{i + 1}.</b><small>Not received</small></div>)}</div>}
    </section>; })}
  </>;
}
function Thumb({ file }: { file: File }) {
  const [u, setU] = useState("");
  useEffect(() => { const x = URL.createObjectURL(file); setU(x); return () => URL.revokeObjectURL(x); }, [file]);
  return u ? <img src={u} alt="" /> : null;
}

function Launches({ d, act }: P) {
  const [district, setDistrict] = useState("WT"), [product, setProduct] = useState(""), [date, setDate] = useState(""), [evidence, setEvidence] = useState("");
  return <>
    <p className="note">For record only. Launches are not part of the district total: block average + theme stall score.</p>
    <div className="bar"><select value={district} onChange={(e) => setDistrict(e.target.value)}>{DISTRICTS.map((c) => <option key={c}>{c}</option>)}</select>
      <input placeholder="New product name" value={product} onChange={(e) => setProduct(e.target.value)} /><input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <input placeholder="Evidence (who saw it, photo ref)" value={evidence} onChange={(e) => setEvidence(e.target.value)} />
      <button disabled={!product.trim()} onClick={() => act(() => rpc("admin_launch", { p: { district, product, launch_date: date, evidence } })).then(() => setProduct(""))}>Add</button></div>
    <Table rows={d.launches.map((l) => ({ District: l.district, Product: l.product, Date: l.launch_date, Evidence: l.evidence, Verified: l.verified, Action: <>
      <button onClick={() => act(() => rpc("admin_launch", { p: { id: l.id, verified: !l.verified } }))}>{l.verified ? "Unverify" : "Verify"}</button>
      <button onClick={() => confirm("Delete this launch record?") && act(() => rpc("admin_launch", { p: { delete: l.id } }))}>Delete</button></> }))} />
  </>;
}

function Results({ d, act }: P) {
  const [cat, setCat] = useState("district"), [sel, setSel] = useState<string | null>(null);
  const rows = d.results[cat] ?? [];
  const title = AWARDS.find((a) => a[0] === cat)!;
  const tie = (r: Row) => {
    const tied = rows.filter((x) => x.tie && Number(x.score).toFixed(9) === Number(r.score).toFixed(9));
    const order = prompt(`Tied: ${tied.map((x) => x.key).join(", ")}\nType the keys in the committee's order, separated by commas:`, tied.map((x) => x.key).join(", "));
    if (!order) return; const why = prompt("Committee decision (reference / reason):"); if (!why) return;
    act(() => rpc("admin_tie", { p_category: cat, p_order: order.split(",").map((x) => x.trim()), p_reason: why }));
  };
  const stallsFor = (r: Row): string[] => cat === "district" ? d.results.stalls.filter((s) => s.affiliation === r.key).map((s) => String(s.id))
    : cat === "block" ? [...new Set(d.links.filter((l) => d.stalls.some((x) => x.id === l.stall_id && x.eligible && !x.is_theme)).filter((l) => { const h = d.shgs.find((x) => x.id === l.shg_id)!; return `${h.affiliation}/${h.block}` === r.key; }).map((l) => l.stall_id))]
    : cat === "state" ? d.stalls.filter((s) => s.eligible && s.state === r.key).map((s) => s.id) : String(r.stall ?? "").split(", ").filter(Boolean);
  const RULE: Record<string, string> = { district: "Average score of all marked blocks in the district (out of 40) + district theme stall score (out of 40).", block: "The best scored SHG in the block's stall.", shg: "SHGs in the 58 block stalls.", stall: "Presentation marks of the 58 block stalls.", state: "Visiting State stalls." };
  const picked = rows.find((r) => r.key === sel);
  const who = (id: string) => d.profiles.find((x) => x.user_id === id)?.display_name;
  return <>
    <nav>{AWARDS.map(([k, t]) => <button key={k} aria-pressed={cat === k} onClick={() => { setCat(k); setSel(null); }}>{t}</button>)}</nav>
    <p className="warn">PROVISIONAL until approved and frozen.{cat === "tulm" && !d.settings.tulm_extra_approved && " TULM prizes are not yet sanctioned."}</p>
    <h3>{title[1]} · out of {title[2]} · full merit list</h3>{RULE[cat] && <p className="note">{RULE[cat]} Average of the judges who marked it.</p>}
    <Table rows={rows.map((r) => ({ Rank: r.rank ?? "—", Entry: cat === "district" ? NAMES[r.entity as string] : r.entity, Recipient: r.recipient ?? "", District: r.district ?? "", Block: r.block ?? "", Stall: r.stall ?? "", Score: f2(r.score), ...(cat === "district" ? { "Block average (/40)": f2(r.blockAvg), "Theme stall (/40)": f2(r.base), "Blocks marked": `${r.blocksScored} of ${r.blocks}` } : {}), "Judges": cat === "product" ? d.evals.filter((e) => e.nomination_id === r.key && !e.reopened).length : stallsFor(r).filter((id) => cat !== "district" || d.stalls.some((x) => x.id === id && x.is_theme)).map((id) => `${id}: ${d.results.stalls.find((x) => x.id === id)?.received ?? 0}`).join(", "), Status: r.score === null ? "not marked" : "complete",
      Tie: r.tie ? <button onClick={() => tie(r)}>TIE: record decision</button> : r.tieDecided ? "decided" : r.recipientTie ? "two SHGs tie in this State" : "", Detail: <button onClick={() => setSel(r.key as string)}>Judge marks</button> }))} />
    {picked && <div className="sheet"><h3>{String(picked.entity)}</h3>
      {cat === "product" ? <Table rows={d.evals.filter((e) => e.nomination_id === picked.key).map((e) => ({ Judge: who(e.judge), "Marks (5)": e.m.join(" "), Total: e.m.reduce((a, b) => a + b, 0), Remarks: e.remarks ?? "", Reopened: e.reopened }))} />
        : <Table rows={d.visits.filter((v) => stallsFor(picked).includes(v.stall_id)).flatMap((v) => d.common.filter((c) => c.visit_id === v.id).map((c) => ({ Stall: v.stall_id, SHG: d.shgs.find((h) => String(h.id) === c.shg_key)?.name ?? "Theme exhibit", Judge: who(v.judge), "Common (4)": c.c.join(" "), "/40": c.c.reduce((a, b) => a + b, 0), "Presentation (5)": v.p.join(" "), "/50": v.p.reduce((a, b) => a + b, 0), Origin: c.origin, Remarks: v.remarks ?? "", Reopened: v.reopened })))} />}
      <button onClick={() => setSel(null)}>Close</button></div>}
    <h3>Recipient register</h3>
    <Table rows={recipients(d.results, d.settings.tulm_extra_approved)} />
    <button className="primary" onClick={() => { const n = prompt("Committee approval reference (order number / date). This creates a permanent final snapshot."); if (n) act(() => rpc("admin_freeze", { p_note: n }), "Final snapshot frozen"); }}>Freeze approved final results</button>
  </>;
}

function Exports({ d, act }: P) {
  const [snaps, setSnaps] = useState<{ id: number; at: string; approval_note: string; data: { results: Record<string, Row[]>; tulmExtraApproved: boolean } }[]>([]);
  useEffect(() => { all<(typeof snaps)[number]>("snapshots", "id").then(setSnaps); }, [d]);
  const toggle = (k: "scoring_open" | "test_mode" | "tulm_extra_approved") => act(() => rpc("admin_settings", { p: { [k]: !d.settings[k] } }));
  const last = store.get<string>("desk:lastExport", "");
  return <>
    <h3>After every assessment session</h3>
    <button className="primary" onClick={() => act(async () => { await workbook(d.settings); await backup(); store.set("desk:lastExport", ist()); }, "Excel and backup downloaded. Keep them private.")}>Download Excel + full backup</button>
    <p className="note">Last download from this computer: {last || "never"}</p>
    <button onClick={() => window.print()}>Print / save as PDF (open the Results tab first)</button>
    <h3>Switches</h3>
    <p><button onClick={() => toggle("scoring_open")}>{d.settings.scoring_open ? "Close scoring" : "Open scoring"}</button>
      <button onClick={() => toggle("test_mode")}>{d.settings.test_mode ? "Switch to LIVE" : "Switch to test mode"}</button>
      <button disabled={!d.issues.testRows} onClick={() => confirm(`Delete ${d.issues.testRows} TEST submissions? Live submissions are not touched.`) && act(() => rpc("admin_purge_test"), "Test marks removed")}>Remove test marks ({d.issues.testRows})</button>
      <button onClick={() => toggle("tulm_extra_approved")}>TULM extra prizes: {d.settings.tulm_extra_approved ? "approved" : "not approved"}</button></p>
    <h3>Restore</h3>
    <label>Restore marks from a backup file (adds only what is missing, never overwrites)<input type="file" accept=".json" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const b = JSON.parse(await f.text()); e.target.value = ""; act(() => rpc("admin_restore", { b }), "Restore finished"); }} /></label>
    <h3>Frozen final snapshots</h3>
    {snaps.map((s) => <p key={s.id}>#{s.id} · {ist(s.at)} · {s.approval_note} <button onClick={() => { const r = recipients(s.data.results, s.data.tulmExtraApproved); download(`recipients-snapshot-${s.id}.csv`, [Object.keys(r[0] ?? {}).join(","), ...r.map((x) => Object.values(x).map((v) => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`).join(","))].join("\n")); }}>Recipient list (CSV)</button></p>)}
    {!snaps.length && <p className="note">None yet.</p>}
  </>;
}
function AuditView() {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => { sb.from("audit").select("*").order("id", { ascending: false }).limit(500).then(({ data }) => setRows((data ?? []).map((r) => ({ At: ist(r.at), Actor: r.actor, Action: r.action, Detail: r.detail })))); }, []);
  return <Table rows={rows} />;
}
