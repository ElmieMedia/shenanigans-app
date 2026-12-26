"use client";
import OnboardingForm from "@/components/OnboardingForm";
export default function PublicOnboarding({ token }: { token: string }) {
  return <OnboardingForm submitLabel="Submit my details" onSubmit={async (fd) => {
    fd.set("token", token);
    const res = await fetch("/api/onboard", { method: "POST", body: fd });
    return res.ok ? null : (await res.json().catch(() => ({}))).error ?? "Something went wrong.";
  }} />;
}
