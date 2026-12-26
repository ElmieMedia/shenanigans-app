import dns from "dns/promises";
import net from "net";

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (net.isIPv6(ip)) { const l = ip.toLowerCase(); return l === "::1" || l === "::" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l.startsWith("::ffff:"); }
  return true;
}

/** Fetches a public web page for auditing. Refuses private/internal addresses, limits redirects, size and time.
 *  Note: DNS is checked right before fetching; a hostile DNS server could still change answers in between. Audit only URLs you trust enough for that. */
export async function safeFetch(input: string, maxBytes = 1_500_000, timeoutMs = 10_000) {
  let url = new URL(input); const t0 = Date.now();
  for (let hop = 0; hop < 4; hop++) {
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only http and https links can be audited.");
    const addrs = await dns.lookup(url.hostname, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error("That address isn't a public website.");
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs), headers: { "user-agent": "ShenanigansAudit/1.0" } });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { url = new URL(res.headers.get("location")!, url); continue; }
    const reader = res.body?.getReader(); const chunks: Uint8Array[] = []; let size = 0;
    while (reader) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > maxBytes) { await reader.cancel(); break; } chunks.push(value); }
    return { finalUrl: url.toString(), status: res.status, ms: Date.now() - t0, bytes: size, html: Buffer.concat(chunks).toString("utf8") };
  }
  throw new Error("Too many redirects.");
}
