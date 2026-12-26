export const CRITERIA = ["hook_strength", "engagement_potential", "editing_quality", "pacing", "visual_quality", "business_relevance", "message_clarity"] as const;
export type Criterion = (typeof CRITERIA)[number];

/** Returns the overall score (plain average of the seven criteria), or null if the AI left any out. Never fills gaps with made-up numbers. */
export function overallScore(breakdown: Record<string, unknown>): { overall: number; scores: Record<Criterion, number> } | null {
  const scores = {} as Record<Criterion, number>;
  for (const k of CRITERIA) {
    const n = Number(breakdown?.[k]);
    if (!Number.isFinite(n) || n < 1 || n > 100) return null;
    scores[k] = Math.round(n);
  }
  const overall = Math.round(CRITERIA.reduce((a, k) => a + scores[k], 0) / CRITERIA.length);
  return { overall, scores };
}

export function cleanHashtags(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out = new Set<string>();
  for (const h of list) {
    const t = String(h).trim().replace(/\s+/g, "").replace(/^#*/, "");
    if (/^[\p{L}\p{N}_]{2,40}$/u.test(t)) out.add("#" + t);
  }
  return [...out].slice(0, 15);
}

/** Rotates through the posting times from Settings. This follows your schedule, not audience data. */
export function nextPostTime(times: string[], existingCount: number): string | null {
  const valid = times.filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t));
  return valid.length ? valid[existingCount % valid.length] : null;
}
