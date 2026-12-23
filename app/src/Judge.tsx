import { useCallback, useEffect, useMemo, useState } from "react";
import { sb, all, rpc, store, flush, queueKey, photoUrl, NAMES, COLORS, ist, type Profile, type Stall, type Shg, type Link, type Nom, type Settings, type Queued } from "./lib";
import GroundMap, { type Status } from "./Map";
import ScoreStall, { Criteria, PRODUCT, blank, total, full, type Marks, type Entry } from "./Score";

type Data = { stalls: Stall[]; shgs: Shg[]; links: Link[]; noms: Nom[]; settings: Settings;
  route: { stall_id: string; seq: number }[]; visits: { id: string; stall_id: string; version: number; reopened: boolean; p: number[]; submitted_at: string }[];
  common: { visit_id: string; shg_key: string; c: number[]; origin: string; origin_reason: string }[];
  products: { nomination_id: string; m: number[]; version: number; reopened: boolean; submitted_at: string }[];
  skips: { stall_id: string; reason: string }[] };

async function load(): Promise<Data> {
  const [stalls, shgs, links, noms, route, visits, common, products, skips, settings] = await Promise.all([
    all<Stall>("stalls", "id"), all<Shg>("shgs", "id"), all<Link>("stall_shgs", "stall_id,shg_id"), all<Nom>("nominations", "id"),
    all<Data["route"][number]>("assignments", "seq,stall_id"), all<Data["visits"][number]>("visits", "id"), all<Data["common"][number]>("common_scores", "visit_id,shg_key"),
    all<Data["products"][number]>("product_evals", "nomination_id"), all<Data["skips"][number]>("skips", "stall_id"), all<Settings>("settings", "roster_version")]);
  return { stalls, shgs, links, noms, route, visits, common, products, skips, settings: settings[0] };
}

