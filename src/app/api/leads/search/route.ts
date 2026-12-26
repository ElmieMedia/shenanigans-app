import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminGuard";

// Google Places API (New) text search. Returns only what Google provides; nothing is filled in.
export async function POST(req: Request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return NextResponse.json({ error: "No GOOGLE_MAPS_API_KEY is configured. See README for how to get one." });
  const { category, city, country } = await req.json().catch(() => ({}));
  const q = [category, city, country].map((x) => String(x ?? "").trim()).filter(Boolean).join(" in ");
  if (!category || !city) return NextResponse.json({ error: "Enter a business category and a city." }, { status: 400 });
  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount,places.googleMapsUri" },
    body: JSON.stringify({ textQuery: q, pageSize: 20 }),
  });
  const j = await res.json();
  if (!res.ok) return NextResponse.json({ error: `Google refused the search: ${j?.error?.message ?? res.status}` });
  const places = (j.places ?? []).map((p: any) => ({ place_id: p.id, name: p.displayName?.text ?? "", address: p.formattedAddress ?? null, phone: p.nationalPhoneNumber ?? null, website: p.websiteUri ?? null, rating: p.rating ?? null, rating_count: p.userRatingCount ?? null, maps_url: p.googleMapsUri ?? null }));
  return NextResponse.json({ places });
}
