import { createHash } from "crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getReport } from "@/lib/reportData";
import ReportView from "@/components/ReportView";
import PrintButton from "./PrintButton";

export const metadata = { title: "Monthly report", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params; const db = supabaseAdmin();
  const { data: l } = await db.from("report_links").select("*").eq("token_hash", createHash("sha256").update(token).digest("hex")).maybeSingle();
  if (!l || new Date(l.expires_at) < new Date()) return <main className="min-h-screen grid place-items-center p-6 text-center"><p className="text-mute">This link isn&apos;t valid or has expired.</p></main>;
  const data = await getReport(db, l.client_id, l.month);
  const { data: ag } = await db.from("agency_settings").select("agency_name, agency_email, agency_phone, agency_logo_path").eq("id", 1).single();
  const logo = ag?.agency_logo_path ? (await db.storage.from("logos").createSignedUrl(ag.agency_logo_path, 3600)).data?.signedUrl : null;
  return (
    <main className="max-w-md mx-auto p-4 pb-16 space-y-4">
      {logo && <img src={logo} alt="" className="h-12 object-contain" />}
      <ReportView data={data} />
      {ag?.agency_name && <p className="text-xs text-mute">Prepared by {ag.agency_name}{ag.agency_email ? ` · ${ag.agency_email}` : ""}{ag.agency_phone ? ` · ${ag.agency_phone}` : ""}</p>}
      <PrintButton />
    </main>
  );
}
