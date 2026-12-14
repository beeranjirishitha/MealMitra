import { useCallback, useEffect, useState } from 'react'
import { MapPin, RefreshCw, Sparkles } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import MealMitraMap from '../../components/MealMitraMap'
import './phase5-6.css'

const fieldClass = 'mm-field'

function Alert({ error, message }) {
  return <>
    {error && <div className="mm-alert error">{error}</div>}
    {message && <div className="mm-alert success">{message}</div>}
  </>
}

function MapLink({ latitude, longitude, label }) {
  if (latitude == null || longitude == null) return <span className="mm-muted">Location not pinned</span>
  const url = `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=14/${latitude}/${longitude}`
  return <a href={url} target="_blank" rel="noreferrer"><MapPin size={13} /> {label || 'View map'}</a>
}

export default function MatchingWorkspace({ role, userId }) {
  const [donations, setDonations] = useState([])
  const [organizations, setOrganizations] = useState([])
  const [selectedOrg, setSelectedOrg] = useState({})
  const [quantities, setQuantities] = useState({})
  const [units, setUnits] = useState({})
  const [recommendations, setRecommendations] = useState({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const isDonor = role === 'donor'

  const load = useCallback(async () => {
    if (!userId) return
    try {
      if (isDonor) {
        const { data, error: donationError } = await supabase
          .from('food_donations')
          .select('id,title,category,dietary_type,available_from,available_until,pickup_latitude,pickup_longitude,workflow_status,status')
          .eq('donor_user_id', userId)
          .eq('workflow_status', 'available')
          .order('created_at', { ascending: false })
        if (donationError) throw donationError
        setDonations(data || [])
      } else {
        const orgResult = await supabase.from('organization_members')
          .select('organization_id,organizations!inner(id,name,type,verification_status,is_active,collection_capacity,capacity_unit,latitude,longitude)')
          .eq('user_id', userId)
          .eq('organizations.type', 'ngo')
          .eq('organizations.verification_status', 'approved')
          .eq('organizations.is_active', true)
        if (orgResult.error) throw orgResult.error
        const eligibleOrganizations = (orgResult.data || []).map((row) => row.organizations).filter(Boolean)
        setOrganizations(eligibleOrganizations)
        if (!eligibleOrganizations.length) {
          setDonations([])
        } else {
          const donationResult = await supabase.rpc('list_available_donations')
          if (donationResult.error) throw donationResult.error
          setDonations(donationResult.data || [])
        }
      }

      const nextRecommendations = {}
      if (isDonor) {
        const availableResult = await supabase.from('food_donations')
          .select('id').eq('donor_user_id', userId).eq('workflow_status', 'available')
        if (availableResult.error) throw availableResult.error
        for (const donation of availableResult.data || []) {
          const result = await supabase.rpc('recommend_eligible_ngos', { p_donation_id: donation.id })
          if (!result.error) nextRecommendations[donation.id] = result.data || []
        }
      }
      if (isDonor) setRecommendations(nextRecommendations)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }, [isDonor, userId])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  const title = isDonor ? 'Smart NGO recommendations' : 'Available food donations'
  const subtitle = isDonor
    ? 'Compare verified NGOs and make the final selection. No food is reserved until you confirm.'
    : 'Browse available donations and submit a quantity-checked collection request.'

  async function loadRecommendations(donationId) {
    setBusy(donationId)
    setError('')
    try {
      const { data, error: rpcError } = await supabase.rpc('recommend_eligible_ngos', { p_donation_id: donationId })
      if (rpcError) throw rpcError
      setRecommendations((old) => ({ ...old, [donationId]: data || [] }))
    } catch (err) { setError(err.message) }
    finally { setBusy('') }
  }

  async function selectNgo(donation) {
    const orgId = selectedOrg[donation.id]
    const qty = Number(quantities[donation.id])
    const unit = units[donation.id] || 'servings'
    if (!orgId || !(qty > 0)) {
      setError('Select an NGO and enter the quantity and unit before confirming.')
      return
    }
    setBusy(donation.id)
    setError('')
    setMessage('')
    try {
      const { error: selectError } = await supabase.rpc('donor_select_ngo', {
        p_donation_id: donation.id,
        p_ngo_organization_id: orgId,
        p_quantity_requested: qty,
        p_quantity_unit: unit,
      })
      if (selectError) throw selectError
      setMessage(`You selected the NGO for "${donation.title}". The donation is now in the accepted workflow.`)
      await load()
    } catch (err) { setError(err.message) }
    finally { setBusy('') }
  }

  async function claim(donation) {
    const orgId = selectedOrg[donation.id] || organizations[0]?.id
    const qty = Number(quantities[donation.id])
    const unit = units[donation.id] || 'servings'
    if (!orgId || !(qty > 0)) {
      setError('Choose your verified organization and enter the requested quantity.')
      return
    }
    setBusy(donation.id)
    setError('')
    setMessage('')
    try {
      const { error: rpcError } = await supabase.rpc('claim_food_donation', {
        p_donation_id: donation.id,
        p_ngo_organization_id: orgId,
        p_quantity_requested: qty,
        p_quantity_unit: unit,
      })
      if (rpcError) throw rpcError
      setMessage(`Collection request submitted for "${donation.title}". The donor must approve it.`)
      await load()
    } catch (err) { setError(err.message) }
    finally { setBusy('') }
  }

  return <section className="mm-panel">
    <div className="mm-panel-heading">
      <div><h2>{title}</h2><p>{subtitle}</p></div>
      <button type="button" className="mm-icon-button" onClick={load} aria-label="Refresh matching results"><RefreshCw size={16}/></button>
    </div>
    <Alert error={error} message={message}/>
    {!isDonor && organizations.length === 0 && (
      <div className="mm-alert error">No active, verified NGO membership was found. Ask an administrator to approve your NGO organization and ensure your account is a member.</div>
    )}
    {donations.length === 0 ? <p className="mm-muted">No eligible available donations found.</p> : (
      <div className="mm-compact-list">
        {donations.map((donation) => {
          const matches = recommendations[donation.id] || []
          const mapPoints = [
            ...(donation.pickup_latitude != null && donation.pickup_longitude != null ? [{ id: `donation-${donation.id}`, latitude: donation.pickup_latitude, longitude: donation.pickup_longitude, label: 'Food pickup', detail: donation.title }] : []),
            ...(isDonor ? matches : organizations).filter((match) => match.latitude != null && match.longitude != null).map((match) => ({ id: match.organization_id, latitude: match.latitude, longitude: match.longitude, label: match.organization_name || match.name, detail: match.distance_km == null ? 'Distance unavailable' : `${Number(match.distance_km).toFixed(1)} km from pickup` })),
          ]
          return <article key={donation.id} className="mm-match-card">
            <div className="mm-match-heading">
              <div><strong>{donation.title}</strong><small>{donation.category || 'Food'} · {donation.dietary_type || 'Dietary unspecified'}</small></div>
              <span className="mm-status available">Available</span>
            </div>
            <p className="mm-muted">Collection until {new Date(donation.available_until).toLocaleString()}</p>
            <p><MapLink latitude={donation.pickup_latitude} longitude={donation.pickup_longitude} label="View pickup location"/></p>
            <MealMitraMap points={mapPoints} height={260}/>
            {isDonor ? <>
              <button type="button" className="mm-secondary" onClick={() => loadRecommendations(donation.id)} disabled={busy === donation.id}>
                <Sparkles size={15}/> {busy === donation.id ? 'Finding NGOs…' : 'Find eligible NGOs'}
              </button>
              {matches.length > 0 ? <>
                <div className="mm-table-wrap"><table className="mm-table"><thead><tr><th>NGO</th><th>Score</th><th>Distance</th><th>Capacity</th><th>Pickup</th><th>Why recommended</th></tr></thead>
                  <tbody>{matches.map((match) => <tr key={match.organization_id}>
                    <td><strong>{match.organization_name}</strong><small>{match.location}</small></td>
                    <td>{match.matching_score}%</td>
                    <td>{match.distance_km == null ? 'Not available' : `${Number(match.distance_km).toFixed(1)} km`}</td>
                    <td>{match.collection_capacity} {match.capacity_unit}</td>
                    <td>{match.pickup_available ? 'Available' : 'Unavailable'}</td>
                    <td>{match.explanation}</td>
                  </tr>)}</tbody></table></div>
                <div className="mm-form-grid">
                  <label className={fieldClass}>Select NGO<select value={selectedOrg[donation.id] || ''} onChange={(e) => setSelectedOrg((old) => ({ ...old, [donation.id]: e.target.value }))}><option value="">Choose recommended NGO</option>{matches.map((m) => <option key={m.organization_id} value={m.organization_id}>{m.organization_name} · {m.matching_score}%</option>)}</select></label>
                  <label className={fieldClass}>Quantity<input type="number" min="0.01" step="0.01" value={quantities[donation.id] || ''} onChange={(e) => setQuantities((old) => ({ ...old, [donation.id]: e.target.value }))}/></label>
                  <label className={fieldClass}>Unit<input value={units[donation.id] || 'kg'} onChange={(e) => setUnits((old) => ({ ...old, [donation.id]: e.target.value }))}/></label>
                </div>
                <button className="mm-primary" type="button" disabled={busy === donation.id} onClick={() => selectNgo(donation)}>Confirm NGO selection</button>
              </> : <p className="mm-muted">No eligible verified NGO recommendations yet. Check NGO locations, capacity and pickup schedules.</p>}
            </> : <>
              <div className="mm-form-grid">
                <label className={fieldClass}>Organization<select value={selectedOrg[donation.id] || ''} onChange={(e) => setSelectedOrg((old) => ({ ...old, [donation.id]: e.target.value }))}><option value="">Select organization</option>{organizations.map((org) => <option key={org.id} value={org.id}>{org.name} · {org.collection_capacity} {org.capacity_unit}</option>)}</select></label>
                <label className={fieldClass}>Quantity<input type="number" min="0.01" step="0.01" value={quantities[donation.id] || ''} onChange={(e) => setQuantities((old) => ({ ...old, [donation.id]: e.target.value }))}/></label>
                <label className={fieldClass}>Unit<input value={units[donation.id] || 'kg'} onChange={(e) => setUnits((old) => ({ ...old, [donation.id]: e.target.value }))}/></label>
              </div>
              <button className="mm-primary" type="button" disabled={busy === donation.id} onClick={() => claim(donation)}>Request collection</button>
            </>}
          </article>
        })}
      </div>
    )}
  </section>
}
