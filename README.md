# SHENANIGANS (stages 1-8)

Everything below can be done from an Android phone browser.

## Stage 1: Reference Video Studio
- Private admin login (no public sign-up)
- Clients, reference collections per client
- Multi-video upload with per-file progress, automatic resume after interruptions, retry on failure
- Saved reference links (kept as inspiration)
- Style brief + choose which elements the AI learns from
- Preview, replace and remove references
- AI analysis of uploaded videos (needs a Gemini API key)

## Stage 2: Footage (added)
- Filming sessions per client and date, multi-file resumable uploads into a private bucket
- "Find best moments": AI suggests clips with timestamps, hook ideas and reasons, guided by that client's style briefs and analysed references
- Review screen: play each clip, approve or reject. Approved clips are what the editing stage will use.
- AI timestamps are suggestions, so always check them in the player before approving.

## Stage 3: Editing (added)
Approve a clip, tap **Edit into Reel**. A separate worker (the `worker/` folder) renders it:
- cut to the approved moment, 9:16 (1080x1920), automatic crop to fill
- hook text in the first seconds, animated word-by-word captions (speech-to-text with Whisper), business-name watermark
- slow zoom, light colour correction, loudness normalisation
- output is an MP4 you can watch and download in the app. Nothing is published.
Honest limits: captions are machine-transcribed, so check spelling. The editing style follows fixed defaults for now; reference analyses guide which moments are picked, not the render settings yet. Music, sound effects, pause trimming and transitions between clips are not included yet. The pipeline was tested on a generated video; speech captions have not been tested on real speech.

## Stage 4: Captions, hashtags and quality score (added)
On a finished Reel tap **Write caption and score**. The AI watches the rendered video and writes hook, payoff, caption, description, hashtags and CTA (HOOK > PAYOFF > CTA). It also scores 7 criteria from 1-100; the overall score is their average, calculated by the app. Below your minimum (Settings, default 80) the Reel is flagged for improvement. You can edit every field before saving.
- The score is an AI critique of the video, not a prediction of real views.
- Suggested posting times rotate through the times in Settings (default 12:00 and 18:00). They follow your schedule, not audience data.
- The AI is told not to invent prices, contacts or claims and to leave [placeholders]. Always read before approving.
- Settings page: minimum score, posting times, reels per month, posts per week. (Currency, prices and contracts come with the money module.)

## Stage 5 (added)
- **Client approval**: on a Reel with a caption, tap "Get approval link". The client opens it (no login), watches the Reel, reads the caption and taps Approve or Request changes. The link works for one Reel only and expires in 14 days. The database refuses to schedule any Reel that isn't approved.
- **Calendar**: approved Reels can be scheduled for Instagram or TikTok. Automatic posting is NOT connected: you post it yourself and tap "Mark as posted". "Published" is reserved for platform-confirmed posts (needs the platform APIs).
- **Dashboard**: real counts only. Performance metrics show as unavailable until a platform is connected.
- **Leads**: manual entry, 0-100 score (HOT/WARM/SKIP) from only the facts you entered, folders, pipeline stages, automatic Day 1/3/7/30 follow-ups, conversation notes.
- **Sales Closer**: WhatsApp, Instagram DM, email, 60-second call script and follow-up messages written from the lead's facts and your Settings prices. Copy or open in WhatsApp.
- **Money**: draft contracts from your settings, with legal-review flags; marking signed locks the terms. Invoices, paid/unpaid/overdue, payment dates, copy-and-send reminders, paste-in payment links.
- **Settings**: currency, prices, fees, contract length, notice period, targets, minimum score, posting times.

## Stage 6 (added)
- **Clients / onboarding**: create a one-time link for the client to fill in (business details, hours, services, prices, contacts, brand colours, logo, filming availability, socials, preferences, excluded content), or fill it in yourself. Welcome message to copy or open in WhatsApp (sending is manual).
- **Wi-Fi details**: stored with the password encrypted (AES-256-GCM), revealed only to you, never on the client form. Needs one extra Vercel variable, `WIFI_ENCRYPTION_KEY`. To make it: in Supabase SQL Editor run `select encode(gen_random_bytes(32),'hex');` and paste the result as the variable.
- **Websites**: AI writes headline/tagline/about from the owner's description, the page is built from onboarding details with dashed placeholders for anything missing (photos, reviews, etc.). Preview, edit the copy, publish at `/s/<name>` (static, script-free, isolated), or download the .html. Booking = WhatsApp message.
- **Website audit**: checks HTTPS, mobile viewport, title, description, headings, alt text, contact links and more, plus AI suggestions. It reads the page code; it can't judge real phone rendering or real speed.
- **Reports**: per client per month. Real numbers from this app (Reels made, scores, approvals, posts). Platform figures (views, reach, likes...) are typed in by you from each platform's insights and labelled that way; unavailable stays unavailable. Engagement rate is only calculated when all needed figures exist. Share link (30 days) with Save as PDF.

