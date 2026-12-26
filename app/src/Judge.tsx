import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { sb, all, rpc, store, flush, queueKey, photoUrl, NAMES, COLORS, unitName, ist, type Profile, type Stall, type Shg, type Link, type Nom, type Settings, type Queued } from "./lib";
import GroundMap, { type Status } from "./Map";
import { layout } from "./layout";
import { useLive } from "./live";
import { Ring, Pin, Bars, Icon, Emblem } from "./ui";
import ScoreStall, { Criteria, Remarks, PRODUCT, COMMON, PRES, blank, total, full, type Marks, type Entry } from "./Score";

type Data = { stalls: Stall[]; shgs: Shg[]; links: Link[]; noms: Nom[]; settings: Settings;
  route: { stall_id: string; seq: number }[]; visits: { id: string; stall_id: string; version: number; reopened: boolean; p: number[]; submitted_at: string; remarks?: string }[];
  common: { visit_id: string; shg_key: string; c: number[]; origin: string; origin_reason: string }[];
  products: { nomination_id: string; m: number[]; version: number; reopened: boolean; submitted_at: string; remarks?: string }[];
  skips: { stall_id: string; reason: string }[] };

async function load(): Promise<Data> {
  const [stalls, shgs, links, noms, route, visits, common, products, skips, settings] = await Promise.all([
    all<Stall>("stalls", "id"), all<Shg>("shgs", "id"), all<Link>("stall_shgs", "stall_id,shg_id"), all<Nom>("nominations", "id"),
    all<Data["route"][number]>("assignments", "seq,stall_id"), all<Data["visits"][number]>("visits", "id"), all<Data["common"][number]>("common_scores", "visit_id,shg_key"),
    all<Data["products"][number]>("product_evals", "nomination_id"), all<Data["skips"][number]>("skips", "stall_id"), all<Settings>("settings", "roster_version")]);
  return { stalls, shgs, links, noms, route, visits, common, products, skips, settings: settings[0] };
}

