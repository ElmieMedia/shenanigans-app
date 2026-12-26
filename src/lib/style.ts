export type RenderStyle = { caption_position: "bottom" | "middle"; accent: string; caption_size: number; zoom_max: number; contrast: number; saturation: number; words_per_chunk: number; trim_gap: number };
export const DEFAULT_STYLE: RenderStyle = { caption_position: "bottom", accent: "#ff5a36", caption_size: 82, zoom_max: 1.12, contrast: 1.06, saturation: 1.12, words_per_chunk: 3, trim_gap: 0.8 };

/** Clamps anything the AI returns to values the renderer supports. Unknown keys are dropped. */
export function sanitizeStyle(raw: any): RenderStyle {
  const s: RenderStyle = { ...DEFAULT_STYLE }; if (!raw || typeof raw !== "object") return s;
  const num = (k: keyof RenderStyle, lo: number, hi: number, int = false) => { const v = Number(raw[k]); if (Number.isFinite(v)) (s as any)[k] = Math.max(lo, Math.min(hi, int ? Math.round(v) : v)); };
  num("caption_size", 60, 100, true); num("zoom_max", 1, 1.25); num("contrast", 1, 1.2); num("saturation", 1, 1.4); num("words_per_chunk", 1, 4, true); num("trim_gap", 0.4, 1.2);
  if (raw.caption_position === "bottom" || raw.caption_position === "middle") s.caption_position = raw.caption_position;
  if (typeof raw.accent === "string" && /^#[0-9a-fA-F]{6}$/.test(raw.accent)) s.accent = raw.accent;
  return s;
}
