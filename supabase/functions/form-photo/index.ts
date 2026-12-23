// Fetches the photo a district attached to its nomination, for a signed-in admin. Only Google Drive files are read.
import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: me } = await sb.auth.getUser((req.headers.get("Authorization") ?? "").replace("Bearer ", ""));
  if (!me?.user) return json({ error: "Sign in first" }, 401);
  const { data: prof } = await sb.from("profiles").select("role,active").eq("user_id", me.user.id).maybeSingle();
  if (prof?.role !== "admin" || !prof.active) return json({ error: "Admin only" }, 403);
  const b = await req.json().catch(() => ({}));
  const { data: nom } = await sb.from("nominations").select("photo_link").eq("id", String(b.id ?? "")).maybeSingle();
  const id = String(nom?.photo_link ?? "").match(/drive\.google\.com\/(?:open\?id=|file\/d\/|uc\?(?:export=\w+&)?id=)([\w-]{15,100})/)?.[1];
  if (!id) return json({ reason: "no photo link in the form" });
  for (const url of [`https://drive.google.com/thumbnail?id=${id}&sz=w1600`, `https://drive.usercontent.google.com/download?id=${id}&export=download`]) {
    const r = await fetch(url).catch(() => null), type = r?.headers.get("content-type") ?? "";
    if (!r?.ok || !type.startsWith("image/") || Number(r.headers.get("content-length") ?? 0) > 10485760) { await r?.body?.cancel(); continue; }
    const bytes = await r.arrayBuffer();
    if (bytes.byteLength > 1000 && bytes.byteLength <= 10485760) return new Response(bytes, { headers: { ...cors, "Content-Type": "application/octet-stream" } });
  }
  return json({ reason: "photo is not open for viewing by link" });
});
