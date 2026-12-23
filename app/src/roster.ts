// Turns the dashboard's registration data into the award roster. Member names, phones and stay details are dropped here.
export type Raw = { rows: unknown[][]; stalls: unknown[][] };
export type ImportStall = { id: string; row: string; num: number; size: string; affiliation: string; state: string; eligible: boolean; reason: string };
export type ImportShg = { stall: string; name: string; affiliation: string; block: string; state: string; products: string };
const CODE: Record<string, string> = { "West Tripura": "WT", Gomati: "GM", "South Tripura": "ST", "North Tripura": "NT", Dhalai: "DH", Khowai: "KH", Unakoti: "UN", Sepahijala: "SP", TULM: "TU", "Out side States": "VS" };

export function buildRoster(j: Raw) {
  const warnings: string[] = [];
  const stalls: ImportStall[] = j.stalls.filter((r) => r[3]).map((r) => {
    const [own, blk, size, no, type, n] = r.map((x) => String(x ?? "").trim());
    const id = no.toUpperCase();
    const food = blk === "Food Court" || type === "Food" || id.startsWith("FS-");
    let affiliation = CODE[own] ?? "VERIFY", reason = "";
    if (food) { affiliation = "FS"; reason = "Food service stall"; }
    else if (own === "Department Stall") { affiliation = "X"; reason = "Line department / bank stall"; }
    else if (!(Number(n) > 0)) { affiliation = "VAC"; reason = "Vacant"; }
    else if (affiliation === "VERIFY") reason = `Listed as "${own}": district or group to be verified`;
    return { id, row: food ? "FS" : blk, num: Number(id.split("-").pop()) || 0, size, affiliation, state: "", eligible: !reason, reason };
  });
  const byId = new Map(stalls.map((s) => [s.id, s]));
  const shgs: ImportShg[] = [], seen = new Set<string>();
  let last: { g?: string; stall?: string; block?: string; shg?: string; cat?: string } = {};
  for (const r of j.rows) {
    const [g, size, stall, block, shg, , cat, det] = r.map((x) => String(x ?? "").trim());
    if (g !== last.g) last = { g };
    const cont = !shg && last.shg, share = !!shg && !stall && !size && !!last.stall;
    const rec = { stall: stall || (cont || share ? last.stall! : ""), block: block || (cont ? last.block! : ""), shg: shg || (cont ? last.shg! : ""), cat: cat || (cont || share ? last.cat! : "") };
    if (shg) last = { g, ...rec };
    if (!rec.shg) continue;
    for (const id of rec.stall.split(/[,;/]/).map((x) => x.trim().toUpperCase()).filter(Boolean)) {
      const s = byId.get(id);
      if (!s) { warnings.push(`${rec.shg}: stall ${id} is not on the ground plan`); continue; }
      const k = `${id}|${rec.shg.toLowerCase().replace(/\s+/g, " ")}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (CODE[g] && s.affiliation !== CODE[g] && !["FS", "X", "VAC"].includes(s.affiliation)) warnings.push(`${rec.shg} (${g}) is in stall ${id}, listed as ${s.affiliation}: confirm ownership`);
      const vs = s.affiliation === "VS";
      if (vs && rec.block && !s.state) s.state = rec.block;
      shgs.push({ stall: id, name: rec.shg.replace(/\s+/g, " "), affiliation: s.affiliation, block: vs || s.affiliation === "TU" ? "" : rec.block, state: vs ? rec.block : "", products: det || rec.cat });
    }
  }
  for (const s of stalls) if (s.eligible && !shgs.some((x) => x.stall === s.id)) warnings.push(`Stall ${s.id} is booked but has no SHG name`);
  return { stalls, shgs, warnings };
}
