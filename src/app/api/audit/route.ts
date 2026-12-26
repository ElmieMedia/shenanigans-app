import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminGuard";
import { safeFetch } from "@/lib/ssrf";
import { analyzeHtml } from "@/lib/audit";

export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { url } = await req.json().catch(() => ({}));
  let u = String(url ?? "").trim(); if (u && !/^https?:\/\//i.test(u)) u = "https://" + u;
  try { new URL(u); } catch { return NextResponse.json({ error: "That isn't a valid website address." }, { status: 400 }); }
  try {
    const page = await safeFetch(u);
    if (page.status >= 400) return NextResponse.json({ error: `The site answered with an error (HTTP ${page.status}), so it wasn't audited.` });
    const checks = analyzeHtml(page.html, page.finalUrl, page.ms, page.bytes);
    let advice: string | null = null;
    const key = process.env.GEMINI_API_KEY;
    if (key) {
      const text = page.html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 3000);
      const prompt = `A small local business website was checked. Results: ${checks.map((c) => `${c.label}: ${c.pass ? "pass" : "FAIL"} (${c.detail})`).join("; ")}.\nVisible text (start): ${text}\nGive 5 prioritised, concrete improvements for turning more visitors into customers. Base them only on the results and text above; do not claim anything about design or speed that you can't know. Plain text, numbered.`;
      const gen = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }) });
      advice = (await gen.json())?.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
    }
    return NextResponse.json({ finalUrl: page.finalUrl, checks, advice });
  } catch (e) { return NextResponse.json({ error: `Couldn't audit that site: ${(e as Error).message}` }); }
}
