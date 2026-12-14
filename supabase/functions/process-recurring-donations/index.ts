import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
const corsHeaders = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  if (request.headers.get('Authorization') !== `Bearer ${key}`) return json({ error: 'Service role authorization required' }, 401)
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, key, { auth: { persistSession: false } })
  const { data: due, error } = await supabase.from('recurring_donation_schedules')
    .select('id,next_run_at').eq('is_active', true).lte('next_run_at', new Date().toISOString()).limit(50)
  if (error) return json({ error: error.message }, 500)
  const results = []
  for (const schedule of due ?? []) {
    const { data, error: processError } = await supabase.rpc('process_recurring_donation_schedule', {
      p_schedule_id: schedule.id,
      p_scheduled_for: schedule.next_run_at,
    })
    results.push(processError
      ? { schedule_id: schedule.id, status: 'failed', error: processError.message }
      : { schedule_id: schedule.id, status: data ? 'draft_created' : 'skipped', donation_id: data || null })
  }
  return json({ processed: results.length, results })
})
