import * as XLSX from "xlsx";
import { rpc, ist, type Settings } from "./lib";
const EVENT = "SARAS21-2026";
export function download(name: string, text: string, type = "text/csv") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// stops a typed value being run as a spreadsheet formula
const safe = (v: unknown) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v ?? "");
type Row = Record<string, unknown>;
export const AWARDS: [string, string, number][] = [["district", "Best District", 45], ["block", "Best Block", 40], ["shg", "Best SHG", 40], ["state", "Best State", 40], ["stall", "Best Stall", 50], ["product", "Best Product", 50], ["tulm", "TULM (separate)", 40]];

export function recipients(results: Record<string, Row[]>, tulmApproved: boolean) {
  return AWARDS.flatMap(([k, title]) => (results[k] ?? []).filter((r) => r.rank !== null && Number(r.rank) <= 3).map((r) => ({
    Award: k === "tulm" && !tulmApproved ? `${title} - PROVISIONAL, extra prizes not approved` : title,
    Rank: r.rank, Recipient: r.recipient ?? r.entity, Entry: r.entity, Stall: r.stall ?? "", Block: r.block ?? "", "District / State": r.district ?? (k === "state" ? r.entity : ""),
    Score: Number(r.score).toFixed(2), "Out of": r.max, Status: Number(r.pending) > 0 ? "INCOMPLETE" : r.tie ? "TIE - committee decision needed" : "Complete" })));
}

