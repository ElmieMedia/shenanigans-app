export type LeadSignals = { website_status?: string | null; last_post_date?: string | null; followers?: number | null; rating?: number | null };
export type LeadFilters = { minFollowers: number; maxFollowers: number; minRating: number; inactiveDays: number };
export const DEFAULT_FILTERS: LeadFilters = { minFollowers: 1000, maxFollowers: 20000, minRating: 4, inactiveDays: 14 };

/** Scores only from data you entered. Unknown signals are skipped, never guessed. Thresholds come from Settings. */
export function scoreLead(l: LeadSignals, f: LeadFilters = DEFAULT_FILTERS): { score: number | null; tier: "HOT" | "WARM" | "SKIP" | null; known: number } {
  let pts = 0, max = 0, known = 0;
  if (l.website_status && l.website_status !== "unknown") { known++; max += 30; pts += l.website_status === "none" ? 30 : l.website_status === "poor" ? 20 : 0; }
  if (l.last_post_date) { known++; max += 25; const days = (Date.now() - new Date(l.last_post_date).getTime()) / 864e5; pts += days >= f.inactiveDays ? 25 : days >= f.inactiveDays / 2 ? 10 : 0; }
  if (l.followers != null) { known++; max += 25; pts += l.followers >= f.minFollowers && l.followers <= f.maxFollowers ? 25 : 0; }
  if (l.rating != null) { known++; max += 20; pts += l.rating >= f.minRating ? 20 : 0; }
  if (!known) return { score: null, tier: null, known: 0 };
  const score = Math.round((pts / max) * 100);
  return { score, tier: score >= 70 ? "HOT" : score >= 40 ? "WARM" : "SKIP", known };
}
