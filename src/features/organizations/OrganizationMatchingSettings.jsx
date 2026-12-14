import { useEffect, useState } from 'react'
import { MapPin, Save } from 'lucide-react'
import { supabase } from '../../lib/supabase'

const categories = [
  ['prepared_meals','Prepared meals'],['bakery','Bakery'],['fruits_vegetables','Fruits & vegetables'],
  ['dairy','Dairy'],['packaged','Packaged food'],['other','Other'],
]
const diets = [['vegetarian','Vegetarian'],['non_vegetarian','Non-vegetarian'],['vegan','Vegan'],['unspecified','Unspecified']]

export default function OrganizationMatchingSettings({ userId }) {
  const [orgs, setOrgs] = useState([])
  const [orgId, setOrgId] = useState('')
  const [values, setValues] = useState({
    collection_capacity: '0', capacity_unit: 'servings', latitude: '', longitude: '',
    accepted_categories: [], dietary_preferences: [], always: true,
    days: [1,2,3,4,5,6,7], start: '08:00', end: '20:00', timezone: 'Asia/Kolkata',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      const { data, error: fetchError } = await supabase.from('organization_members')
        .select('organization_id,organizations!inner(id,name,type,verification_status,is_active,collection_capacity,capacity_unit,latitude,longitude,accepted_categories,dietary_preferences,pickup_availability)')
        .eq('user_id', userId).eq('organizations.type','ngo')
      if (!active) return
      if (fetchError) { setError(fetchError.message); return }
      const rows = (data || []).map((row) => row.organizations).filter(Boolean)
      setOrgs(rows)
      if (rows.length) {
        setOrgId(rows[0].id)
        setOrgValues(rows[0])
      }
    }
    void load()
    return () => { active = false }
  }, [userId])

  function setOrgValues(org) {
    const schedule = org.pickup_availability || { always: true }
    setValues({
      collection_capacity: String(org.collection_capacity ?? 0),
      capacity_unit: org.capacity_unit || 'servings',
      latitude: org.latitude ?? '', longitude: org.longitude ?? '',
      accepted_categories: org.accepted_categories || [],
      dietary_preferences: org.dietary_preferences || [],
      always: schedule.always !== false,
      days: schedule.days || [1,2,3,4,5,6,7],
      start: schedule.start || '08:00', end: schedule.end || '20:00',
      timezone: schedule.timezone || 'Asia/Kolkata',
    })
  }

  function change(name, value) { setValues((old) => ({ ...old, [name]: value })) }
  function toggleArray(name, value) {
    setValues((old) => ({ ...old, [name]: old[name].includes(value) ? old[name].filter((item) => item !== value) : [...old[name], value] }))
  }

  async function save(event) {
    event.preventDefault()
    if (!orgId) return
    const lat = values.latitude === '' ? null : Number(values.latitude)
    const lon = values.longitude === '' ? null : Number(values.longitude)
    if ((lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) ||
        (lon !== null && (!Number.isFinite(lon) || lon < -180 || lon > 180)) ||
        ((lat === null) !== (lon === null))) {
      setError('Enter both valid coordinates or leave both blank.')
      return
    }
    if (!(Number(values.collection_capacity) > 0)) {
      setError('Enter a collection capacity greater than zero.')
      return
    }
    setBusy(true); setError(''); setMessage('')
    try {
      const pickup = values.always
        ? { always: true }
        : { always: false, days: values.days, start: values.start, end: values.end, timezone: values.timezone }
      const { error: updateError } = await supabase.from('organizations').update({
        collection_capacity: Number(values.collection_capacity),
        capacity_unit: values.capacity_unit.trim(),
        latitude: lat, longitude: lon,
        accepted_categories: values.accepted_categories,
        dietary_preferences: values.dietary_preferences,
        pickup_availability: pickup,
      }).eq('id', orgId)
      if (updateError) throw updateError
      setMessage('NGO matching profile saved.')
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  const selected = orgs.find((org) => org.id === orgId)
  return <section className="mm-panel">
    <div className="mm-panel-heading"><div><h2>NGO collection profile</h2><p>Set your collection capacity, accepted food and pickup schedule so donors can match accurately.</p></div><MapPin size={20}/></div>
    {error && <div className="mm-alert error">{error}</div>}
    {message && <div className="mm-alert success">{message}</div>}
    {!orgs.length ? <p className="mm-muted">No NGO organization is linked to this account. Create an NGO organization and complete administrator verification first.</p> : <form className="mm-form-grid" onSubmit={save}>
      <label className="mm-field mm-span-2">Organization
        <select value={orgId} onChange={(e) => { setOrgId(e.target.value); const next = orgs.find((org) => org.id === e.target.value); if (next) setOrgValues(next) }}>
          {orgs.map((org) => <option key={org.id} value={org.id}>{org.name} · {org.verification_status}</option>)}
        </select>
      </label>
      <label className="mm-field">Collection capacity<input type="number" min="0.01" step="0.01" value={values.collection_capacity} onChange={(e) => change('collection_capacity', e.target.value)}/></label>
      <label className="mm-field">Capacity unit<input value={values.capacity_unit} onChange={(e) => change('capacity_unit', e.target.value)}/></label>
      <div className="mm-span-2">
        <button type="button" className="mm-secondary" onClick={() => {
          if (!navigator.geolocation) { setError('Location is not supported. Enter coordinates manually.'); return }
          navigator.geolocation.getCurrentPosition((position) => {
            change('latitude', String(position.coords.latitude)); change('longitude', String(position.coords.longitude)); setError('')
          }, () => setError('Location permission was not granted. Enter coordinates manually.'), { enableHighAccuracy: true, timeout: 10000 })
        }}>Use current organization location</button>
      </div>
      <label className="mm-field">Latitude<input type="number" step="any" value={values.latitude} onChange={(e) => change('latitude', e.target.value)}/></label>
      <label className="mm-field">Longitude<input type="number" step="any" value={values.longitude} onChange={(e) => change('longitude', e.target.value)}/></label>
      <fieldset className="mm-span-2"><legend>Accepted food categories</legend>
        {categories.map(([value,label]) => <label className="mm-check" key={value}><input type="checkbox" checked={values.accepted_categories.includes(value)} onChange={() => toggleArray('accepted_categories',value)}/>{label}</label>)}
      </fieldset>
      <fieldset className="mm-span-2"><legend>Dietary preferences</legend>
        {diets.map(([value,label]) => <label className="mm-check" key={value}><input type="checkbox" checked={values.dietary_preferences.includes(value)} onChange={() => toggleArray('dietary_preferences',value)}/>{label}</label>)}
      </fieldset>
      <label className="mm-check mm-span-2"><input type="checkbox" checked={values.always} onChange={(e) => change('always',e.target.checked)}/> Available for pickup at any time during the donation window</label>
      {!values.always && <>
        <label className="mm-field">Pickup starts<input type="time" value={values.start} onChange={(e) => change('start',e.target.value)}/></label>
        <label className="mm-field">Pickup ends<input type="time" value={values.end} onChange={(e) => change('end',e.target.value)}/></label>
        <label className="mm-field mm-span-2">Timezone<input value={values.timezone} onChange={(e) => change('timezone',e.target.value)}/></label>
        <div className="mm-span-2">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((day,i) => <label className="mm-check" key={day}><input type="checkbox" checked={values.days.includes(i+1)} onChange={() => toggleArray('days',i+1)}/>{day}</label>)}</div>
      </>}
      <div className="mm-span-2"><button type="submit" className="mm-primary" disabled={busy}><Save size={16}/> Save collection profile</button></div>
    </form>}
    {selected?.verification_status !== 'approved' && selected && <p className="mm-muted">Your organization must be approved by an administrator before it can appear in recommendations.</p>}
  </section>
}
