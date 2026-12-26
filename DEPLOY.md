# Putting SHENANIGANS online (from an Android phone)

You will create 4 free accounts, then paste a few things. Take it one part at a time. Total: about 1 hour the first time.

Keep a note (a password manager is best) of every key you copy. **Never paste keys into chats, screenshots or public places.**

---

## Part 1: Get the code onto GitHub
Vercel deploys from GitHub, and GitHub's phone website can't unpack zip files. Easiest phone-only route is the Termux app:

1. Install **Termux** from **F-Droid** (f-droid.org). The Play Store version is outdated.
2. Make a free account at github.com. Create a new **private** repository called `shenanigans` (empty: no README).
3. In GitHub: Settings > Developer settings > Personal access tokens > Tokens (classic) > Generate new token. Tick **repo**. Copy the token.
4. Download `shenanigans-final.zip` to your phone (it lands in Downloads).
5. In Termux, run these one at a time:
```
pkg install -y git unzip
termux-setup-storage
cd ~
unzip ~/storage/downloads/shenanigans-final.zip
cd shenanigans
git init -b main
git add .
git commit -m "first version"
git remote add origin https://github.com/YOUR_USERNAME/shenanigans.git
git push -u origin main
```
When asked for a password, paste the token. (If you already have an old repo you want to keep using, push to that instead; the old files will be replaced.)

No Termux? Borrow any computer for 10 minutes, unzip, and drag the folder into GitHub's "uploading an existing file" page.

## Part 2: Supabase (database, logins, file storage)
1. supabase.com > new project (free plan is fine to start; pick the region closest to you). Save the database password.
2. **SQL Editor** > New query > paste everything from `supabase/setup-all.sql` > **Run**. It should say success. (Run it only once.)
3. **Project Settings > API**: copy the **Project URL**, the **anon public** key and the **service_role** key (secret!).
4. Storage limits: the free plan caps each file at 50 MB. Raw footage is usually bigger, so upgrade to Pro (Project Settings > Storage) when you start filming real clients, then raise the limit there.

## Part 3: Your private admin login
1. Supabase > **Authentication > Users > Add user**: your email and a strong password. Tick auto-confirm.
2. **Authentication > Sign In / Providers**: turn **OFF** "Allow new users to sign up". This is what keeps the app private.
3. **SQL Editor**, run this with your email:
```
insert into public.admins (user_id) select id from auth.users where email = 'YOUR_EMAIL';
```
4. Make your encryption key: run `select encode(gen_random_bytes(32),'hex');` and copy the 64-character result. It protects Wi-Fi passwords and Instagram tokens. **Back it up**: if you lose it, those saved secrets can't be read again.

## Part 4: Other keys
- **Gemini** (needed for all AI features): aistudio.google.com > Get API key.
- **Google Maps** (optional, lead search): console.cloud.google.com > create project > enable billing > APIs > enable **Places API (New)** > Credentials > create API key > restrict it to Places API.
- **Resend** (optional, email alerts): resend.com > sign up > API Keys > create. With the free test sender it can only email the address you signed up with, which is fine for personal alerts. Then turn alerts on in Settings > Notifications.
- **CRON_SECRET** (optional): any long random string you make up (used for automatic publishing).

## Part 5: Vercel (the website itself)
1. vercel.com > sign in with GitHub > **Add New > Project** > pick `shenanigans` > before deploying, open **Environment Variables** and add:

| Name | Value |
|---|---|
| NEXT_PUBLIC_SUPABASE_URL | Project URL |
| NEXT_PUBLIC_SUPABASE_ANON_KEY | anon public key |
| SUPABASE_SERVICE_ROLE_KEY | service_role key |
| GEMINI_API_KEY | Gemini key |
| SECRETS_ENCRYPTION_KEY | the 64-character key |
| GOOGLE_MAPS_API_KEY | (optional) |
| RESEND_API_KEY | (optional) email alerts |
| CRON_SECRET | (optional) |

2. **Deploy**. Open the address Vercel gives you and sign in with your admin email.
3. Long AI jobs (analysing big videos) can run past the free plan's time limit. If you see timeouts, upgrade Vercel or keep clips shorter.

## Part 6: The video editing worker (needed for "Edit into Reel")
It needs ffmpeg and runs all day, so it lives on **railway.app** (paid, a few dollars a month; check current pricing).
1. railway.app > sign in with GitHub > New Project > Deploy from GitHub repo > `shenanigans`.
2. Service **Settings > Root Directory**: `worker`.
3. **Variables**: `SUPABASE_URL` (Project URL), `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEY` (the worker analyses recordings over 200 MB, up to 3 hours). For automatic Instagram posting also add `APP_URL` (your Vercel address, no trailing slash) and `CRON_SECRET` (same value as in Vercel).
4. Deploy. Logs should say "Worker started." If it runs out of memory, add `WHISPER_MODEL` = `tiny`.

## Part 7: First test (do this before any real client)
1. **Settings**: set your prices and minimum score.
2. **Reference Studio**: add a test client, a collection, upload a short video, tap **Analyze**.
3. **Footage**: new session, upload a short clip, **Find best moments**, approve one, **Edit into Reel**, then **Write caption and score**.
4. **Get approval link**, open it on another device/incognito, and approve.
5. **Calendar**: schedule it. Mark as posted after posting manually.

If something breaks, send me the exact message you see.

## Before real clients
- Have a **South African attorney review the contract template** and your privacy approach (POPIA applies to footage of customers and staff).
- **Instagram auto-posting** needs a Meta developer app with the `instagram_content_publish` permission approved (App Review). Until then, post manually and tap "Mark as posted". **TikTok** is always manual for now.
- Instagram tokens expire (about 60 days). Reconnect when posts start failing with a token error.
- Use only music you have the rights to.
- Public links and the booking form are rate limited, and links are unguessable and expire, but don't share them publicly.
- Supabase free projects pause when unused and don't include automatic backups. Upgrade before relying on it, and export your data regularly.
- Every feature was tested here on test data only, never on your live accounts. Expect small fixes on first use.
