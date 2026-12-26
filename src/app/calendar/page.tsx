import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import Calendar from "@/components/Calendar";

export default async function Page() {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser(); if (!user) redirect("/login");
  const { data: isAdmin } = await sb.rpc("is_admin"); if (!isAdmin) redirect("/");
  return <Calendar />;
}
