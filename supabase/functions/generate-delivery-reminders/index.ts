import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const corsHeaders = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  if (request.headers.get('Authorization') !== `Bearer ${key}`) return json({ error: 'Service role authorization required' }, 401)
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, key, { auth: { persistSession: false } })
  const now = new Date()
  const horizon = new Date(now.getTime() + 30 * 60 * 1000)
  const { data: assignments, error } = await supabase.from('delivery_assignments')
    .select('id,volunteer_id,claim_id,donation_claims!inner(id,ngo_user_id,donation_id,food_donations!inner(id,title,donor_user_id,available_until))')
    .eq('status', 'accepted').limit(250)
  if (error) return json({ error: error.message }, 500)
  let created = 0
  for (const assignment of assignments ?? []) {
    const claim = Array.isArray(assignment.donation_claims) ? assignment.donation_claims[0] : assignment.donation_claims
    const donation = Array.isArray(claim?.food_donations) ? claim.food_donations[0] : claim?.food_donations
    if (!claim || !donation) continue
    const window = new Date(donation.available_until)
    if (Number.isNaN(window.getTime()) || window <= now || window > horizon) continue
    const { error: logError } = await supabase.from('notification_reminder_log').insert({ assignment_id: assignment.id, reminder_type: 'pickup_due', scheduled_window: window.toISOString() })
    if (logError) continue
    const { data: volunteer } = await supabase.from('volunteers').select('user_id').eq('id', assignment.volunteer_id).single()
    const recipientIds = [...new Set([volunteer?.user_id, claim.ngo_user_id, donation.donor_user_id].filter(Boolean))]
    if (!recipientIds.length) {
      await supabase.from('notification_reminder_log').delete().eq('assignment_id', assignment.id).eq('reminder_type', 'pickup_due').eq('scheduled_window', window.toISOString())
      continue
    }
    const rows = recipientIds.map((user_id) => ({
      user_id, title: 'Pickup window closing soon',
      body: `The pickup window for “${donation.title}” closes at ${window.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}. Please coordinate the collection.`,
      category: 'pickup_reminder', data: { assignment_id: assignment.id, donation_id: donation.id },
    }))
    const { error: insertError } = await supabase.from('notifications').insert(rows)
    if (!insertError) created += rows.length
    else await supabase.from('notification_reminder_log').delete().eq('assignment_id', assignment.id).eq('reminder_type', 'pickup_due').eq('scheduled_window', window.toISOString())
  }
  return json({ reminders_created: created })
})