## Stage 7 (added)
**Video editing extras** (all run in the worker):
- *Trim long pauses*: cuts silences between spoken words (Whisper timestamps), captions are re-timed to match. Needs detected speech.
- *Music and sound effects*: upload tracks in Settings > Audio library (you confirm you have the rights; the app can't check licences). Music is levelled and ducked under speech; one sound effect can play at the start.
- *Reference-driven style*: in Reference Studio tap "Create from references" on a collection. The AI converts the analysis into renderer settings (caption position/colour/size, zoom, grade, caption pace, pause tightness). Choose that style when editing. It can't copy specific transitions or music.
- *Combine clips*: tick "Include in a combined Reel" on 2+ approved clips, then "Combine". Clips are joined with short crossfades; hook only on the first clip.

**Websites**: up to 6 photos per site (shrunk on your phone), shown in a gallery after Rebuild.

**Google Maps lead search** (Leads > Search Google Maps): needs `GOOGLE_MAPS_API_KEY` (Google Cloud Console > enable "Places API (New)" > create an API key, restrict it to that API; billing must be enabled and Google charges per search). Results are Google's real data; followers and last-post date stay unknown. The 4+ rating and no-website filters apply to what Google returns.

**Instagram auto-publishing** (Clients > Instagram publishing, Calendar > Publish due posts): uses Meta's official Graph API (create Reel container, wait for processing, publish). Requirements: client's Instagram is a Business/Creator account linked to a Facebook Page; a Meta developer app with `instagram_content_publish` approved through Meta App Review (takes time); a long-lived access token (expires, usually about 60 days, so reconnect when it does). A post becomes "published" only after Instagram returns a media ID; failures show Instagram's own error and can be retried. Optional automatic runs: give the worker `APP_URL` (your Vercel address) and `CRON_SECRET` (same value in Vercel), and it triggers the publisher every 5 minutes. Not tested against live Instagram.

Encryption key: variable `SECRETS_ENCRYPTION_KEY` (the older name `WIFI_ENCRYPTION_KEY` still works).

## Stage 8 (added)
- **Settings is now complete**: agency name/logo/contact, prices, payment info, content targets, lead filters (used in scoring and Google results), AI editing defaults and caption tone/language, notification settings, audio library, data backup download.
- **Email notifications** (Resend): approvals/change requests, posts published or failed, website bookings. Needs `RESEND_API_KEY`.
- **Long recordings**: files over 200 MB are analysed by the worker (480p copy sent to the AI; clip times stay exact). Up to 3 hours.
- **Calendar month grid** (list view still available).
- **Beat sync**: tick "Pulse to music beat". The beat is detected from the chosen track and the zoom pulses on each beat. Cuts are not snapped to the beat. Tracks without a steady beat are skipped and the job log says so.
- **More transitions** when combining clips: fade, fade to black, dissolve, slide left/right, wipe, circle open, pixelate, radial, smooth.
- **Website booking requests**: form on the published site (name, phone, service, preferred time) with spam protection; requests appear under Websites with confirm/decline/WhatsApp.
- **Backups**: Settings > Download data backup (records only, no files or secrets).
- **Rate limiting** on approval, onboarding and booking endpoints.

## Still NOT built (be aware)
- TikTok publishing (its API requires an audited app and domain verification; post TikTok manually for now)
- Automatic WhatsApp messages (needs WhatsApp Business API)
- Lead search on Instagram/TikTok (no permitted API for it)
- Payment-provider link generation and automatic reminders
- Automatic platform metrics for reports (enter figures manually), a live booking calendar on websites (requests only)
- Cuts snapped to the beat (only zoom pulses follow it)
- Not run against live services; expect fixes on first use

### Editing worker (needs a paid host)
The worker needs ffmpeg and runs all the time, so it can't live on Vercel. Railway (railway.app) works from a phone browser:
1. New Project > Deploy from GitHub repo > pick this repo. In the service Settings set **Root Directory** to `worker`.
2. Variables: `SUPABASE_URL` (your project URL) and `SUPABASE_SERVICE_ROLE_KEY`. Keep the service key private.
3. Deploy. Logs should say "Worker started." Check the host's current pricing. Expect a few dollars a month for a small always-on service.
4. If renders fail with out-of-memory, set the build variable `WHISPER_MODEL=tiny`.
Free Supabase caps files at 50 MB; a 30-second Reel is typically well under that.

## What does NOT work yet
- Analysis of Instagram/TikTok/YouTube links. Those platforms block downloads, so the app marks them "inaccessible" instead of pretending.
- Music, sound effects, pause trimming, multi-clip edits, quality scoring, approvals, publishing, CRM, payments, website builder, reports. Not built yet.
- Reference videos are analysed inside a web request (up to 200 MB). Raw footage over 200 MB goes through the worker instead.
- Not yet run against a live Supabase project or the live Gemini API. Expect small fixes on first run.

## Setup
Follow **DEPLOY.md** (step by step, written for an Android phone). Database: run `supabase/setup-all.sql` once.

## Security notes
- Row Level Security is on for every table; only accounts listed in `admins` can read or write.
- Videos live in a private bucket; previews use 10-minute signed links.
- The service key is only used in `src/app/api/analyze/route.ts` on the server.
