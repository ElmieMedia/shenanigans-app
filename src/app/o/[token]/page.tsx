import { createHash } from "crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import PublicOnboarding from "./PublicOnboarding";

export const metadata = { title: "Welcome", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { data: l } = await supabaseAdmin().from("onboarding_links").select("used_at, expires_at, clients(business_name)").eq("token_hash", createHash("sha256").update(token).digest("hex")).maybeSingle();
  if (!l || l.used_at || new Date(l.expires_at) < new Date()) return <main className="min-h-screen grid place-items-center p-6 text-center"><p className="text-mute">This link isn&apos;t valid or has already been used. Please ask your agency for a new one.</p></main>;
  return (
    <main className="max-w-md mx-auto p-4 pb-16 space-y-4">
      <h1 className="font-display text-2xl font-bold">Welcome{(l.clients as any)?.business_name ? `, ${(l.clients as any).business_name}` : ""}!</h1>
      <p className="text-mute text-sm">Tell us about your business so we can create content that fits. Skip anything you&apos;re unsure about.</p>
      <PublicOnboarding token={token} />
    </main>
  );
}
