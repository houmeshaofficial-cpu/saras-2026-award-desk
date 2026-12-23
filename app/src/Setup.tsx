import { useState } from "react";
import { sb } from "./lib";

export default function Setup() {
  const [code, setCode] = useState(""), [pw, setPw] = useState(""), [again, setAgain] = useState("");
  const [msg, setMsg] = useState(""), [done, setDone] = useState(false), [busy, setBusy] = useState(false);
  if (done) return <main className="login"><h1>Admin account ready</h1><p>Your login ID is <b>admin</b>.</p>
    <button className="primary" onClick={() => { location.hash = "#/admin"; location.reload(); }}>Go to sign in</button></main>;
  return (
    <main className="login">
      <h1>First-time admin setup</h1><p>Choose your own password. Do not share it.</p>
      <form onSubmit={async (e) => {
        e.preventDefault(); setMsg("");
        if (pw !== again) return setMsg("The two passwords do not match.");
        setBusy(true);
        const { error } = await sb.functions.invoke("setup-admin", { body: { code, password: pw } });
        setBusy(false);
        if (!error) return setDone(true);
        const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
        setMsg(body?.error ?? "Could not reach the server. Try again.");
      }}>
        <label>Setup code<input autoCapitalize="characters" autoComplete="off" required value={code} onChange={(e) => setCode(e.target.value)} /></label>
        <label>New password (10 or more characters)<input type="password" autoComplete="new-password" minLength={10} required value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        <label>Repeat password<input type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} /></label>
        <button className="primary" disabled={busy}>Create admin account</button>
        {msg && <p className="warn" role="alert">{msg}</p>}
      </form>
    </main>
  );
}
