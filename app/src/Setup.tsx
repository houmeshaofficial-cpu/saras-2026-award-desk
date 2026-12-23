import { useState } from "react";
import { sb } from "./lib";

type Account = { login_id: string; name: string; password: string };

export default function Setup() {
  const [code] = useState(() => new URLSearchParams(location.hash.split("?")[1] ?? "").get("c") ?? "");
  const [accounts, setAccounts] = useState<Account[]>([]), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  const download = () => {
    const rows = [["Login ID", "Password", "Who"], ...accounts.map((a) => [a.login_id, a.password, a.name])];
    const csv = rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
    link.download = "SARAS PRIVATE logins.csv";
    link.click();
  };
  if (accounts.length) return (
    <main>
      <h1>All logins are ready</h1>
      <p className="warn">Download this list now. It is shown only once. Give each judge only their own line.</p>
      <button className="primary" onClick={download}>Download the list</button>
      <table><thead><tr><th>Login ID</th><th>Password</th><th>Who</th></tr></thead>
        <tbody>{accounts.map((a) => <tr key={a.login_id}><td>{a.login_id}</td><td><code>{a.password}</code></td><td>{a.name}</td></tr>)}</tbody></table>
      <button onClick={() => { location.hash = "#/admin"; location.reload(); }}>I have saved the list. Go to sign in</button>
    </main>
  );
  return (
    <main className="login">
      <h1>Create all logins</h1><p>One press creates the admin login and every judge login, with passwords. You type nothing.</p>
      <button className="primary" disabled={busy || !code} onClick={async () => {
        setBusy(true); setMsg("");
        const { data, error } = await sb.functions.invoke("setup-admin", { body: { code } });
        setBusy(false);
        if (!error) return setAccounts(data.accounts);
        const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
        setMsg(body?.error ?? "Could not reach the server. Try again.");
      }}>{busy ? "Creating…" : "Create all logins"}</button>
      {!code && <p className="warn">Open the full setup link to use this page.</p>}
      {msg && <p className="warn" role="alert">{msg}</p>}
    </main>
  );
}
