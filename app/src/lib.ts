import { createClient } from "@supabase/supabase-js";
export const configured = !!(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
export const sb = createClient(import.meta.env.VITE_SUPABASE_URL || "http://localhost", import.meta.env.VITE_SUPABASE_ANON_KEY || "missing");

export type Profile = { user_id: string; login_id: string; display_name: string; role: "admin" | "judge"; panel: string; active: boolean };
export type Stall = { id: string; row_code: string; num: number; size: string; affiliation: string; state: string; eligible: boolean; reason: string;
  is_theme: boolean; theme_district: string | null; theme_block: string | null; theme_source: string | null; theme_verified_at: string | null; unit_of?: string | null };
export type Shg = { id: number; name: string; affiliation: string; block: string; state: string };
export type Link = { stall_id: string; shg_id: number; products: string };
export type Nom = { id: string; district: string; slot: number; product: string; shg_name: string; block: string; stall_id: string | null; unique_text: string; official: string; photo_path: string | null; photo_link: string };
export type Settings = { roster_version: number; roster_locked: boolean; assignments_locked: boolean; scoring_open: boolean; test_mode: boolean; theme_exception: string; tulm_extra_approved: boolean; calibration: Cal[] };
export type Cal = { lat: number; lng: number; x: number; y: number; label: string };

/** "O-01 + N-01" when two stalls are scored as one. */
export const unitName = (s: Stall, stalls: Stall[]) => [s.id, ...stalls.filter((x) => x.unit_of === s.id).map((x) => x.id)].join(" + ");
export const DISTRICTS = ["WT", "GM", "ST", "NT", "DH", "KH", "UN", "SP"] as const;
export const NAMES: Record<string, string> = { WT: "West Tripura", GM: "Gomati", ST: "South Tripura", NT: "North Tripura", DH: "Dhalai", KH: "Khowai", UN: "Unakoti", SP: "Sepahijala",
  TU: "TULM", VS: "Visiting State", X: "Institution / bank (excluded)", VAC: "Vacant", VERIFY: "Affiliation to verify", FS: "Food service (excluded)" };
export const COLORS: Record<string, string> = { WT: "#1F6FD1", GM: "#8E3CC8", ST: "#C9520F", NT: "#0B7A72", DH: "#C0156C", KH: "#8F6800", UN: "#0B7391", SP: "#8A4B2A",
  TU: "#247A34", VS: "#4B3FB0", X: "#6B7280", VAC: "#9CA3AF", VERIFY: "#B45309", FS: "#9CA3AF" };

/** Reads a whole table (the server returns at most 1000 rows per request). */
export async function all<T>(table: string, order: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from(table).select("*").range(from, from + 999);
    for (const o of order.split(",")) q = q.order(o);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    out.push(...(data as T[]));
    if (data.length < 1000) return out;
  }
}
export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export async function photoUrl(path: string) {
  const { data } = await sb.storage.from("photos").createSignedUrl(path, 3600);
  return data?.signedUrl ?? "";
}
export const f2 = (v: unknown) => (v === null || v === undefined ? "N/A" : Number(v).toFixed(2));
export const ist = (d: string | Date = new Date()) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

// Per-user private storage for drafts, the send queue and the last downloaded route.
export const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

export type Queued = { id: string; kind: "stall" | "product"; target: string; args: Record<string, unknown>; error?: string };
export const queueKey = (uid: string) => `desk:${uid}:queue`;
let flushing = false;
/** Sends waiting submissions. The same ID is re-used on every retry, so nothing is counted twice. */
export async function flush(uid: string, onChange: () => void) {
  if (flushing) return;
  flushing = true;
  try {
    for (const item of store.get<Queued[]>(queueKey(uid), [])) {
      const { data: s } = await sb.auth.getSession();
      if (s.session?.user.id !== uid) break;
      const { error } = await sb.rpc(item.kind === "stall" ? "submit_stall" : "submit_product", item.args);
      const q = store.get<Queued[]>(queueKey(uid), []);
      if (!error) { store.set(queueKey(uid), q.filter((x) => x.id !== item.id)); store.del(`desk:${uid}:draft:${item.target}`); store.del(`desk:${uid}:draft:${item.target}:r`); }
      else if (!error.code || /fetch|network/i.test(error.message)) break; // offline: try later
      else store.set(queueKey(uid), q.map((x) => (x.id === item.id ? { ...x, error: error.message } : x))); // server refused: show, keep
      onChange();
    }
  } finally { flushing = false; onChange(); }
}