const NONE: never[] = [];
export default function Judge({ me, signOut }: { me: Profile; signOut: () => void }) {
  const uid = me.user_id, cacheKey = `desk:${uid}:data`;
  const [data, setData] = useState<Data | null>(() => store.get<Data | null>(cacheKey, null));
  const [queue, setQueue] = useState<Queued[]>(() => store.get(queueKey(uid), []));
  const [tab, setTab] = useState<"map" | "stalls" | "products" | "mine">("map");
  const [open, setOpen] = useState<string | null>(() => location.hash.match(/^#\/stall\/([A-Z]+-\d+)/)?.[1] ?? null);
  const [prod, setProd] = useState<string | null>(null), [info, setInfo] = useState<Stall | null>(null);
  const [q, setQ] = useState(""), [msg, setMsg] = useState(""), [online, setOnline] = useState(navigator.onLine);

  const [where, setWhere] = useState<string | null>(null), [burst, setBurst] = useState<{ id: string; n: number }>(), [show, setShow] = useState<"todo" | "done" | "revisit" | "plan">("todo");
  const [plan, setPlan_] = useState<string[]>(() => store.get(`desk:${uid}:plan`, []));
  const setPlan = (p: string[]) => { setPlan_(p); store.set(`desk:${uid}:plan`, p); };
  const live = useLive(data?.stalls ?? NONE, data?.settings.calibration ?? NONE, uid);

  const refresh = useCallback(async () => {
    try { const d = await load(); setData(d); store.set(cacheKey, d); setOnline(true); } catch { setOnline(false); }
  }, [cacheKey]);
  const sync = useCallback(() => flush(uid, () => setQueue(store.get(queueKey(uid), []))).then(refresh), [uid, refresh]);
  useEffect(() => {
    sync();
    const up = () => { setOnline(true); sync(); }, down = () => setOnline(false);
    addEventListener("online", up); addEventListener("offline", down);
    const t = setInterval(sync, 30000);
    return () => { removeEventListener("online", up); removeEventListener("offline", down); clearInterval(t); };
  }, [sync]);

  useEffect(() => { if (!/✓|now knows/.test(msg)) return; const t = setTimeout(() => setMsg(""), 4000); return () => clearTimeout(t); }, [msg]);

  const info_ = useMemo(() => {
    const by = new Map(data?.stalls.map((s) => [s.id, s]));
    const route = (data?.route ?? []).map((r) => by.get(r.stall_id)!).filter((s) => s?.eligible);
    const status = (id: string): Status => {
      if (queue.some((x) => x.kind === "stall" && x.target === id)) return "queued";
      const v = data?.visits.find((x) => x.stall_id === id);
      if (v) return v.reopened ? "revisit" : "done";
      if (data?.skips.some((x) => x.stall_id === id)) return "revisit";
      return route.some((s) => s.id === id) ? "pending" : "none";
    };
    return { by, route, status };
  }, [data, queue]);

  if (!data) return <main><p>{online ? "Loading the ground map…" : "No internet and nothing saved on this phone yet. Connect once to download the stalls."}</p><button onClick={signOut}>Sign out</button></main>;
  const { by, route, status } = info_;
  const entriesOf = (s: Stall): Entry[] => s.is_theme
    ? [{ key: "THEME", name: `${NAMES[s.theme_district!]} theme exhibit`, sub: s.id !== name(s) ? `${name(s)}, scored together as one` : "district-level exhibit" }]
    : data.links.filter((l) => l.stall_id === s.id).map((l) => { const h = data.shgs.find((x) => x.id === l.shg_id)!; return { key: String(h.id), name: h.name, sub: [h.block ? `${h.block} block` : h.state, l.products].filter(Boolean).join(" · ") }; });
  const name = (s: Stall) => unitName(s, data.stalls);
  const pick = (hit: Stall) => {
    const s = (hit.unit_of && by.get(hit.unit_of)) || hit; // either stall of a pair opens the shared unit
    setMsg("");
    setInfo(s);
  };
  const can = (s: Stall) => route.some((r) => r.id === s.id) && ["pending", "revisit"].includes(status(s.id));
  const enqueue = (item: Queued) => {
    const nextQ = [...store.get<Queued[]>(queueKey(uid), []).filter((x) => x.target !== item.target), item];
    store.set(queueKey(uid), nextQ); setQueue(nextQ); setOpen(null); setProd(null); location.hash = "";
    if (item.kind === "stall") { live.mark(item.target); setBurst({ id: item.target, n: Date.now() }); setTab("map"); setPlan(plan.filter((x) => x !== item.target)); }
    setMsg(navigator.onLine ? `${item.target}: sending…` : `${item.target}: saved on this phone, NOT yet submitted. It will send when internet returns.`);
    sync().then(() => { if (!store.get<Queued[]>(queueKey(uid), []).some((x) => x.id === item.id)) setMsg(`${item.target}: submitted ✓`); });
  };
  const counts = route.reduce<Record<string, number>>((a, s) => { const k = status(s.id); a[k] = (a[k] ?? 0) + 1; return a; }, {});
  const leave = () => { if (!queue.length || confirm(`${queue.length} submission(s) have NOT been sent. They stay on this phone and send when you sign in again. Sign out?`)) signOut(); };

  const whereSheet = where && <div className="veil" onClick={() => setWhere(null)}><div className="where-sheet" role="dialog" aria-label="Where is this stall" onClick={(e) => e.stopPropagation()}>
    <div className="sec"><div><h3><Pin /> Stall {name(by.get(where)!)}</h3><small>{live.at ? `You are near ${live.near ?? "the ground"}. Your marks are kept.` : "The pink pin is this stall. Your marks are kept."}</small></div><button className="primary" onClick={() => setWhere(null)}>Back to marks</button></div>
    <GroundMap stalls={data.stalls} status={status} focus={where} live={live} onPick={() => {}} plan={plan} /></div></div>;
  const stall = open ? by.get(open) : undefined;
  if (stall && route.some((r) => r.id === stall.id) && ["pending", "revisit"].includes(status(stall.id))) {
    const v = data.visits.find((x) => x.stall_id === stall.id);
    const initial = v && { pres: v.p as Marks, remarks: v.remarks ?? "", common: Object.fromEntries(data.common.filter((c) => c.visit_id === v.id).map((c) => [c.shg_key, { c: c.c as Marks, origin: c.origin, reason: c.origin_reason }])) };
    return <>{where && whereSheet}<ScoreStall key={stall.id} stall={stall} title={name(stall)} entries={entriesOf(stall)} uid={uid} baseVersion={v?.version ?? 0} initial={initial}
      onBack={() => { setOpen(null); location.hash = ""; }}
      onWhere={() => setWhere(stall.id)} onSkip={async (reason) => { try { await rpc("skip_stall", { p_stall: stall.id, p_reason: reason }); setMsg(`${stall.id}: marked for revisit (${reason})`); } catch { setMsg("Could not save the revisit note: no internet."); } setOpen(null); refresh(); }}
      onSubmit={(args) => enqueue({ id: args.p_idem as string, kind: "stall", target: stall.id, args })} /></>;
  }
  const nom = prod ? data.noms.find((n) => n.id === prod) : undefined;
  if (nom) return <Product nom={nom} uid={uid} prev={data.products.find((p) => p.nomination_id === nom.id)} onBack={() => setProd(null)}
    onSubmit={(args) => enqueue({ id: args.p_idem as string, kind: "product", target: nom.id, args })} />;

  const found = data.stalls.filter((s) => !s.unit_of).filter((s) => {
    const names = entriesOf(s).map((e) => `${e.name} ${e.sub}`).join(" ");
    return `${name(s)} ${s.affiliation} ${NAMES[s.affiliation]} ${names} ${s.is_theme ? "theme" : ""}`.toLowerCase().includes(q.toLowerCase());
  });
  const doneN = (counts.done ?? 0) + (counts.queued ?? 0), pct = Math.round((100 * doneN) / (route.length || 1));
  const boxes = new Map(layout(data.stalls).boxes.map((b) => [b.id, b]));
  const far = (s: Stall) => { const b = boxes.get(s.id); return live.at && b ? Math.hypot(b.x + b.w / 2 - live.at.x, b.y + b.h / 2 - live.at.y) : 0; };
  const shown = q ? found : show === "plan" ? plan.map((id) => by.get(id)!).filter(Boolean)
    : route.filter((s) => { const t = status(s.id); return show === "todo" ? t === "pending" : show === "done" ? t === "done" || t === "queued" : t === "revisit"; }).sort((a, b) => live.at && show === "todo" ? far(a) - far(b) : a.id.localeCompare(b.id));
  const sum = data.visits.filter((v) => !v.reopened && by.get(v.stall_id)?.eligible), avg = sum.length ? sum.reduce((a, v) => a + total(v.p), 0) / sum.length : 0;
  const visitOf = (id: string) => data.visits.find((v) => v.stall_id === id);
  const marksOf = (v: Data["visits"][number]) => <div className="marksof">
    <div><Ring v={total(v.p)} of={50} /><Bars list={PRES} m={v.p} /></div>
    {data.common.filter((c) => c.visit_id === v.id).map((c) => <div key={c.shg_key}><Ring v={total(c.c)} of={40} /><div><b>{data.shgs.find((h) => String(h.id) === c.shg_key)?.name ?? "Theme exhibit"}</b><Bars list={COMMON} m={c.c} /></div></div>)}{v.remarks && <p className="said">{v.remarks}</p>}</div>;
  return (
    <main className="shell">
      <header className="mast">
        <div className="bunting" />
        <div className="mastrow"><Emblem /><div className="who"><b>{me.display_name}</b>
          <small><i className={online ? "dot ok" : "dot"} />{online ? "Online" : "Offline"}{data.settings.test_mode ? " · TEST MODE" : ""}{!data.settings.scoring_open ? " · Scoring closed" : ""}</small></div>
          <Ring v={pct} of={100} unit="%" light /></div>
        <p className="counts"><span><b>{counts.done ?? 0}</b> done</span><span><b>{(counts.pending ?? 0)}</b> to go</span><span><b>{counts.revisit ?? 0}</b> revisit</span><span className={queue.length ? "hot" : ""}><b>{queue.length}</b> queued</span></p>
      </header>
      {msg && <p className="toast" role="status" key={msg}>{msg}<button aria-label="Close message" onClick={() => setMsg("")}>×</button></p>}
      {queue.filter((x) => x.error).map((x) => <p className="warn" key={x.id}>{x.target} was refused: {x.error}{" "}
        <button onClick={() => { const n = queue.filter((y) => y.id !== x.id); store.set(queueKey(uid), n); setQueue(n); refresh(); }}>Remove from queue (draft is kept)</button></p>)}

      {info && <div className="veil" onClick={() => setInfo(null)}><div className="card-sheet" role="dialog" aria-label="Stall details" onClick={(e) => e.stopPropagation()} style={{ "--c": COLORS[info.affiliation] } as CSSProperties}>
        <div className="sec"><div><h3>{name(info)} <span className="chip">{NAMES[info.affiliation]}</span>{info.is_theme && <span className="gold-chip">★ {info.theme_district} THEME</span>}</h3>
          <small>{entriesOf(info).map((e) => [e.name, e.sub].filter(Boolean).join(" · ")).join(" / ") || "No SHG listed"}</small></div><button className="x" aria-label="Close" onClick={() => setInfo(null)}>×</button></div>
        {!can(info) && <p><b>{!info.eligible ? `Not assessed: ${info.reason}` : status(info.id) === "done" ? "You have scored this stall. Ask the admin to reopen it if a correction is needed." : status(info.id) === "queued" ? "Saved on this phone, waiting to send." : "Not assigned to you."}</b></p>}
        {status(info.id) === "done" && marksOf(visitOf(info.id)!)}
        {can(info) && <button className="primary wide big" onClick={() => { setOpen(info.id); setInfo(null); scrollTo(0, 0); }}>Score this stall</button>}
        <div className="bar">
          {can(info) && <button onClick={() => { setPlan(plan.includes(info.id) ? plan.filter((x) => x !== info.id) : [...plan, info.id]); setInfo(null); }}>{plan.includes(info.id) ? "Remove from my route" : "+ Add to my route"}</button>}
          {live.state === "on" && <button onClick={() => { live.mark(info.id); setInfo(null); setMsg(`Your phone now knows you are at ${info.id}.`); }}>I am standing here</button>}
          {tab !== "map" && <button onClick={() => { setWhere(info.id); setInfo(null); }}><Pin /> Where is it?</button>}</div>
      </div></div>}
      {whereSheet}

      {tab === "map" && <GroundMap own stalls={data.stalls} status={status} live={live} plan={plan} burst={burst} onPick={pick} />}
      {tab === "stalls" && <div className="pane">
        <input className="wide" placeholder="Search stall, SHG, block, district, theme" value={q} onChange={(e) => setQ(e.target.value)} />
        {!q && <div className="seg">{([["todo", "To score"], ["plan", "My route"], ["done", "Scored"], ["revisit", "Revisit"]] as const).map(([k, t]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{t}</button>)}</div>}
        {!q && show === "todo" && live.at && <p className="hint">Nearest to you first. Go in any order you like.</p>}
        <ul className="rows">{shown.map((s) => { const t = status(s.id), i = plan.indexOf(s.id), why = data.skips.find((x) => x.stall_id === s.id)?.reason, v = visitOf(s.id); return (
          <li key={s.id} className={t} style={{ "--c": COLORS[s.affiliation] } as CSSProperties}><button onClick={() => pick(s)}><b className="no">{name(s)}</b><span>{entriesOf(s).map((e) => e.name).join(", ") || s.reason || "No SHG listed"}<small>{NAMES[s.affiliation]}{[...new Set(data.links.filter((l) => l.stall_id === s.id).map((l) => data.shgs.find((h) => h.id === l.shg_id)?.block))].filter(Boolean).map((b) => ` · ${b} block`)}{s.is_theme ? " · ★ Theme" : ""}{why && t === "revisit" ? ` · ${why}` : ""}</small></span>
            <em>{!s.eligible ? "Not assessed" : t === "done" && v ? `${total(v.p)}/50` : t === "queued" ? "Queued" : t === "revisit" ? "Revisit" : i >= 0 ? `Stop ${i + 1}` : ""}</em></button></li>); })}</ul>
        {!shown.length && <p className="hint">{q ? "No stall matches." : show === "plan" ? "Your route is empty. Tap any stall on the map and choose “Add to my route”, or just walk and score in any order." : show === "todo" ? (route.length ? "Every stall is scored. Well done!" : "No stalls are assigned to you yet.") : "Nothing here yet."}</p>}
        {show === "plan" && !!plan.length && !q && <button onClick={() => setPlan([])}>Clear my route</button>}
      </div>}
      {tab === "products" && <div className="pane"><h2>Best Products</h2><ul className="rows">{data.noms.map((n) => { const p = data.products.find((x) => x.nomination_id === n.id), w = queue.some((x) => x.target === n.id), ok = !!n.photo_path && (!p || p.reopened) && !w; return (
        <li key={n.id} className={p && !p.reopened ? "done" : ""} style={{ "--c": COLORS[n.district] } as CSSProperties}><button disabled={!ok} onClick={() => setProd(n.id)}><b className="no">{n.id}</b><span>{n.product}<small>{n.shg_name}</small></span>
          <em>{w ? "Queued" : p && !p.reopened ? `${total(p.m)}/50` : p ? "Reopened" : n.photo_path ? "To score" : "Photo missing"}</em></button></li>); })}</ul>
        {!data.noms.length && <p className="hint">No product nominations have been loaded yet.</p>}</div>}
      {tab === "mine" && <div className="pane"><h2>My scores</h2>
        <div className="stats"><div><Ring v={doneN} of={route.length || 1} /><small>Stalls scored</small></div><div><Ring v={Math.round(avg * 10) / 10} of={50} /><small>My average stall mark</small></div><div><Ring v={data.products.filter((p) => !p.reopened).length} of={data.noms.length || 24} /><small>Products scored</small></div></div>
        <h3>Coverage by district</h3>
        <div className="cover">{[...new Set(route.map((s) => s.affiliation))].sort().map((a) => { const l = route.filter((s) => s.affiliation === a), n = l.filter((s) => ["done", "queued"].includes(status(s.id))).length; return <div key={a} style={{ "--c": COLORS[a], "--p": `${(100 * n) / l.length}%` } as CSSProperties}><span>{NAMES[a]}</span><i /><b>{n}/{l.length}</b></div>; })}</div>
        <h3>Scored stalls</h3>
        <ul className="list">
          {queue.map((x) => <li key={x.id} className="scorecard"><h3>{x.target} <em>waiting to send</em></h3></li>)}
          {[...data.visits].sort((a, b) => b.submitted_at.localeCompare(a.submitted_at)).map((v) => <li key={v.id} className="scorecard" style={{ "--c": COLORS[by.get(v.stall_id)?.affiliation ?? "X"] } as CSSProperties}><h3>{by.get(v.stall_id) ? name(by.get(v.stall_id)!) : v.stall_id} <em>{v.reopened ? "REOPENED" : by.get(v.stall_id)?.eligible ? ist(v.submitted_at) : "Kept, not counted: not in the final list"}</em></h3>{marksOf(v)}</li>)}
          {data.products.map((p) => <li key={p.nomination_id} className="scorecard"><h3>{p.nomination_id} <em>{p.reopened ? "REOPENED" : ist(p.submitted_at)}</em></h3><div className="marksof"><div><Ring v={total(p.m)} of={50} /><Bars list={PRODUCT} m={p.m} /></div>{p.remarks && <p className="said">{p.remarks}</p>}</div></li>)}
        </ul>
        {!data.visits.length && !queue.length && <p className="hint">Your marks will appear here after your first stall.</p>}
        <details><summary>Account</summary><Password /><button onClick={leave}>Sign out</button></details></div>}

      <nav className="tabs">{([["map", "Map"], ["stalls", "Stalls"], ["products", "Products"], ["mine", "My scores"]] as const).map(([k, t]) => <button key={k} aria-pressed={tab === k} onClick={() => { setTab(k); setInfo(null); }}><Icon k={k} />{t}</button>)}</nav>
    </main>
  );
}

function Password() {
  const [a, setA] = useState(""), [m, setM] = useState("");
  return <form onSubmit={async (e) => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: a }); setM(error ? error.message : "Password changed"); setA(""); }}>
    <input type="password" minLength={10} required placeholder="New password (10+ characters)" value={a} onChange={(e) => setA(e.target.value)} /><button>Change my password</button> {m}</form>;
}