export default function Judge({ me, signOut }: { me: Profile; signOut: () => void }) {
  const uid = me.user_id, cacheKey = `desk:${uid}:data`;
  const [data, setData] = useState<Data | null>(() => store.get<Data | null>(cacheKey, null));
  const [queue, setQueue] = useState<Queued[]>(() => store.get(queueKey(uid), []));
  const [tab, setTab] = useState<"map" | "route" | "products" | "mine">("map");
  const [open, setOpen] = useState<string | null>(() => location.hash.match(/^#\/stall\/([A-Z]+-\d+)/)?.[1] ?? null);
  const [prod, setProd] = useState<string | null>(null), [info, setInfo] = useState<Stall | null>(null);
  const [q, setQ] = useState(""), [msg, setMsg] = useState(""), [online, setOnline] = useState(navigator.onLine);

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
    const next = route.find((s) => status(s.id) === "pending") ?? route.find((s) => status(s.id) === "revisit");
    return { by, route, status, next };
  }, [data, queue]);

  if (!data) return <main><p>{online ? "Loading your route…" : "No internet and nothing saved on this phone yet. Connect once to download your route."}</p><button onClick={signOut}>Sign out</button></main>;
  const { by, route, status, next } = info_;
  const entriesOf = (s: Stall): Entry[] => s.is_theme
    ? [{ key: "THEME", name: `${NAMES[s.theme_district!]} theme exhibit`, sub: "district-level exhibit" }]
    : data.links.filter((l) => l.stall_id === s.id).map((l) => { const h = data.shgs.find((x) => x.id === l.shg_id)!; return { key: String(h.id), name: h.name, sub: [h.block || h.state, l.products].filter(Boolean).join(" · ") }; });
  const pick = (s: Stall) => {
    setMsg("");
    const st = status(s.id);
    if (route.some((r) => r.id === s.id) && (st === "pending" || st === "revisit")) setOpen(s.id);
    else setInfo(s);
  };
  const enqueue = (item: Queued) => {
    const nextQ = [...store.get<Queued[]>(queueKey(uid), []).filter((x) => x.target !== item.target), item];
    store.set(queueKey(uid), nextQ); setQueue(nextQ); setOpen(null); setProd(null); location.hash = "";
    setMsg(navigator.onLine ? `${item.target}: sending…` : `${item.target}: saved on this phone, NOT yet submitted. It will send when internet returns.`);
    sync().then(() => { if (!store.get<Queued[]>(queueKey(uid), []).some((x) => x.id === item.id)) setMsg(`${item.target}: submitted ✓`); });
  };
  const counts = route.reduce<Record<string, number>>((a, s) => { const k = status(s.id); a[k] = (a[k] ?? 0) + 1; return a; }, {});
  const leave = () => { if (!queue.length || confirm(`${queue.length} submission(s) have NOT been sent. They stay on this phone and send when you sign in again. Sign out?`)) signOut(); };

  const stall = open ? by.get(open) : undefined;
  if (stall && route.some((r) => r.id === stall.id) && ["pending", "revisit"].includes(status(stall.id))) {
    const v = data.visits.find((x) => x.stall_id === stall.id);
    const initial = v && { pres: v.p as Marks, common: Object.fromEntries(data.common.filter((c) => c.visit_id === v.id).map((c) => [c.shg_key, { c: c.c as Marks, origin: c.origin, reason: c.origin_reason }])) };
    return <ScoreStall key={stall.id} stall={stall} entries={entriesOf(stall)} uid={uid} baseVersion={v?.version ?? 0} initial={initial}
      onBack={() => { setOpen(null); location.hash = ""; }}
      onSkip={async (reason) => { try { await rpc("skip_stall", { p_stall: stall.id, p_reason: reason }); setMsg(`${stall.id}: marked for revisit (${reason})`); } catch { setMsg("Could not save the revisit note: no internet."); } setOpen(null); refresh(); }}
      onSubmit={(args) => enqueue({ id: args.p_idem as string, kind: "stall", target: stall.id, args })} />;
  }
  const nom = prod ? data.noms.find((n) => n.id === prod) : undefined;
  if (nom) return <Product nom={nom} uid={uid} prev={data.products.find((p) => p.nomination_id === nom.id)} onBack={() => setProd(null)}
    onSubmit={(args) => enqueue({ id: args.p_idem as string, kind: "product", target: nom.id, args })} />;

  const found = data.stalls.filter((s) => {
    const names = entriesOf(s).map((e) => `${e.name} ${e.sub}`).join(" ");
    return `${s.id} ${s.affiliation} ${NAMES[s.affiliation]} ${names} ${s.is_theme ? "theme" : ""}`.toLowerCase().includes(q.toLowerCase());
  });
  return (
    <main>
      <header className="top">
        <div><b>{me.display_name}</b><small>{me.login_id} · {online ? "● Online" : "○ Offline"}{data.settings.test_mode ? " · TEST MODE" : ""}{!data.settings.scoring_open ? " · Scoring closed" : ""}</small></div>
        <button onClick={leave}>Sign out</button>
      </header>
      <progress max={route.length || 1} value={counts.done ?? 0} />
      <p className="counts">✓ {counts.done ?? 0} done · {counts.pending ?? 0} remaining · ! {counts.revisit ?? 0} revisit · ⇪ {queue.length} queued</p>
      {msg && <p className="note" role="status">{msg}</p>}
      {queue.filter((x) => x.error).map((x) => <p className="warn" key={x.id}>{x.target} was refused: {x.error}{" "}
        <button onClick={() => { const n = queue.filter((y) => y.id !== x.id); store.set(queueKey(uid), n); setQueue(n); refresh(); }}>Remove from queue (draft is kept)</button></p>)}
      {next && <button className="primary wide" onClick={() => setOpen(next.id)}>Next stall: {next.affiliation} · {next.id} →</button>}
      <nav>{([["map", "Map"], ["route", "My Route"], ["products", "Best Products"], ["mine", "My submissions"]] as const).map(([k, t]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{t}</button>)}</nav>
      {info && <div className="sheet" role="dialog" aria-label="Stall details">
        <h3>{info.affiliation} · {info.id}{info.is_theme && ` · ★ ${info.theme_district} THEME`}</h3>
        <p>{NAMES[info.affiliation]} · {entriesOf(info).map((e) => e.name).join(", ") || "no SHG listed"}</p>
        <p><b>{!info.eligible ? `Not assessed: ${info.reason}` : status(info.id) === "done" ? "You have submitted this stall. Ask the admin to reopen it if a correction is needed." : status(info.id) === "queued" ? "Saved on this phone, waiting to send." : "Not on your route."}</b></p>
        <button onClick={() => setInfo(null)}>Close</button>
      </div>}
      {tab === "map" && <GroundMap stalls={data.stalls} status={status} next={next?.id} onPick={pick} cal={data.settings.calibration} />}
      {tab === "route" && <>
        <input className="wide" placeholder="Search stall, SHG, block, district, theme" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="list">{(q ? found : route).map((s) => { const st = status(s.id); return (
          <li key={s.id}><button onClick={() => pick(s)}><b style={{ background: COLORS[s.affiliation] }}>{s.affiliation}</b> {s.id}{s.is_theme ? " ★" : ""} <span>{entriesOf(s).map((e) => e.name).join(", ")}</span>
            <em>{!s.eligible ? s.reason : st === "none" ? "not assigned" : st}{data.skips.find((x) => x.stall_id === s.id) ? `: ${data.skips.find((x) => x.stall_id === s.id)!.reason}` : ""}</em></button></li>); })}</ul>
        {!route.length && <p>No stalls are assigned to you yet.</p>}
      </>}
      {tab === "products" && <ul className="list">{data.noms.map((n) => { const p = data.products.find((x) => x.nomination_id === n.id), w = queue.some((x) => x.target === n.id), ok = !!n.photo_path && (!p || p.reopened) && !w; return (
        <li key={n.id}><button disabled={!ok} onClick={() => setProd(n.id)}><b style={{ background: COLORS[n.district] }}>{n.district}</b> {n.id} · {n.product} <span>{n.shg_name}</span>
          <em>{w ? "waiting to send" : p && !p.reopened ? "submitted" : p ? "reopened" : n.photo_path ? "pending" : "photo missing"}</em></button></li>); })}
        {!data.noms.length && <li>No product nominations have been loaded yet.</li>}</ul>}
      {tab === "mine" && <ul className="list">
        {queue.map((x) => <li key={x.id}>⇪ {x.target}: waiting to send</li>)}
        {data.visits.map((v) => <li key={v.id}>{v.stall_id} · common {data.common.filter((c) => c.visit_id === v.id).map((c) => `${total(c.c)}/40`).join(", ")} · stall {total(v.p)}/50 · v{v.version} · {v.reopened ? "REOPENED" : ist(v.submitted_at)}</li>)}
        {data.products.map((p) => <li key={p.nomination_id}>{p.nomination_id} · {total(p.m)}/50 · v{p.version} · {p.reopened ? "REOPENED" : ist(p.submitted_at)}</li>)}
        <li><Password /></li></ul>}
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
  const [url, setUrl] = useState(""), [big, setBig] = useState(false);
  useEffect(() => { if (nom.photo_path) photoUrl(nom.photo_path).then(setUrl); }, [nom.photo_path]);
  useEffect(() => { if (m.some((x) => x !== null)) store.set(key, m); }, [m, key]);
  return (
    <main className="score">
      <button onClick={onBack}>← Products</button>
      <header style={{ borderColor: COLORS[nom.district] }}><h2>{nom.id} · {nom.product}</h2>
        <p>{nom.shg_name} · {NAMES[nom.district]} · {nom.block} · stall {nom.stall_id ?? "not listed"}<br />{nom.unique_text}</p></header>
      {url ? <img className={big ? "photo big" : "photo"} src={url} alt={`Photo of ${nom.product}`} onClick={() => setBig(!big)} /> : <p className="note">Photo loads when online.</p>}
      <Criteria id={nom.id} list={PRODUCT} value={m} set={setM} />
      <footer><span>Total {total(m)}/50</span>
        <button className="primary" disabled={!full(m)} onClick={() => onSubmit({ p_idem: crypto.randomUUID(), p_nom: nom.id, p_marks: m, p_base_version: prev?.version ?? 0 })}>Submit</button></footer>
    </main>
  );
}
