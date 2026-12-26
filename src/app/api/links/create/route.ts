import { NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { requireAdmin } from "@/lib/adminGuard";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { kind, clientId, month } = await req.json().catch(() => ({}));
  if (!clientId) return NextResponse.json({ error: "Missing client." }, { status: 400 });
  const token = randomBytes(24).toString("base64url"); const hash = createHash("sha256").update(token).digest("hex");
  const db = supabaseAdmin(); const origin = new URL(req.url).origin;
  if (kind === "onboarding") {
    const { error } = await db.from("onboarding_links").insert({ client_id: clientId, token_hash: hash });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ url: `${origin}/o/${token}` });
  }
  if (kind === "report" && /^\d{4}-\d{2}$/.test(month ?? "")) {
    const { error } = await db.from("report_links").insert({ client_id: clientId, month, token_hash: hash });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ url: `${origin}/r/${token}` });
  }
  return NextResponse.json({ error: "Bad request." }, { status: 400 });
}
