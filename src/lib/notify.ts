type Event = "approval" | "post_published" | "post_failed" | "booking";
const FLAG: Record<Event, string> = { approval: "notify_on_approval", post_published: "notify_on_post_published", post_failed: "notify_on_post_failed", booking: "notify_on_booking" };

/** Sends an email through Resend if a key and a notification address are configured. Never throws; failing to notify must not break the action. */
export async function notify(db: any, event: Event, subject: string, text: string): Promise<"sent" | "skipped" | "failed"> {
  try {
    const key = process.env.RESEND_API_KEY; if (!key) return "skipped";
    const { data: s } = await db.from("agency_settings").select("*").eq("id", 1).single();
    if (!s?.notify_email || !s[FLAG[event]]) return "skipped";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.NOTIFY_FROM ?? "SHENANIGANS <onboarding@resend.dev>", to: [s.notify_email], subject, text }),
    });
    return res.ok ? "sent" : "failed";
  } catch { return "failed"; }
}
