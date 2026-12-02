# Deploy TRACES on Vercel

## Vercel build settings

Import this repository as a Vite project. Use these settings (Vercel usually detects them automatically):

- Framework preset: **Vite**
- Root directory: `.`
- Build command: `npm run build`
- Output directory: `dist`
- Install command: `npm install`

`vercel.json` contains the SPA rewrite so direct navigation and refreshes on client routes resolve to the React app.

## Environment variables for Vercel

Open **Project → Settings → Environment Variables**. Add the three names from [`.env.vercel.example`](.env.vercel.example), and paste each value into the matching Vercel Value field. Enable **Production** and **Preview** for the environments where you want the connected services available. Set variables before deploying, or redeploy after changing them.

| Name | Value to copy from | Notes |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Supabase project **API URL** | Looks like `https://<project-ref>.supabase.co`. |
| `VITE_SUPABASE_ANON_KEY` | Supabase project **API keys**, publishable/anon key | This is client-visible by design. Database and Storage access must remain protected by the included RLS policies and private bucket. Never use the `service_role` key here. |
| `VITE_MAPBOX_ACCESS_TOKEN` | Mapbox **public** access token | Restrict it to your Vercel production domain and any preview domains you use. This token is client-visible. |

Do not paste placeholder text as a value. The app can deploy without these values in local-only mode, but cloud sign-in/data require the Supabase values and the interactive map requires the Mapbox token.

## Keep backend secrets in Supabase

`GEMINI_API_KEY` is a server-side Supabase Edge Function secret. Do **not** add it to Vercel, a `VITE_` variable, or any frontend build file. Set it in the Supabase project used by this deployment:

```sh
supabase secrets set GEMINI_API_KEY=your-real-key
supabase functions deploy trace-chat
```

Google OAuth client ID and client secret belong in **Supabase → Authentication → Providers → Google** and Google Cloud's OAuth settings, not Vercel. Add the deployed Vercel URL to Supabase Auth's allowed redirect URLs. Keep the Supabase OAuth callback URL in the Google OAuth client's authorized redirect URIs.

Apply the SQL migration to the same Supabase project before using cloud features. Vercel hosts the frontend; Supabase hosts the database, private photo storage, Realtime, authentication, and Trace Edge Function.

Official Vercel references: [Vite deployments](https://vercel.com/docs/frameworks/frontend/vite), [project environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables).
