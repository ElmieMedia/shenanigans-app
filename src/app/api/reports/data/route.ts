import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminGuard";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getReport } from "@/lib/reportData";

export async function GET(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const u = new URL(req.url); const clientId = u.searchParams.get("clientId"); const month = u.searchParams.get("month") ?? "";
  if (!clientId || !/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  return NextResponse.json(await getReport(supabaseAdmin(), clientId, month));
}
