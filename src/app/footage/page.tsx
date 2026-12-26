import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import Footage from "@/components/Footage";

export default async function FootagePage() {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/login");
  const { data: isAdmin } = await sb.rpc("is_admin");
  if (!isAdmin) redirect("/references");
  return <Footage />;
}
