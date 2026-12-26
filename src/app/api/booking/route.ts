import { supabaseAdmin } from "@/lib/supabase/admin";
import { clientKey, limited } from "@/lib/rateLimit";
import { notify } from "@/lib/notify";
import { esc } from "@/lib/siteTemplate";

const CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; sandbox";
const page = (msg: string, slug?: string) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;max-width:30rem;margin:15vh auto;padding:0 20px;text-align:center"><p style="font-size:1.1rem">${esc(msg)}</p>${slug ? `<p><a href="/s/${encodeURIComponent(slug)}">Back to the website</a></p>` : ""}</body>`, { headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": CSP } });
const clip = (v: FormDataEntryValue | null, n: number) => String(v ?? "").trim().slice(0, n);

// Public endpoint used by the booking form on published client websites.
export async function POST(req: Request) {
  const f = await req.formData().catch(() => null);
  if (!f) return page("Something went wrong. Please try again.");
  const slug = clip(f.get("slug"), 80);
  if (clip(f.get("hp"), 10)) return page("Thank you! We'll be in touch.", slug); // honeypot: bots fill this in; pretend success
  const db = supabaseAdmin();
  const { data: site } = await db.from("websites").select("id, client_id, published, clients(business_name)").eq("slug", slug).maybeSingle();
  if (!site?.published) return page("This booking form isn't available.");
  if (await limited(db, clientKey(req, "booking", slug), 5, 60)) return page("Too many requests. Please try again later or contact the business directly.", slug);
  const name = clip(f.get("name"), 100), phone = clip(f.get("phone"), 40);
  if (!name || phone.replace(/\D/g, "").length < 7) return page("Please go back and enter your name and a valid phone number.", slug);
  const row = { website_id: site.id, name, phone, service: clip(f.get("service"), 120) || null, preferred_time: clip(f.get("preferred_time"), 120) || null, message: clip(f.get("message"), 800) || null };
  const { error } = await db.from("bookings").insert(row);
  if (error) return page("Sorry, we couldn't save your request. Please try again.", slug);
  const biz = (site as any).clients?.business_name ?? "a client";
  await notify(db, "booking", `New booking request for ${biz}`, `${row.name} (${row.phone}) asked to book${row.service ? ` ${row.service}` : ""}${row.preferred_time ? ` for ${row.preferred_time}` : ""}.\n${row.message ?? ""}`);
  return page("Thank you! Your request was sent. We'll contact you to confirm.", slug);
}