export async function workbook(settings: Settings) {
  const [r, issues, b] = await Promise.all([rpc<Record<string, Row[]>>("compute_results"), rpc<Record<string, unknown>>("admin_issues"), rpc<Record<string, Row[]>>("admin_backup")]);
  const wb = XLSX.utils.book_new();
  const add = (name: string, rows: Row[]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((rows.length ? rows : [{ Note: "No records" }]).map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, safe(typeof v === "object" && v !== null ? JSON.stringify(v) : v)])))), name.slice(0, 31));
  add("Overview", [{ Event: EVENT, "Exported (IST)": ist(), "Roster version": settings.roster_version, "Roster locked": settings.roster_locked, "Test mode": settings.test_mode, Submissions: b.visits.length, "Product marks": b.product_evals.length }]);
  const who = new Map(b.profiles.map((p) => [p.user_id, p.display_name]));
  const names = new Map(b.shgs.map((s) => [String(s.id), s.name]));
  const listed = new Set(b.stalls.filter((s) => s.eligible).map((s) => s.id)), counted = (id: unknown) => (listed.has(id) ? "Yes" : "No, not in the final list");
  const visit = new Map(b.visits.map((v) => [v.id, v]));
  add("Raw common marks", b.common_scores.map((c) => { const v = visit.get(c.visit_id)!, m = c.c as number[]; return { Judge: who.get(v.judge), Stall: v.stall_id, Counted: counted(v.stall_id), SHG: names.get(String(c.shg_key)) ?? c.shg_key, Display: m[0], Variety: m[1], Innovation: m[2], Pricing: m[3], Total: m.reduce((a, x) => a + x, 0), Origin: c.origin, Reason: c.origin_reason, Version: v.version, Reopened: v.reopened, Test: v.is_test, "Submitted (IST)": ist(v.submitted_at as string) }; }));
  add("Raw presentation marks", b.visits.map((v) => { const m = v.p as number[]; return { Judge: who.get(v.judge), Stall: v.stall_id, Counted: counted(v.stall_id), Decoration: m[0], Arrangement: m[1], Visibility: m[2], Information: m[3], Appeal: m[4], Remarks: v.remarks ?? "", Total: m.reduce((a, x) => a + x, 0), Version: v.version, Reopened: v.reopened, Test: v.is_test }; }));
  add("Raw product marks", b.product_evals.map((e) => { const m = e.m as number[]; return { Judge: who.get(e.judge), Nomination: e.nomination_id, Innovation: m[0], Packaging: m[1], Labelling: m[2], Pricing: m[3], Marketability: m[4], Remarks: e.remarks ?? "", Total: m.reduce((a, x) => a + x, 0), Version: e.version, Reopened: e.reopened, Test: e.is_test }; }));
  add("Common SHG-stall", r.shgStall); add("Stalls", r.stalls);
  for (const [k, title] of AWARDS) add(title, r[k] ?? []);
  add("Launches", b.launches);
  add("Not marked", r.stalls.filter((s) => !s.complete));
  add("Issues", Object.entries(issues).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => ({ Type: k, ...(x as Row) })) : [{ Type: k, count: v }])));
  add("Recipients", recipients(r, settings.tulm_extra_approved));
  add("Audit", b.audit);
  XLSX.writeFile(wb, `${EVENT}-results-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.xlsx`);
}
export async function backup() {
  const b = await rpc("admin_backup");
  download(`${EVENT}-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`, JSON.stringify(b), "application/json");
}
export function csvRows(text: string): string[][] {
  const out: string[][] = [[""]]; let q = false;
  const sep = text.split("\n")[0].includes("\t") ? "\t" : ","; // cells pasted straight from the sheet are tab-separated
  for (let i = 0; i < text.length; i++) {
    const c = text[i], row = out[out.length - 1];
    if (q) { if (c === '"' && text[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else if (c === '"') q = false; else row[row.length - 1] += c; }
    else if (c === '"') q = true; else if (c === sep) row.push(""); else if (c === "\n") out.push([""]); else if (c !== "\r") row[row.length - 1] += c;
  }
  return out.filter((r) => r.some((x) => x.trim()));
}
/** One form response per district (3 product groups) becomes three nominations. */
export function parseNominations(text: string) {
  const [head, ...rows] = csvRows(text.replace(/^\uFEFF/, ""));
  const code: Record<string, string> = { west: "WT", gomati: "GM", south: "ST", north: "NT", dhalai: "DH", khowai: "KH", unakoti: "UN", sepahijala: "SP", sipahijala: "SP" };
  if (!head?.some((h) => /^district/i.test(h))) return { noms: [], problems: ["The heading row is missing. Copy the whole sheet, including the first row."] };
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const noms: Record<string, string>[] = [], problems: string[] = [], seen = new Set<string>();
  for (const r of rows) {
    const name = r[col(/^district/i)] ?? "", d = Object.entries(code).find(([k]) => name.toLowerCase().includes(k))?.[1];
    if (!d) { problems.push(`Unknown district "${name}"`); continue; }
    if (seen.has(d)) problems.push(`${d}: more than one submission. The last one is used; check with the district.`);
    seen.add(d);
    for (let slot = 1; slot <= 3; slot++) {
      const g = (re: string) => (r[col(new RegExp(`^product ${slot}\\s*.\\s*${re}`, "i"))] ?? "").trim();
      const n = { district: d, slot: String(slot), product: g("product name"), shg_name: g("producing shg"), block: g("block").replace(/\s*\(?\b(RD )?block\b\)?\s*$/i, ""), stall_id: g("stall").split(/[&,/]| and /i)[0].toUpperCase().replace(/\s|STALL|NO\.?|:/g, "").replace(/^([A-Z])-?(\d)$/, "$1-0$2").replace(/^([A-Z])(\d\d)$/, "$1-$2"), unique_text: g("what makes").replace(/\*\*/g, ""), official: (r[col(/official/i)] ?? "").trim(), photo_link: g("photo") };
      const miss = (["product", "shg_name", "stall_id", "photo_link"] as const).filter((k) => !n[k]);
      if (miss.length) problems.push(`${d}-${slot}: missing ${miss.join(", ")}`);
      if (n.product) { const i = noms.findIndex((x) => x.district === d && x.slot === n.slot); if (i >= 0) noms[i] = n; else noms.push(n); }
    }
  }
  for (const d of Object.values(code)) if (!seen.has(d)) { if (!problems.includes(`${d}: no submission`)) problems.push(`${d}: no submission`); }
  return { noms, problems };
}

const FULL: Record<string, string> = { WT: "west", GM: "gomati", ST: "south", NT: "north", DH: "dhalai", KH: "khowai", UN: "unakoti", SP: "sepahijala" };
/** Guesses which nomination a photo belongs to from its file name: district, product number, SHG or product name. */
export function guessPhoto(file: string, noms: { id: string; district: string; slot: number; shg_name: string; product: string }[]) {
  const f = " " + file.toLowerCase().replace(/\.[a-z]+$/, "").replace(/([a-z])(\d)/g, "$1 $2").replace(/[^a-z0-9]+/g, " ").replace("sipahijala", "sepahijala") + " ";
  const words = (t: string) => t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !["mahila", "group"].includes(w));
  const rank = noms.map((n) => { let p = 0;
    if (f.includes(FULL[n.district]) || f.includes(` ${n.district.toLowerCase()} `)) p += 4;
    if (new RegExp(`(product|prod|photo|no|p) ?0?${n.slot} `).test(f) || new RegExp(`(${FULL[n.district]}|tripura| ${n.district.toLowerCase()}) 0?${n.slot} `).test(f)) p += 3;
    for (const w of [...words(n.shg_name), ...words(n.product)]) if (f.includes(` ${w} `)) p += 2;
    return { id: n.id, p }; }).sort((a, b) => b.p - a.p);
  return rank[0] && rank[0].p >= 4 && rank[0].p > (rank[1]?.p ?? 0) ? rank[0].id : "";
}
