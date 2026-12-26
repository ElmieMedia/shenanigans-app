export type Check = { id: string; label: string; pass: boolean; detail: string; weight: "high" | "medium" | "low" };

/** Deterministic checks on the page's HTML. It can't measure real mobile rendering or real-world speed. */
export function analyzeHtml(html: string, finalUrl: string, ms: number, bytes: number): Check[] {
  const has = (re: RegExp) => re.test(html);
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? "";
  const metaDesc = html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i)?.[1]?.trim() ?? "";
  const h1s = (html.match(/<h1[\s>]/gi) ?? []).length;
  const imgs = html.match(/<img\b[^>]*>/gi) ?? []; const noAlt = imgs.filter((i) => !/\balt=["'][^"']+["']/i.test(i)).length;
  return [
    { id: "https", label: "Uses HTTPS", pass: finalUrl.startsWith("https://"), detail: finalUrl.startsWith("https://") ? "Secure connection." : "Visitors see a 'Not secure' warning.", weight: "high" },
    { id: "viewport", label: "Mobile viewport set", pass: has(/<meta[^>]+name=["']viewport["']/i), detail: has(/<meta[^>]+name=["']viewport["']/i) ? "Present." : "Missing, so phones may show a tiny desktop page.", weight: "high" },
    { id: "title", label: "Has a page title", pass: title.length >= 10 && title.length <= 70, detail: title ? `“${title.slice(0, 80)}” (${title.length} characters; aim for 10 to 70).` : "No title found.", weight: "medium" },
    { id: "desc", label: "Has a meta description", pass: metaDesc.length >= 50, detail: metaDesc ? `${metaDesc.length} characters.` : "Missing, so Google picks random text for search results.", weight: "medium" },
    { id: "h1", label: "Exactly one main heading", pass: h1s === 1, detail: `${h1s} main heading(s) found.`, weight: "low" },
    { id: "alt", label: "Images have descriptions (alt text)", pass: imgs.length === 0 || noAlt === 0, detail: imgs.length ? `${noAlt} of ${imgs.length} images lack alt text.` : "No images found.", weight: "low" },
    { id: "whatsapp", label: "WhatsApp or phone link to contact you", pass: has(/wa\.me\/|api\.whatsapp\.com|href=["']tel:/i), detail: has(/wa\.me\/|api\.whatsapp\.com|href=["']tel:/i) ? "Found." : "No tap-to-chat or tap-to-call link found.", weight: "high" },
    { id: "social", label: "Links to social accounts", pass: has(/instagram\.com|tiktok\.com|facebook\.com/i), detail: has(/instagram\.com|tiktok\.com|facebook\.com/i) ? "Found." : "No Instagram, TikTok or Facebook link found.", weight: "low" },
    { id: "og", label: "Looks good when shared (Open Graph tags)", pass: has(/property=["']og:title["']/i), detail: has(/property=["']og:title["']/i) ? "Present." : "Missing.", weight: "low" },
    { id: "size", label: "Page size reasonable", pass: bytes < 1_000_000, detail: `HTML is ${(bytes / 1024).toFixed(0)} KB; server answered in ${ms} ms (measured from our server, not a visitor's phone).`, weight: "medium" },
  ];
}
