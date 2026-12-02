import { Capacitor } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { supabase } from './backend'

export async function registerCurrentDeviceForPush() {
  if (!Capacitor.isNativePlatform()) throw new Error('Push delivery is available in installed Android and iOS builds.')
  if (!supabase) throw new Error('Connect Supabase before enabling push notifications.')
  const { data: auth, error: authError } = await supabase.auth.getUser()
  if (authError || !auth.user) throw new Error('Sign in before enabling notifications.')
  let permission = await PushNotifications.checkPermissions()
  if (permission.receive === 'prompt' || permission.receive === 'prompt-with-rationale') permission = await PushNotifications.requestPermissions()
  if (permission.receive !== 'granted') throw new Error('Notification permission was not granted. You can enable it in device settings.')

  let resolveToken!: (token: string) => void
  let rejectToken!: (reason: Error) => void
  const tokenResult = new Promise<string>((resolve, reject) => { resolveToken = resolve; rejectToken = reject })
  const registrationHandle = await PushNotifications.addListener('registration', (token) => resolveToken(token.value))
  const failureHandle = await PushNotifications.addListener('registrationError', (reason) => rejectToken(new Error(reason.error || 'Device registration failed.')))
  const timeout = window.setTimeout(() => rejectToken(new Error('Device registration timed out. Check the native push configuration and try again.')), 20_000)
  let token: string
  try { await PushNotifications.register(); token = await tokenResult }
  finally { window.clearTimeout(timeout); await registrationHandle.remove(); await failureHandle.remove() }

  const platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android'
  const { error } = await supabase.from('device_tokens').upsert({ user_id: auth.user.id, platform, token, enabled: true, last_seen_at: new Date().toISOString() }, { onConflict: 'token' })
  if (error) throw error
  const { data: profile } = await supabase.from('profiles').select('notification_preferences').eq('id', auth.user.id).maybeSingle()
  const preferences = profile?.notification_preferences && typeof profile.notification_preferences === 'object' && !Array.isArray(profile.notification_preferences) ? profile.notification_preferences as Record<string, unknown> : {}
  const { error: preferenceError } = await supabase.from('profiles').update({ notification_preferences: { ...preferences, push: true } }).eq('id', auth.user.id)
  if (preferenceError) throw preferenceError
  return platform
}
