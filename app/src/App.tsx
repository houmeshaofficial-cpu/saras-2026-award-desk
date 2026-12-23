import { useEffect, useState } from "react";
import { sb, configured, store, type Profile } from "./lib";
import Judge from "./Judge";
import Admin from "./Admin";
import Setup from "./Setup";
import { Emblem } from "./ui";

export default function App() {
  const [me, setMe] = useState<Profile | null | undefined>(undefined);
  const [login, setLogin] = useState(""), [pw, setPw] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const admin = location.hash.startsWith("#/admin");

  useEffect(() => {
    const read = async () => {
      const { data } = await sb.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid) return setMe(null);
      const key = `desk:${uid}:me`;
      const { data: p, error } = await sb.from("profiles").select("*").eq("user_id", uid).maybeSingle();
      if (p) store.set(key, p);
      const prof = p ?? (error ? store.get<Profile | null>(key, null) : null); // offline: use the saved profile
      if (!prof || !prof.active) { await sb.auth.signOut(); setErr("This account is not active."); return setMe(null); }
      setMe(prof);
    };
    read();
    const { data } = sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_IN" || ev === "SIGNED_OUT") setTimeout(read, 0); });
    return () => data.subscription.unsubscribe();
  }, []);

  const signOut = async () => { await sb.auth.signOut({ scope: "local" }); setMe(null); };
  if (!configured) return <main><h1>SARAS Award Desk</h1><p className="warn">The database is not connected yet. No marks can be entered.</p></main>;
  if (location.hash.startsWith("#/setup")) return <Setup />;
  if (me === undefined) return <main><p>Loading…</p></main>;
  if (!me) return (
    <main className="login"><div className="bunting" /><div className="logincard">
      <Emblem big /><h1>SARAS Award Desk</h1><p>21st Regional SARAS Fair 2026<br />Tripura Rural Livelihood Mission{admin ? " · Admin" : ""}</p>
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr("");
        const id = login.trim().toLowerCase();
        const { error } = await sb.auth.signInWithPassword({ email: id.includes("@") ? id : `${id}@saras.invalid`, password: pw });
        setBusy(false); setPw("");
        if (error) setErr(/fetch/i.test(error.message) ? "No internet connection." : "Wrong login ID or password.");
      }}>
        <label>Login ID<input autoCapitalize="none" autoComplete="username" required value={login} onChange={(e) => setLogin(e.target.value)} /></label>
        <label>Password<input type="password" autoComplete="current-password" required value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        <button className="primary" disabled={busy}>Sign in</button>
        {err && <p className="warn" role="alert">{err}</p>}
      </form></div>
    </main>
  );
  return me.role === "admin" ? <Admin me={me} signOut={signOut} /> : <Judge me={me} signOut={signOut} />;
}
