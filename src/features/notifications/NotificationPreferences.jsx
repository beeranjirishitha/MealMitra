import { useCallback, useEffect, useState } from 'react'
import { BellRing, Mail, MessageCircle, RefreshCw, Save } from 'lucide-react'
import { supabase } from '../../lib/supabase'

const defaults = {
  notification_email: true,
  notification_push: true,
  notification_whatsapp: false,
  pickup_reminders: true,
  emergency_alerts: true,
  donation_updates: true,
  volunteer_updates: true,
}

export default function NotificationPreferences({ userId }) {
  const [values, setValues] = useState(defaults)
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const fetchPreferences = useCallback(async () => {
    if (!userId) return { values: defaults, phone: '' }
    const [prefs, profile] = await Promise.all([
      supabase.from('user_preferences').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('profiles').select('phone').eq('id', userId).maybeSingle(),
    ])
    if (prefs.error) throw prefs.error
    if (profile.error) throw profile.error
    return {
      values: { ...defaults, ...(prefs.data || {}) },
      phone: profile.data?.phone || '',
    }
  }, [userId])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await fetchPreferences()
      setValues(result.values)
      setPhone(result.phone)
    } catch (err) {
      setError(err.message || 'Could not load notification preferences.')
    } finally {
      setLoading(false)
    }
  }, [fetchPreferences])

  useEffect(() => {
    let active = true
    fetchPreferences()
      .then((result) => {
        if (!active) return
        setValues(result.values)
        setPhone(result.phone)
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load notification preferences.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [fetchPreferences])

  function toggle(key) {
    setValues((current) => ({ ...current, [key]: !current[key] }))
  }

  async function save(event) {
    event.preventDefault()
    setBusy(true); setError(''); setMessage('')
    try {
      const { error: profileError } = await supabase.from('profiles')
        .update({ phone: phone.trim() || null }).eq('id', userId)
      if (profileError) throw profileError
      const { error: prefsError } = await supabase.from('user_preferences').upsert({
        user_id: userId, ...values, notification_email: values.notification_email,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' })
      if (prefsError) throw prefsError
      setMessage('Your notification preferences have been saved.')
    } catch (err) {
      setError(err.message || 'Could not save preferences.')
    } finally { setBusy(false) }
  }

  const options = [
    ['notification_email', 'Email notifications', 'Receive account and workflow updates by email.', Mail],
    ['notification_push', 'In-app notifications', 'Show alerts in your MealMitra dashboard.', BellRing],
    ['notification_whatsapp', 'WhatsApp notifications', 'Opt in to WhatsApp where an approved provider is configured.', MessageCircle],
    ['pickup_reminders', 'Pickup and delivery reminders', 'Receive reminders before scheduled collection and delivery windows.'],
    ['emergency_alerts', 'Emergency alerts', 'Prioritize urgent food-safety and delivery incident alerts.'],
    ['donation_updates', 'Donation updates', 'Receive claim, approval and donation status changes.'],
    ['volunteer_updates', 'Volunteer updates', 'Receive assignment and route status changes.'],
  ]

  return <section className="mm-panel">
    <div className="mm-panel-heading">
      <div><h2>Notification preferences</h2><p>Choose which operational updates you want to receive. Email and WhatsApp delivery require server-side provider configuration.</p></div>
      <BellRing size={20}/>
    </div>
    {error && <div className="mm-alert error" role="alert">{error}</div>}
    {message && <div className="mm-alert success" role="status">{message}</div>}
    {loading ? <p className="mm-muted">Loading preferences…</p> : <form onSubmit={save}>
      <label className="mm-field">Mobile number for WhatsApp (include country code)
        <input type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+91…" />
      </label>
      <div className="mm-compact-list">
        {options.map(([key, title, description, Icon]) => <label key={key} className="mm-preference-row">
          <span>{Icon ? <Icon size={18}/> : <BellRing size={18}/>}<span><strong>{title}</strong><small>{description}</small></span></span>
          <input type="checkbox" checked={!!values[key]} onChange={() => toggle(key)} />
        </label>)}
      </div>
      <div className="mm-panel-actions">
        <button className="mm-primary" disabled={busy}><Save size={15}/>{busy ? 'Saving…' : 'Save preferences'}</button>
        <button className="mm-secondary" type="button" onClick={() => { void load() }} disabled={busy}><RefreshCw size={15}/> Reload</button>
      </div>
    </form>}
  </section>
}
