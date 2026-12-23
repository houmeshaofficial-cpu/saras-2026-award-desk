// Creates, resets and deactivates accounts. The service key never leaves the server.
import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
function password() {
  const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const r = crypto.getRandomValues(new Uint32Array(12));
  return Array.from(r, (n) => a[n % a.length]).join("");
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  const { data: me } = await sb.auth.getUser(token);
  if (!me?.user) return json({ error: "Sign in first" }, 401);
  const { data: prof } = await sb.from("profiles").select("role,active").eq("user_id", me.user.id).single();
  if (prof?.role !== "admin" || !prof.active) return json({ error: "Admin only" }, 403);
  const b = await req.json();
  const log = (action: string, detail: unknown) => sb.from("audit").insert({ actor: me.user!.id, action, detail });
  if (b.action === "create") {
    const login = String(b.login_id ?? "").trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(login) || !String(b.display_name ?? "").trim()) return json({ error: "Login ID (3-30 letters/digits) and name are required" }, 400);
    const pw = password();
    const { data, error } = await sb.auth.admin.createUser({ email: `${login}@saras.invalid`, password: pw, email_confirm: true });
    if (error) return json({ error: error.message }, 400);
    const { error: e2 } = await sb.from("profiles").insert({ user_id: data.user.id, login_id: login, display_name: b.display_name.trim(), panel: b.panel ?? "", role: "judge" });
    if (e2) { await sb.auth.admin.deleteUser(data.user.id); return json({ error: e2.message }, 400); }
    await log("user_create", { login });
    return json({ login_id: login, password: pw });
  }
  const { data: target } = await sb.from("profiles").select("*").eq("user_id", b.user_id).single();
  if (!target) return json({ error: "Unknown account" }, 404);
  if (b.action === "reset") {
    const pw = password();
    const { error } = await sb.auth.admin.updateUserById(target.user_id, { password: pw });
    if (error) return json({ error: error.message }, 400);
    await log("user_reset", { login: target.login_id });
    return json({ login_id: target.login_id, password: pw });
  }
  if (b.action === "update") {
    if (target.user_id === me.user.id && b.active === false) return json({ error: "You cannot deactivate yourself" }, 400);
    const patch: Record<string, unknown> = {};
    for (const k of ["display_name", "panel", "active"]) if (b[k] !== undefined) patch[k] = b[k];
    await sb.from("profiles").update(patch).eq("user_id", target.user_id);
    await log("user_update", { login: target.login_id, ...patch });
    return json({ ok: true });
  }
  return json({ error: "Unknown action" }, 400);
});
