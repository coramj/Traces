import { createClient } from 'npm:@supabase/supabase-js@2'

const enc = new TextEncoder()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const validSecret = (value: string, expected: string) => { if (value.length !== expected.length) return false; let mismatch = 0; for (let i = 0; i < value.length; i++) mismatch |= value.charCodeAt(i) ^ expected.charCodeAt(i); return mismatch === 0 }
type Forecast = { hourly?: { time?: string[]; precipitation_probability?: number[]; precipitation?: number[]; weather_code?: number[] } }
const rainyCodes = new Set([61, 63, 65, 80, 81, 82, 95, 96, 99])

async function findLocation(client: ReturnType<typeof createClient>, trip: { id: string; destination: string }) {
  const { data: memory } = await client.from('memories').select('latitude, longitude').eq('trip_id', trip.id).not('latitude', 'is', null).not('longitude', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (typeof memory?.latitude === 'number' && typeof memory.longitude === 'number') return { latitude: memory.latitude, longitude: memory.longitude }
  const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search')
  geoUrl.searchParams.set('name', trip.destination); geoUrl.searchParams.set('count', '1'); geoUrl.searchParams.set('language', 'en'); geoUrl.searchParams.set('format', 'json')
  const response = await fetch(geoUrl, { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) return null
  const data = await response.json() as { results?: Array<{ latitude: number; longitude: number }> }
  const point = data.results?.[0]
  return point ? { latitude: point.latitude, longitude: point.longitude } : null
}

async function getForecast(client: ReturnType<typeof createClient>, point: { latitude: number; longitude: number }) {
  const locationKey = `${point.latitude.toFixed(2)},${point.longitude.toFixed(2)}`
  const { data: cached } = await client.from('weather_cache').select('forecast').eq('location_key', locationKey).gt('expires_at', new Date().toISOString()).maybeSingle()
  if (cached?.forecast) return cached.forecast as Forecast
  const api = new URL('https://api.open-meteo.com/v1/forecast')
  api.searchParams.set('latitude', String(point.latitude)); api.searchParams.set('longitude', String(point.longitude)); api.searchParams.set('hourly', 'precipitation_probability,precipitation,weather_code'); api.searchParams.set('forecast_days', '2'); api.searchParams.set('timezone', 'UTC')
  const response = await fetch(api, { signal: AbortSignal.timeout(12_000) })
  if (!response.ok) throw new Error(`Forecast provider returned ${response.status}.`)
  const forecast = await response.json() as Forecast
  await client.from('weather_cache').upsert({ location_key: locationKey, latitude: point.latitude, longitude: point.longitude, forecast, fetched_at: new Date().toISOString(), expires_at: new Date(Date.now() + 30 * 60_000).toISOString() }, { onConflict: 'location_key' })
  return forecast
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)
  const secret = Deno.env.get('NOTIFICATION_WORKER_SECRET')
  if (!secret || !validSecret(request.headers.get('x-notification-secret') ?? '', secret)) return json({ error: 'Unauthorized.' }, 401)
  const url = Deno.env.get('SUPABASE_URL'), serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) return json({ error: 'Weather alert service is not configured.' }, 503)
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })
  const today = new Date().toISOString().slice(0, 10)
  const soon = new Date(Date.now() + 24 * 60 * 60_000).toISOString().slice(0, 10)
  const { data: trips, error: tripError } = await admin.from('trips').select('id, name, destination, created_by, starts_on, ends_on').or(`starts_on.is.null,starts_on.lte.${soon}`).or(`ends_on.is.null,ends_on.gte.${today}`).limit(200)
  if (tripError) return json({ error: 'Could not load active trip locations.' }, 500)
  let alertsCreated = 0
  const issues: string[] = []
  for (const trip of trips ?? []) {
    try {
      const point = await findLocation(admin, trip)
      if (!point) continue
      const forecast = await getForecast(admin, point)
      const times = forecast.hourly?.time ?? []
      const probabilities = forecast.hourly?.precipitation_probability ?? []
      const amounts = forecast.hourly?.precipitation ?? []
      const codes = forecast.hourly?.weather_code ?? []
      const now = Date.now()
      const index = times.findIndex((stamp, i) => {
        const time = Date.parse(stamp.endsWith('Z') ? stamp : `${stamp}:00Z`)
        return time > now && time <= now + 3 * 60 * 60_000 && ((probabilities[i] ?? 0) >= 60 || rainyCodes.has(codes[i] ?? -1)) && (amounts[i] ?? 0) >= 0.1
      })
      if (index < 0) continue
      const forecastAt = Date.parse(times[index].endsWith('Z') ? times[index] : `${times[index]}:00Z`)
      const dedupeDay = new Date(forecastAt).toISOString().slice(0, 10)
      const title = 'Rain is forecast nearby'
      const body = `Rain may reach ${trip.destination} within a few hours. Consider finding shelter and check the latest forecast.`
      const { data: memberships } = await admin.from('trip_members').select('user_id').eq('trip_id', trip.id).eq('status', 'accepted')
      const ownerId = (trip as { created_by?: string }).created_by
      const recipients = [...new Set([...(memberships ?? []).map((member) => member.user_id).filter((id): id is string => Boolean(id)), ...(ownerId ? [ownerId] : [])])]
      if (!recipients.length) continue
      const { data: profiles } = await admin.from('profiles').select('id, notification_preferences').in('id', recipients)
      for (const profile of profiles ?? []) {
        const preferences = profile.notification_preferences && typeof profile.notification_preferences === 'object' && !Array.isArray(profile.notification_preferences) ? profile.notification_preferences as Record<string, unknown> : {}
        if (preferences.weather === false) continue
        const dedupeKey = `weather:${trip.id}:${dedupeDay}:${profile.id}`
        const { error: insertError } = await admin.from('notifications').insert({ user_id: profile.id, trip_id: trip.id, kind: 'weather', title, body, dedupe_key: dedupeKey })
        if (insertError?.code === '23505') continue
        if (insertError) { issues.push('Could not save an in-app weather notification.'); continue }
        alertsCreated++
        if (preferences.push === true) {
          const workerSecret = Deno.env.get('NOTIFICATION_WORKER_SECRET')!
          const pushResponse = await fetch(`${url}/functions/v1/send-push`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-notification-secret': workerSecret }, body: JSON.stringify({ userId: profile.id, title, body, data: { tripId: trip.id, kind: 'weather' } }), signal: AbortSignal.timeout(12_000) })
          if (!pushResponse.ok) issues.push('Push notification delivery failed for at least one recipient.')
        }
      }
    } catch (reason) { issues.push(reason instanceof Error ? reason.message : `Weather check failed for ${trip.name}.`) }
  }
  return json({ checked: trips?.length ?? 0, alertsCreated, issues: [...new Set(issues)] })
})
