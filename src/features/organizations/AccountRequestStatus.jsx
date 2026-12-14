import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Building2, Clock3, Truck } from 'lucide-react'
import { supabase } from '../../lib/supabase'

export default function AccountRequestStatus({ userId }) {
  const [requests, setRequests] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      const { data, error: fetchError } = await supabase.from('account_role_requests')
        .select('id,requested_role,status,reviewer_notes,requested_at,reviewed_at')
        .eq('user_id', userId).order('requested_at', { ascending: false })
      if (!active) return
      if (fetchError) setError(fetchError.message)
      else setRequests(data || [])
    }
    if (userId) void load()
    return () => { active = false }
  }, [userId])

  if (error || !requests.length) return null
  return <section className="mm-panel">
    <div className="mm-panel-heading"><div><h2>Account application status</h2><p>Requested account access and administrator decisions.</p></div><Clock3 size={20}/></div>
    <div className="mm-compact-list">{requests.map((request) => <div key={request.id}>
      <span className="mm-list-icon">{request.requested_role === 'ngo' ? <Building2 size={17}/> : <Truck size={17}/>}</span>
      <span><strong>{request.requested_role === 'ngo' ? 'NGO access' : 'Volunteer access'}</strong><small>{request.status === 'pending' && request.requested_role === 'ngo' ? 'Complete NGO registration and submit verification documents.' : request.status === 'pending' ? 'Waiting for administrator approval. Volunteer tools remain locked.' : request.reviewer_notes || `Reviewed ${request.reviewed_at ? new Date(request.reviewed_at).toLocaleDateString() : ''}`}</small></span>
      <em className={`mm-status ${request.status}`}>{request.status}</em>
      {request.requested_role === 'ngo' && request.status === 'pending' && <Link to="/ngo-registration">Continue registration</Link>}
    </div>)}</div>
  </section>
}
