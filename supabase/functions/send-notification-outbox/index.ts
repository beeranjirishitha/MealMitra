import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  if (request.headers.get('Authorization') !== `Bearer ${serviceKey}`) return json({ error: 'Service role authorization required' }, 401)
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } })
  const { data: queue, error } = await supabase.from('notification_outbox')
    .select('id,user_id,notification_id,channel,attempts')
    .in('status', ['pending','failed']).lte('available_at', new Date().toISOString()).lt('attempts', 5).limit(100)
  if (error) return json({ error: error.message }, 500)
  const results = []

  for (const item of queue ?? []) {
    const { data: claimed, error: claimError } = await supabase.from('notification_outbox').update({ status: 'processing', attempts: item.attempts + 1 })
      .eq('id', item.id).in('status', ['pending','failed']).select('id').maybeSingle()
    if (claimError || !claimed) continue
    try {
      const [{ data: notification, error: notificationError }, { data: profile, error: profileError }, authResult] = await Promise.all([
        supabase.from('notifications').select('title,body,category').eq('id', item.notification_id).single(),
        supabase.from('profiles').select('phone').eq('id', item.user_id).single(),
        supabase.auth.admin.getUserById(item.user_id),
      ])
      if (notificationError) throw notificationError
      if (profileError) throw profileError
      if (authResult.error) throw authResult.error
      let providerId: string | null = null

      if (item.channel === 'email') {
        const apiKey = Deno.env.get('RESEND_API_KEY')
        const from = Deno.env.get('RESEND_FROM_EMAIL')
        const to = authResult.data.user.email
        if (!apiKey || !from || !to) throw new Error('Email provider is not configured (RESEND_API_KEY, RESEND_FROM_EMAIL).')
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to, subject: notification.title, text: notification.body }),
        })
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.message || 'Resend delivery failed')
        providerId = payload.id || null
      } else {
        const sid = Deno.env.get('TWILIO_ACCOUNT_SID')
        const token = Deno.env.get('TWILIO_AUTH_TOKEN')
        const from = Deno.env.get('TWILIO_WHATSAPP_FROM')
        const contentSid = Deno.env.get('TWILIO_WHATSAPP_CONTENT_SID')
        if (!sid || !token || !from || !contentSid || !profile.phone) throw new Error('WhatsApp provider, approved message template, or profile phone number is not configured.')
        const phone = profile.phone.replace(/^whatsapp:/, '')
        if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error('Profile phone number must be in E.164 format.')
        const to = `whatsapp:${phone}`
        const body = new URLSearchParams({ From: from, To: to, ContentSid: contentSid, ContentVariables: JSON.stringify({ '1': notification.title, '2': notification.body }) })
        const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
          method: 'POST', headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body,
        })
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.message || 'WhatsApp delivery failed')
        providerId = payload.sid || null
      }
      await supabase.from('notification_outbox').update({ status: 'sent', sent_at: new Date().toISOString(), provider_message_id: providerId, last_error: null }).eq('id', item.id)
      results.push({ id: item.id, status: 'sent' })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      await supabase.from('notification_outbox').update({ status: 'failed', last_error: message, available_at: new Date(Date.now() + Math.min(60, 2 ** (item.attempts + 1)) * 60_000).toISOString() }).eq('id', item.id)
      results.push({ id: item.id, status: 'failed', error: message })
    }
  }
  return json({ processed: results.length, results })
})
