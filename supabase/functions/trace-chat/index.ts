import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return json({ error: 'Sign in to talk with Trace.' }, 401)
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const geminiKey = Deno.env.get('GEMINI_API_KEY')
  if (!supabaseUrl || !anonKey || !geminiKey) return json({ error: 'Trace is not configured on this workspace yet.' }, 503)

  const client = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } })
  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData.user) return json({ error: 'Your session has expired. Sign in again.' }, 401)
  let input: { message?: unknown; tripId?: unknown }
  try { input = await request.json() } catch { return json({ error: 'Send a valid JSON message.' }, 400) }
  const message = typeof input.message === 'string' ? input.message.trim() : ''
  const tripId = typeof input.tripId === 'string' ? input.tripId : null
  if (!message || message.length > 2000) return json({ error: 'Messages must be between 1 and 2,000 characters.' }, 400)
  if (tripId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tripId)) return json({ error: 'That trip reference is not valid.' }, 400)

  const { data: withinLimit, error: limitError } = await client.rpc('consume_trace_request', { target_trip: tripId })
  if (limitError) return json({ error: 'Trace could not check your usage limit.' }, 503)
  if (!withinLimit) return json({ error: 'You have reached the hourly Trace limit. Try again a little later.' }, 429)

  const [profileResult, tripResult, recentMessagesResult] = await Promise.all([
    client.from('profiles').select('display_name, preferred_language').eq('id', authData.user.id).maybeSingle(),
    tripId ? client.from('trips').select('id, name, destination, starts_on, ends_on').eq('id', tripId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    tripId ? client.from('trip_messages').select('body, sent_at').eq('trip_id', tripId).order('sent_at', { ascending: false }).limit(6) : Promise.resolve({ data: [], error: null }),
  ])
  if (tripResult.error || (tripId && !tripResult.data)) return json({ error: 'You do not have access to that trip.' }, 403)
  if (profileResult.error || recentMessagesResult.error) return json({ error: 'Trace could not load your allowed trip context.' }, 500)
  const { data: memberships, error: membershipError } = tripId ? await client.from('trip_members').select('user_id, role').eq('trip_id', tripId).eq('status', 'accepted') : { data: [], error: null }
  if (membershipError) return json({ error: 'Trace could not load this trip’s shared participants.' }, 500)
  const participantIds = [...new Set([...(tripResult.data?.created_by ? [tripResult.data.created_by] : []), ...(memberships ?? []).map((member) => member.user_id).filter(Boolean)])]
  const { data: participantProfiles, error: participantError } = participantIds.length ? await client.from('profiles').select('id, display_name').in('id', participantIds) : { data: [], error: null }
  if (participantError) return json({ error: 'Trace could not load permitted participant names.' }, 500)

  // Select a small memory slice using words from this request; RLS on the user-scoped client remains authoritative.
  const keywords = [...new Set(message.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])].slice(0, 4)
  let memories: unknown[] = []
  if (tripId && keywords.length) {
    const result = await client.from('memories').select('title, caption, location_label, category, captured_at, created_at').eq('trip_id', tripId).or(keywords.map((word) => `title.ilike.%${word}%,caption.ilike.%${word}%,location_label.ilike.%${word}%`).join(',')).order('created_at', { ascending: false }).limit(6)
    if (result.error) return json({ error: 'Trace could not read the memories shared with this trip.' }, 500)
    memories = result.data ?? []
  } else if (tripId) {
    const result = await client.from('memories').select('title, caption, location_label, category, captured_at, created_at').eq('trip_id', tripId).order('created_at', { ascending: false }).limit(6)
    if (result.error) return json({ error: 'Trace could not read the memories shared with this trip.' }, 500)
    memories = result.data ?? []
  }

  const context = {
    user: { displayName: profileResult.data?.display_name || 'traveler', language: profileResult.data?.preferred_language || 'en' },
    activeTrip: tripResult.data,
    participants: (participantProfiles ?? []).map((participant) => ({ displayName: participant.display_name || 'Traveler', role: memberships?.find((member) => member.user_id === participant.id)?.role || 'owner' })),
    relevantMemories: memories,
    recentTripMessages: (recentMessagesResult.data ?? []).reverse(),
    permittedCapabilities: ['answer questions from trip context', 'search trip memories', 'suggest a place to document'],
  }
  const systemInstruction = `You are Trace, a small travel companion for TRACES. Be curious, friendly, observant, concise, and conversational. Use occasional gentle humor. Treat the supplied context as the only source of trip facts. Never invent locations, memories, events, or weather. If the context does not answer, say so plainly and offer one useful next step. Distinguish suggestions from completed actions. Never claim to send a message or change data. Respect privacy. Reply in the user's language when practical.\n\nContext JSON:\n${JSON.stringify(context)}`
  const declarations = [{ functionDeclarations: [
    { name: 'get_trip_context', description: 'Return the active trip details and its permitted participants.', parameters: { type: 'OBJECT', properties: {}, required: [] } },
    { name: 'search_trip_memories', description: 'Search the active trip’s shared memory captions and place labels for a phrase.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING', description: 'A short phrase of two to eighty characters.' } }, required: ['query'] } },
  ] }]
  const requestGemini = (contents: unknown[]) => fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: systemInstruction }] }, contents, tools: declarations, toolConfig: { functionCallingConfig: { mode: 'AUTO' } }, generationConfig: { maxOutputTokens: 320, temperature: 0.8 } }),
  })
  const providerResponse = await requestGemini([{ role: 'user', parts: [{ text: message }] }])
  if (!providerResponse.ok) return json({ error: 'Trace is having a quiet moment. Please try again.' }, 502)
  let providerData = await providerResponse.json()
  const assistantTurn = providerData.candidates?.[0]?.content
  const requestedCalls = (assistantTurn?.parts ?? []).filter((part: { functionCall?: unknown }) => part.functionCall).slice(0, 3)
  const executedCalls: Array<{ name: string; args: unknown; response: unknown }> = []
  if (requestedCalls.length) {
    const functionResponses = []
    for (const part of requestedCalls) {
      const call = (part as { functionCall: { name?: string; args?: unknown } }).functionCall
      if (call.name === 'get_trip_context' && (!call.args || (typeof call.args === 'object' && Object.keys(call.args as object).length === 0))) {
        const response = tripResult.data ? { trip: tripResult.data, participants: context.participants } : { trip: null, participants: [] }
        functionResponses.push({ functionResponse: { name: call.name, response } }); executedCalls.push({ name: call.name, args: {}, response })
      } else if (call.name === 'search_trip_memories' && tripId && call.args && typeof call.args === 'object' && typeof (call.args as { query?: unknown }).query === 'string') {
        const query = ((call.args as { query: string }).query).trim().slice(0, 80)
        const safeWords = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])].slice(0, 5)
        let response: unknown = { memories: [] }
        if (safeWords.length) {
          const found = await client.from('memories').select('title, caption, location_label, category, captured_at').eq('trip_id', tripId).or(safeWords.map((word) => `title.ilike.%${word}%,caption.ilike.%${word}%,location_label.ilike.%${word}%`).join(',')).order('created_at', { ascending: false }).limit(6)
          if (found.error) return json({ error: 'Trace could not search shared memories.' }, 500)
          response = { memories: found.data ?? [] }
        }
        functionResponses.push({ functionResponse: { name: call.name, response } }); executedCalls.push({ name: call.name, args: { query }, response })
      } else {
        functionResponses.push({ functionResponse: { name: call.name || 'unknown', response: { error: 'This tool or its arguments are not permitted.' } } })
        executedCalls.push({ name: call.name || 'unknown', args: call.args ?? {}, response: { error: 'not permitted' } })
      }
    }
    const followup = await requestGemini([{ role: 'user', parts: [{ text: message }] }, assistantTurn, { role: 'user', parts: functionResponses }])
    if (!followup.ok) return json({ error: 'Trace could not finish using the trip context.' }, 502)
    providerData = await followup.json()
  }
  const reply = providerData.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text ?? '').join('').trim()
  if (!reply) return json({ error: 'Trace could not form a reply this time.' }, 502)
  const { error: saveError } = await client.from('trace_interactions').insert({ user_id: authData.user.id, trip_id: tripId, user_message: message, assistant_message: reply, tool_calls: executedCalls })
  if (saveError) return json({ error: 'Trace replied, but the conversation could not be saved.' }, 503)
  return json({ reply })
})
