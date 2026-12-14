import { useEffect, useState } from 'react'
import { Clock3 } from 'lucide-react'
import { supabase } from '../../lib/supabase'

export default function DonationTimeline({ userId, role }) {
  const [events, setEvents] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      try {
        let donations = []
        if (role === 'donor') {
          const result = await supabase.from('food_donations').select('id,title').eq('donor_user_id',userId).limit(100)
          if (result.error) throw result.error
          donations = result.data || []
        } else if (role === 'ngo') {
          const result = await supabase.from('donation_claims').select('donation_id,food_donations!inner(id,title)').eq('ngo_user_id',userId).limit(100)
          if (result.error) throw result.error
          donations = (result.data || []).map((row) => row.food_donations).filter(Boolean)
        } else if (role === 'volunteer') {
          const volunteerResult = await supabase.from('volunteers').select('id').eq('user_id',userId).maybeSingle()
          if (volunteerResult.error) throw volunteerResult.error
          if (volunteerResult.data) {
            const result = await supabase.from('delivery_assignments')
              .select('donation_claims!inner(donation_id,food_donations!inner(id,title))')
              .eq('volunteer_id',volunteerResult.data.id)
            if (result.error) throw result.error
            donations = (result.data || []).map((row) => row.donation_claims?.food_donations).filter(Boolean)
          }
        }
        const titles = new Map(donations.map((row) => [row.id,row.title]))
        const ids = [...titles.keys()]
        if (!ids.length) { if (active) setEvents([]); return }
        const result = await supabase.from('donation_events')
          .select('id,donation_id,event_type,details,created_at')
          .in('donation_id',ids).order('created_at',{ascending:false}).limit(60)
        if (result.error) throw result.error
        if (active) setEvents((result.data || []).map((event) => ({ ...event, title: titles.get(event.donation_id) || 'Food donation' })))
      } catch (err) { if (active) setError(err.message) }
    }
    void load()
    return () => { active = false }
  }, [userId,role])

  return <section className="mm-panel">
    <div className="mm-panel-heading"><div><h2>Donation status timeline</h2><p>Recorded collection, pickup and delivery events.</p></div><Clock3 size={20}/></div>
    {error && <div className="mm-alert error">{error}</div>}
    {!events.length ? <p className="mm-muted">No donation events are available yet.</p> :
      <ol className="mm-timeline">{events.map((event) => <li key={event.id}>
        <span className="mm-timeline-dot"/>
        <div><strong>{event.title}</strong><span>{event.event_type.replaceAll('_',' ')}</span><small>{new Date(event.created_at).toLocaleString()}</small></div>
      </li>)}</ol>}
  </section>
}
