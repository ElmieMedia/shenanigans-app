export type SiteData = {
  business: string; category: string; headline: string; tagline: string; about: string;
  services: string[]; prices: string[]; hours: string; whatsapp: string; phone: string; email: string; address: string;
  instagram: string; tiktok: string; brandColor: string; logoDataUri: string; reelLinks: string[]; photos?: string[]; slug?: string;
};

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const safeUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x.toString() : ""; } catch { return ""; } };
const hex = (c: string) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c : "#ff5a36");
function ink(c: string) { const n = parseInt(c.slice(1), 16); const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; return l > 0.6 ? "#111111" : "#ffffff"; }
const okPhoto = (u: string) => /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u);
const PH = (t: string) => `<p class="ph">Placeholder: ${esc(t)}</p>`;

/** Builds a static, script-free page. Every value is escaped; missing info becomes a visible placeholder, never invented content. */
export function renderSite(d: SiteData): string {
  const brand = hex(d.brandColor); const on = ink(brand);
  const digits = d.whatsapp.replace(/\D/g, "");
  const wa = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(`Hi ${d.business}, I'd like to book.`)}` : "";
  const list = (items: string[], empty: string) => (items.length ? `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : PH(empty));
  const links = d.reelLinks.map(safeUrl).filter(Boolean);
  const social = [["Instagram", d.instagram], ["TikTok", d.tiktok]].map(([n, u]) => [n, safeUrl(u)]).filter(([, u]) => u);
  const map = d.address.trim() ? `<iframe title="Map" loading="lazy" src="https://www.google.com/maps?q=${encodeURIComponent(d.address)}&output=embed"></iframe>` : PH("add the business address to show a map");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(d.business)}</title><meta name="description" content="${esc(d.tagline || d.about.slice(0, 150))}">
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1a1a1a;background:#fff;line-height:1.55}
header{background:${brand};color:${on};padding:48px 20px;text-align:center}header img{max-height:72px;max-width:60%;margin-bottom:12px}
h1{font-size:clamp(1.8rem,6vw,3rem);margin:0 0 8px;line-height:1.15}header p{margin:0 auto;max-width:34rem;opacity:.92}
.btn{display:inline-block;margin-top:20px;padding:14px 26px;border-radius:999px;background:${on};color:${brand};font-weight:700;text-decoration:none}
section{max-width:40rem;margin:0 auto;padding:32px 20px}h2{margin:0 0 12px;font-size:1.3rem}ul{padding-left:1.2rem;margin:0}li{margin:.3rem 0}
.ph{padding:10px 12px;border:2px dashed #c9c9c9;border-radius:8px;color:#777;font-size:.9rem;margin:0}
iframe{width:100%;height:280px;border:0;border-radius:12px}.bk{display:grid;gap:10px}.bk input,.bk select,.bk textarea{width:100%;padding:12px;border:1px solid #ccc;border-radius:10px;font:inherit}.bk button{padding:14px;border:0;border-radius:999px;background:${brand};color:${on};font-weight:700;font:inherit;cursor:pointer}.hp{position:absolute;left:-9999px;height:0;overflow:hidden}.gal{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}.gal img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:10px}.hours{white-space:pre-line}.reel{display:block;margin:8px 0;color:${brand === "#ffffff" ? "#111" : "#111"};font-weight:600}
footer{text-align:center;padding:24px;color:#777;font-size:.85rem}a{color:inherit}
</style></head><body>
<header>${d.logoDataUri ? `<img alt="${esc(d.business)} logo" src="${d.logoDataUri}">` : ""}<h1>${esc(d.headline || d.business)}</h1>${d.tagline ? `<p>${esc(d.tagline)}</p>` : ""}${wa ? `<a class="btn" href="${wa}" target="_blank" rel="noopener">Book on WhatsApp</a>` : ""}</header>
<section><h2>About</h2>${d.about ? `<p>${esc(d.about)}</p>` : PH("add a short description of the business")}</section>
<section><h2>Services</h2>${list(d.services, "add your services")}</section>
<section><h2>Prices</h2>${list(d.prices, "add your prices")}</section>
<section><h2>Photos</h2>${(d.photos ?? []).filter(okPhoto).length ? `<div class="gal">${(d.photos ?? []).filter(okPhoto).map((u, i) => `<img alt="${esc(d.business)} photo ${i + 1}" src="${u}">`).join("")}</div>` : PH("add photos of the business and work")}</section>
<section><h2>Opening hours</h2>${d.hours.trim() ? `<p class="hours">${esc(d.hours)}</p>` : PH("add opening hours")}</section>
<section><h2>Find us</h2>${map}</section>
<section><h2>Reviews</h2>${PH("add real customer reviews with permission")}</section>
<section><h2>Our Reels</h2>${links.length ? links.map((u, i) => `<a class="reel" href="${esc(u)}" target="_blank" rel="noopener">Watch Reel ${i + 1}</a>`).join("") : PH("add links to posted Reels")}</section>
${d.slug ? `<section><h2>Request a booking</h2><form class="bk" method="post" action="/api/booking"><input type="hidden" name="slug" value="${esc(d.slug)}"><div class="hp" aria-hidden="true"><label>Leave empty<input name="hp" tabindex="-1" autocomplete="off"></label></div><input name="name" required maxlength="100" placeholder="Your name" autocomplete="name"><input name="phone" required maxlength="40" type="tel" placeholder="Phone number" autocomplete="tel">${d.services.length ? `<select name="service"><option value="">Choose a service</option>${d.services.map((s) => `<option>${esc(s.slice(0, 100))}</option>`).join("")}</select>` : `<input name="service" maxlength="120" placeholder="Service">`}<input name="preferred_time" maxlength="120" placeholder="Preferred day and time"><textarea name="message" maxlength="800" rows="3" placeholder="Anything we should know?"></textarea><button type="submit">Send request</button></form></section>` : ""}
<section><h2>Contact</h2>${[d.phone && `<p>Phone: <a href="tel:${esc(d.phone.replace(/[^\d+]/g, ""))}">${esc(d.phone)}</a></p>`, d.email && `<p>Email: <a href="mailto:${esc(d.email)}">${esc(d.email)}</a></p>`, wa && `<p><a href="${wa}" target="_blank" rel="noopener">Message on WhatsApp</a></p>`, ...social.map(([n, u]) => `<p><a href="${esc(u)}" target="_blank" rel="noopener">${n}</a></p>`)].filter(Boolean).join("") || PH("add contact details")}</section>
<footer>&copy; ${new Date().getFullYear()} ${esc(d.business)}</footer></body></html>`;
}