function Product({ nom, uid, prev, onBack, onSubmit }: { nom: Nom; uid: string; prev?: Data["products"][number]; onBack: () => void; onSubmit: (a: Record<string, unknown>) => void }) {
  const key = `desk:${uid}:draft:${nom.id}`;
  const [m, setM] = useState<Marks>(() => store.get(key, (prev?.m as Marks) ?? blank(5)));
  const [note, setNote] = useState<string>(() => store.get(key + ":r", prev?.remarks ?? ""));
  useEffect(() => { store.set(key + ":r", note); }, [note, key]);
  const [url, setUrl] = useState(""), [big, setBig] = useState(false);
  useEffect(() => { if (nom.photo_path) photoUrl(nom.photo_path).then(setUrl); }, [nom.photo_path]);
  useEffect(() => { if (m.some((x) => x !== null)) store.set(key, m); }, [m, key]);
  return (
    <main className="score">
      <header className="hero" style={{ "--c": COLORS[nom.district] } as CSSProperties}><div className="herobar"><button onClick={onBack}>← Products</button></div><h2>{nom.id} · {nom.product}</h2>
        <p>{nom.shg_name} · {NAMES[nom.district]} · {nom.block} · stall {nom.stall_id ?? "not listed"}<br />{nom.unique_text}</p></header>
      {url ? <img className={big ? "photo big" : "photo"} src={url} alt={`Photo of ${nom.product}`} onClick={() => setBig(!big)} /> : <p className="note">Photo loads when online.</p>}
      <section><div className="sec"><div><h3>Product marks</h3><small>5 criteria, 10 marks each</small></div><Ring v={total(m)} of={50} /></div><Criteria id={nom.id} list={PRODUCT} value={m} set={setM} /></section>
      <Remarks id="product" value={note} set={setNote} />
      <footer><span>Total {total(m)}/50</span>
        <button className="primary" disabled={!full(m)} onClick={() => onSubmit({ p_idem: crypto.randomUUID(), p_nom: nom.id, p_marks: m, p_base_version: prev?.version ?? 0, p_remarks: note.trim() })}>Submit</button></footer>
    </main>
  );
}
