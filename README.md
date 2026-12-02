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

## What works in this first version

- Responsive app shell and client-side routes for trips, trip map, memory gallery, photo capture, profile, and Trace.
- Search and category filters, clustered Mapbox markers when configured, selected-memory previews, trip creation, and pending Supabase email invitations in cloud mode.
- Native camera capture and one-time location permission through Capacitor plugins; browser photo selection and one-time geolocation remain available on the web.
- Local photo-first saving to IndexedDB, local/cloud status labels, immediate upload retry with backoff, and retry when connectivity returns. Upload object paths and memory IDs are stable for duplicate-safe retries.
- Google OAuth, profile editing, private trip data access, signed URLs for private photos, trip/member/memory Realtime refresh, and Trace's authenticated Edge Function when Supabase is configured.
- An installable PWA shell with a manifest and local assets.

## Native builds and location-sharing limits

```powershell
npx cap add android
npx cap add ios
npm run cap:sync
```

Android can be built on a configured Android workstation. iOS requires macOS and Xcode. The Capacitor camera/geolocation plugins need native permission strings and real-device validation before release.

The selected background plugin is `@capacitor-community/background-geolocation` 1.2.x. Its upstream documents Capacitor 7 support, Android foreground notification requirements, iOS `Always` permission and the `location` background mode. This is a dependency and integration target; TRACES does not start a live-sharing session in this first version. The location schema and privacy policies are present, while the consent/session UI and native upload loop still need implementation and device testing. Background GPS is intentionally not claimed as working.

Plugin references checked on 2026-12-02:

- [Community plugin README](https://github.com/capacitor-community/background-geolocation): iOS/Android only; Capacitor 7 maps to plugin v1; current changelog includes 1.2.27; Android requires a persistent notification and `android.useLegacyBridge`; its README warns that Android throttles WebView HTTP requests after five minutes in the background.
- [Capacitor Geolocation docs](https://capacitorjs.com/docs/apis/geolocation): the standard geolocation plugin does not itself provide reliable continuous background tracking.
- [Cap-go plugin comparison](https://github.com/Cap-go/capacitor-background-geolocation): a possible future alternative for higher-accuracy tracking; its documentation marks Capacitor 7 support as on-demand maintenance while the current major is actively maintained.

Weather retrieval, scheduled weather alerts, push delivery, native background location session controls, edit/delete trip flows, trip-message UI, and end-to-end mobile testing are not wired up yet. They are not represented as working features in the app.
