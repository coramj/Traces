import { createClient } from 'npm:@supabase/supabase-js@2'

const enc = new TextEncoder()
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const json64 = (value: unknown) => b64url(enc.encode(JSON.stringify(value)))
function pemBytes(value: string) { return Uint8Array.from(atob(value.replace(/-----[^-]+-----/g, '').replaceAll(/\s/g, '')), (char) => char.charCodeAt(0)) }
function equalSecret(left: string, right: string) { if (left.length !== right.length) return false; let result = 0; for (let i = 0; i < left.length; i++) result |= left.charCodeAt(i) ^ right.charCodeAt(i); return result === 0 }
function response(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }) }

let firebaseToken: { value: string; expiresAt: number } | null = null
async function getFirebaseAccessToken(account: { client_email: string; private_key: string }) {
  if (firebaseToken && firebaseToken.expiresAt > Date.now() + 60_000) return firebaseToken.value
  const now = Math.floor(Date.now() / 1000)
  const header = json64({ alg: 'RS256', typ: 'JWT' })
  const claims = json64({ iss: account.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })
  const unsigned = `${header}.${claims}`
  const key = await crypto.subtle.importKey('pkcs8', pemBytes(account.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned)))
  const assertion = `${unsigned}.${b64url(signature)}`
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) })
  const tokenBody = await tokenResponse.json() as { access_token?: string; expires_in?: number; error_description?: string }
  if (!tokenResponse.ok || !tokenBody.access_token) throw new Error(tokenBody.error_description || 'Firebase push authorization failed.')
  firebaseToken = { value: tokenBody.access_token, expiresAt: Date.now() + (tokenBody.expires_in ?? 3600) * 1000 }
  return firebaseToken.value
}

let apnsToken: { value: string; expiresAt: number } | null = null
async function getApnsBearer(teamId: string, keyId: string, privateKey: string) {
  if (apnsToken && apnsToken.expiresAt > Date.now() + 60_000) return apnsToken.value
  const unsigned = `${json64({ alg: 'ES256', kid: keyId })}.${json64({ iss: teamId, iat: Math.floor(Date.now() / 1000) })}`
  const key = await crypto.subtle.importKey('pkcs8', pemBytes(privateKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned)))
  apnsToken = { value: `${unsigned}.${b64url(signature)}`, expiresAt: Date.now() + 50 * 60_000 }
  return apnsToken.value
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405)
  const secret = Deno.env.get('NOTIFICATION_WORKER_SECRET')
  if (!secret || !equalSecret(request.headers.get('x-notification-secret') ?? '', secret)) return response({ error: 'Unauthorized.' }, 401)
  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) return response({ error: 'Notification storage is not configured.' }, 503)
  let payload: { userId?: unknown; title?: unknown; body?: unknown; data?: unknown }
  try { payload = await request.json() } catch { return response({ error: 'Send a valid JSON notification.' }, 400) }
  if (typeof payload.userId !== 'string' || !/^[0-9a-f-]{36}$/i.test(payload.userId) || typeof payload.title !== 'string' || payload.title.length < 1 || payload.title.length > 120 || typeof payload.body !== 'string' || payload.body.length > 400) return response({ error: 'Notification fields are invalid.' }, 400)
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } })
  const { data: devices, error } = await admin.from('device_tokens').select('id, token, platform').eq('user_id', payload.userId).eq('enabled', true)
  if (error) return response({ error: 'Could not load notification devices.' }, 500)
  let delivered = 0
  const issues: string[] = []
  const data = payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data) ? Object.fromEntries(Object.entries(payload.data).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[0] !== 'aps').slice(0, 10)) : {}
  for (const device of devices ?? []) {
    try {
      let sent: Response
      if (device.platform === 'android') {
        const accountText = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON')
        if (!accountText) { issues.push('FCM is not configured.'); continue }
        const account = JSON.parse(accountText) as { project_id: string; client_email: string; private_key: string }
        const bearer = await getFirebaseAccessToken(account)
        sent = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`, { method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' }, body: JSON.stringify({ message: { token: device.token, notification: { title: payload.title, body: payload.body }, data, android: { priority: 'HIGH' } } }) })
      } else if (device.platform === 'ios') {
        const teamId = Deno.env.get('APNS_TEAM_ID'), keyId = Deno.env.get('APNS_KEY_ID'), privateKey = Deno.env.get('APNS_PRIVATE_KEY'), bundleId = Deno.env.get('APNS_BUNDLE_ID')
        if (!teamId || !keyId || !privateKey || !bundleId) { issues.push('APNs is not configured.'); continue }
        const bearer = await getApnsBearer(teamId, keyId, privateKey)
        const host = Deno.env.get('APNS_HOST') || 'https://api.push.apple.com'
        sent = await fetch(`${host}/3/device/${encodeURIComponent(device.token)}`, { method: 'POST', headers: { authorization: `bearer ${bearer}`, 'apns-topic': bundleId, 'apns-push-type': 'alert', 'apns-priority': '10', 'content-type': 'application/json' }, body: JSON.stringify({ aps: { alert: { title: payload.title, body: payload.body }, sound: 'default' }, ...data }) })
      } else { continue }
      if (sent.ok) delivered++
      else {
        const reason = sent.status === 410 ? 'Unregistered device.' : `Push provider returned ${sent.status}.`
        if (sent.status === 410 || sent.status === 404) await admin.from('device_tokens').update({ enabled: false }).eq('id', device.id)
        issues.push(reason)
      }
    } catch (reason) { issues.push(reason instanceof Error ? reason.message : 'A push could not be sent.') }
  }
  return response({ delivered, issues: [...new Set(issues)] })
})
