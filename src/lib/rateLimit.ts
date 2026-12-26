import { createHash } from "crypto";

export function clientKey(req: Request, route: string, extra = "") {
  const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  return createHash("sha256").update(`${route}|${extra}|${ip}`).digest("hex");
}

/** Returns true when this caller has used up its allowance. Counting and recording are separate steps, so a burst of
 *  simultaneous requests can slip a few extra through; this is meant to stop spam, not to be exact. */
export async function limited(db: any, key: string, max: number, windowMinutes: number): Promise<boolean> {
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString();
  const { count } = await db.from("rate_hits").select("*", { count: "exact", head: true }).eq("key", key).gte("at", since);
  if ((count ?? 0) >= max) return true;
  await db.from("rate_hits").insert({ key });
  if (Math.random() < 0.02) await db.from("rate_hits").delete().lt("at", new Date(Date.now() - 86_400_000).toISOString());
  return false;
}
