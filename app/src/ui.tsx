import type { CSSProperties } from "react";
export function Ring({ v, of, unit, light }: { v: number; of: number; unit?: string; light?: boolean }) {
  return <div className={`ring ${light ? "light" : ""}`} style={{ "--v": Math.min(1, v / of) } as CSSProperties} role="img" aria-label={`${v}${unit ?? ` out of ${of}`}`}>
    <svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" />{v > 0 && <circle className="arc" cx="32" cy="32" r="27" pathLength={1} />}</svg><b>{v}{unit}{!unit && <small>/{of}</small>}</b></div>;
}
export const Bars = ({ list, m }: { list: string[][]; m: number[] }) => <ul className="bars">{list.map(([n], i) => <li key={n}><span>{n}</span><i style={{ "--p": `${m[i] * 10}%` } as CSSProperties} /><b>{m[i]}</b></li>)}</ul>;
export const Pin = () => <svg className="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-7.2 7-12.5A7 7 0 0 0 5 9.500C5 14.800 12 22 12 22Z" /><circle cx="12" cy="9.500" r="2.500" /></svg>;
const PATHS = { map: "M9 4 3 6.500V20l6-2.500 6 2.500 6-2.500V4l-6 2.500L9 4ZM9 4v13.500M15 6.500V20", stalls: "M4 10h16v10H4zM3 10l2-6h14l2 6M9 20v-6h6v6", products: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8", mine: "M12 3l2.700 5.600 6.100.800-4.500 4.300 1.100 6.100L12 16.900 6.600 19.800l1.100-6.100L3.200 9.400l6.100-.800z" };
export const Icon = ({ k }: { k: keyof typeof PATHS }) => <svg className="ico" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[k]} /></svg>;
export const Emblem = ({ big }: { big?: boolean }) => <div className={`emblem ${big ? "big" : ""}`}><img src="./trlm.webp" alt="Tripura Rural Livelihood Mission logo" /><img src="./saras.webp" alt="21st Regional SARAS Fair logo" /></div>;
