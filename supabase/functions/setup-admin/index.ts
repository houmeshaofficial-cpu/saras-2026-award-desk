// One-time creation of the admin and judge logins. Needs the setup code, and refuses once any judge login exists.
// An admin that already exists keeps the same login and gets a new random password.
// Passwords are random, returned once to the person who pressed the button, and never stored in readable form.
import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
function password() {
  const a = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(10)), (n) => a[n % a.length]).join("");
}
const hex = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { count, error: e0 } = await sb.from("profiles").select("user_id", { count: "exact", head: true }).eq("role", "judge");
  if (e0) return json({ error: "Setup is unavailable" }, 500);
  if (count) return json({ error: "The logins already exist. Sign in instead." }, 409);
  const b = await req.json().catch(() => ({}));
  const code = String(b.code ?? "").trim().toUpperCase();
  const { data: row } = await sb.from("app_setup").select("code_hash,judges").maybeSingle();
  if (!row || (await hex(code)) !== row.code_hash) return json({ error: "Wrong setup code" }, 403);
  // claim the code first, so two presses cannot create two sets of accounts
  const { data: claimed } = await sb.from("app_setup").delete().eq("code_hash", row.code_hash).select("code_hash");
  if (!claimed?.length) return json({ error: "Setup has already run" }, 409);
  const judges = (row.judges ?? []) as string[];
  const wanted = [{ login_id: "admin", name: "Admin", role: "admin" },
    ...judges.map((name, i) => ({ login_id: `judge${String(i + 1).padStart(2, "0")}`, name, role: "judge" }))];
  const accounts: { login_id: string; name: string; password: string }[] = [], made: string[] = [];
  const { data: admin } = await sb.from("profiles").select("user_id").eq("login_id", "admin").maybeSingle();
  let adminId: string | undefined = admin?.user_id;
  for (const w of wanted) {
    const pw = password();
    let problem: string | undefined;
    if (w.role === "admin" && adminId) {
      problem = (await sb.auth.admin.updateUserById(adminId, { password: pw })).error?.message;
    } else {
      const { data, error } = await sb.auth.admin.createUser({ email: `${w.login_id}@saras.invalid`, password: pw, email_confirm: true });
      problem = error?.message;
      if (!problem) {
        made.push(data.user!.id);
        if (w.role === "admin") adminId = data.user!.id;
        problem = (await sb.from("profiles").insert({ user_id: data.user!.id, login_id: w.login_id, display_name: w.name, role: w.role })).error?.message;
      }
    }
    if (problem) { // undo the new accounts so the button can be pressed again
      for (const id of made) await sb.auth.admin.deleteUser(id);
      await sb.from("app_setup").insert({ code_hash: row.code_hash, judges });
      return json({ error: problem }, 400);
    }
    accounts.push({ login_id: w.login_id, name: w.name, password: pw });
  }
  await sb.from("audit").insert({ actor: adminId, action: "first_setup", detail: { accounts: accounts.length } });
  return json({ accounts });
});
