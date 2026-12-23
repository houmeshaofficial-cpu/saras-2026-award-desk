// Creates the first admin only. Needs the one-time setup code, and refuses once an admin exists.
import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const hex = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { count, error: e0 } = await sb.from("profiles").select("user_id", { count: "exact", head: true }).eq("role", "admin");
  if (e0) return json({ error: "Setup is unavailable" }, 500);
  if (count) return json({ error: "The admin account already exists. Sign in instead." }, 409);
  const b = await req.json().catch(() => ({}));
  const code = String(b.code ?? "").trim().toUpperCase(), password = String(b.password ?? "");
  const { data: row } = await sb.from("app_setup").select("code_hash").maybeSingle();
  if (!row || (await hex(code)) !== row.code_hash) return json({ error: "Wrong setup code" }, 403);
  if (password.length < 10) return json({ error: "Use at least 10 characters" }, 400);
  const { data, error } = await sb.auth.admin.createUser({ email: "admin@saras.invalid", password, email_confirm: true });
  if (error) return json({ error: error.message }, 400);
  const { error: e2 } = await sb.from("profiles").insert({ user_id: data.user.id, login_id: "admin", display_name: "Admin", role: "admin" });
  if (e2) { await sb.auth.admin.deleteUser(data.user.id); return json({ error: e2.message }, 400); }
  await sb.from("app_setup").delete().eq("code_hash", row.code_hash);
  await sb.from("audit").insert({ actor: data.user.id, action: "first_admin", detail: {} });
  return json({ ok: true });
});
