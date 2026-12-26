import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import Studio from "@/components/Studio";

export default async function ReferencesPage() {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/login");
  const { data: isAdmin } = await sb.rpc("is_admin");
  if (!isAdmin) {
    return (
      <main className="p-6 max-w-md mx-auto">
        <h1 className="font-display text-2xl font-bold">No admin access</h1>
        <p className="text-mute mt-2">This account isn&apos;t set up as the admin. Follow part 3 of DEPLOY.md to add it.</p>
      </main>
    );
  }
  return <Studio />;
}
