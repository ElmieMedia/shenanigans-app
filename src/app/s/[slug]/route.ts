import { supabaseAdmin } from "@/lib/supabase/admin";

// Serves a published client website. The page is static HTML and the CSP below blocks scripts and gives it an isolated origin,
// so even odd content can't reach the admin app's session.
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { data } = await supabaseAdmin().from("websites").select("html, published").eq("slug", slug).maybeSingle();
  if (!data?.published) return new Response("Not found", { status: 404 });
  return new Response(data.html, { headers: {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": "default-src 'none'; img-src data: https:; style-src 'unsafe-inline'; frame-src https://www.google.com; form-action 'self'; base-uri 'none'; sandbox allow-popups allow-popups-to-escape-sandbox allow-forms",
    "x-content-type-options": "nosniff", "cache-control": "public, max-age=60",
  } });
}
