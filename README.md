# TRACES

A map-first travel journal for shared trips, photos, and the details worth keeping. This repository starts from a blank project and contains a working React web app, an explicitly local-only mode, Supabase migrations and an authenticated Trace Edge Function.

## Run locally

Requirements: Node.js 20.19+ (Node 22 LTS recommended) and npm.

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Open the Vite URL printed in the terminal. With Supabase variables empty, TRACES opens in **Local only** mode. Trips and memory metadata persist in browser local storage. Captured image blobs are saved in IndexedDB before the memory is created. The app explicitly labels those memories as local and does not claim that they reached the cloud. The journal starts empty. Content created in this mode remains on this device and is not synchronized.

The map uses a clickable preview when configured. Without a token, the app explains how to enable it. Set `VITE_MAPBOX_ACCESS_TOKEN` to enable the Mapbox GL JS v3 map, map clustering, map clicks, and geolocation controls. Restrict this public token to your app URLs in Mapbox. The manual location picker uses permanent forward geocoding because selected results are stored with memories; Mapbox requires a billing-enabled account for permanent geocoding. The picker also accepts manually entered coordinates when Mapbox is unavailable. See the [Geocoding API storage rules](https://docs.mapbox.com/api/search/geocoding/#storing-geocoding-results).

## Deploy to Vercel

This project includes `vercel.json` for React Router deep links and [VERCEL_DEPLOYMENT.md](VERCEL_DEPLOYMENT.md) with the Vercel build settings and credential destinations. Use `.env.vercel.example` as the paste-ready list of frontend variable names. Gemini belongs in Supabase Edge Function secrets; Google OAuth credentials belong in Supabase Auth and Google Cloud, not Vercel.

## Environment and secrets

Copy `.env.example` to `.env` for frontend values:

| Variable | Used by | Notes |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Frontend | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Frontend | Public anon key; database access remains protected by RLS |
| `VITE_MAPBOX_ACCESS_TOKEN` | Frontend | URL-restricted public Mapbox token |
| `GEMINI_API_KEY` | Supabase Edge Function only | Set as a Supabase secret. It must never be added to `.env`, source code, or a mobile bundle. |

Google OAuth client ID and secret belong in Supabase Auth provider settings (or the matching local Supabase CLI environment settings). Never put Google client secrets, a Supabase service-role key, or the Gemini key in Vite variables.

## Supabase setup

1. Install the Supabase CLI and Docker Desktop, then run `supabase start`.
2. Apply the schema with `supabase db reset` (this runs `supabase/migrations/202612020001_initial_schema.sql`).
3. Use `supabase status` to copy the local API URL and anon key into `.env`.
4. Configure Google as an Auth provider in Supabase and set its OAuth callback URL in Google Cloud. For hosted projects, add the app's local and deployed URLs to Supabase's redirect allowlist. In Realtime settings, disable public channel access; TRACES uses private channels with topic RLS.
5. Add Mapbox's public token to `.env` if you want a geographic map.
6. Store the Gemini key on the server and deploy Trace:

   ```powershell
   supabase secrets set GEMINI_API_KEY=your-key
   supabase functions deploy trace-chat
   ```

   For local Edge Function development, create a private `supabase/.env.local` containing `GEMINI_API_KEY=...` and run `supabase functions serve trace-chat --env-file supabase/.env.local`. Do not commit this file.

The migration creates profiles on auth signup, trips, members and email invitations, memories, notes, trip messages, sharing sessions and latest live locations, notifications, device tokens, Trace interactions, usage-limit accounting, a private `memory-photos` bucket, and RLS policies. Trace runs with the caller's JWT and anon key; it does not use a service-role key. It uses a selective trip context, exposes only read tools (`get_trip_context`, `search_trip_memories`), validates the trip through RLS, and permits at most 20 requests per authenticated user per hour. Participant-directed messages are not exposed as AI tools. The invite dialog records an invitation but does not send email; the invitee joins by signing in with the invited Google email.

Types in `src/lib/database.types.ts` are maintained alongside the migration. After changing the schema, regenerate against a running local project and review the diff:

```powershell
npx supabase gen types typescript --local | Set-Content -Encoding utf8 src/lib/database.types.ts
```

## Current application capabilities

- Responsive app shell with trips, map, memory gallery, photo capture, profile, and Trace.
- Private Supabase trips and memories, image storage, signed image URLs, and Realtime refresh when cloud configuration and the SQL migration are installed.
- Trip invitations by email address (the app records the invitation but does not send email) and revocable share links. Share links grant viewer or editor access, expire after seven days, allow up to ten joins, and store only a token hash. Joining a link requires sign-in and an explicit Join action.
- Native live-location sharing controls on each trip. Sharing is opt-in, visible to trip members, lasts for a selected duration, can be stopped manually, and updates latest-position markers on the map. The browser does not claim background tracking.
- A private in-app notification inbox, weather preferences, and opt-in native push registration.
- An Open-Meteo weather checker with a 30-minute forecast cache and one-per-trip/day deduplication for approaching-rain alerts. Cloud scheduling requires the SQL in `supabase/schedule-weather-alerts.sql`.
- Local photo-first saving to IndexedDB, local/cloud status labels, immediate upload retry with backoff, and retry when connectivity returns.
- An installable PWA shell. Mapbox is lazy-loaded and excluded from the app-shell precache; a configured Mapbox token is required for maps.

## Cloud setup for invites, weather, and push

1. Apply `supabase/migrations/202612020001_initial_schema.sql`, then `supabase/migrations/202612020002_atomic_trip_creation.sql` in the hosted project's SQL Editor. The migrations include RLS, invite-link and atomic trip-creation RPCs, location sessions, notification preferences, and the forecast cache.
2. Deploy the Edge Functions from the repository root:

   ```powershell
   supabase functions deploy trace-chat
   supabase functions deploy weather-alerts
   supabase functions deploy send-push
   ```

3. Set `NOTIFICATION_WORKER_SECRET` as a Supabase Edge Function secret. Use a newly generated random value and keep it outside Vercel and the repository. Set the same value in the Vault entry named `traces_notification_worker_secret` before running the scheduler SQL.
4. Configure mobile push-provider secrets in Supabase Edge Function secrets:
   - `FIREBASE_SERVICE_ACCOUNT_JSON`: Firebase service-account JSON with FCM send permission (Android).
   - `APNS_TEAM_ID`, `APNS_KEY_ID`, `APNS_PRIVATE_KEY`, and `APNS_BUNDLE_ID` (iOS). The default APNs host is production; set `APNS_HOST` to Apple's sandbox endpoint only for sandbox builds.
5. In `supabase/schedule-weather-alerts.sql`, replace the project URL and worker-secret placeholders, then run that script once in the SQL Editor. It schedules a cloud check every 30 minutes through Supabase Cron/`pg_net`; no local machine needs to stay running. The Open-Meteo forecast API does not require an API key.

The weather worker checks trips ending today or later and starting within 24 hours, uses the latest geotagged memory or geocodes the trip destination, caches hourly forecasts for 30 minutes, and alerts when measurable rain is likely within three hours. Users can turn weather alerts off in Profile. Push is sent only to opted-in users with an enabled device token. The inbox also records each weather alert.

## Native builds and release setup

```powershell
npx cap add android
npx cap add ios
npm run cap:sync
```

Android builds need Android Studio and the `google-services.json` file in `android/app/` for FCM. iOS builds need macOS/Xcode, an Apple Developer account, the Push Notifications capability, APNs credentials, and the app's bundle ID `com.traces.travel`. Add iOS location permission descriptions (`NSLocationWhenInUseUsageDescription` and `NSLocationAlwaysAndWhenInUseUsageDescription`) and the `location` background mode in `Info.plist`. Push capabilities and provisioning profiles also need to be enabled in Xcode. Follow the [Capacitor push setup guide](https://capacitorjs.com/docs/guides/push-notifications-firebase).

TRACES selects `@capacitor-community/background-geolocation`, which documents Android/iOS support and Capacitor 7 compatibility. Android's legacy bridge option and Capacitor's native HTTP fetch patch are enabled for background update delivery. The plugin requires a persistent Android notification, and operating systems can still throttle or stop background work. Location sharing must be validated on real Android and iOS devices before launch; the web build cannot provide reliable background tracking. See the [plugin's platform requirements](https://github.com/capacitor-community/background-geolocation) and [Capacitor's native HTTP configuration](https://capacitorjs.com/docs/v8/apis/http).

Weather schedules use Supabase's hosted [Cron and Edge Function integration](https://supabase.com/docs/guides/functions/schedule-functions). Push registration and delivery require the platform credentials above; they do not work in a browser-only Vercel deployment. Email invitations currently create an in-app pending invitation but do not send email.

Edit/delete trip flows, trip-message UI, and end-to-end testing on physical mobile devices remain outside this milestone.
