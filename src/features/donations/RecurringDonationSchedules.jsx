
import { useCallback, useEffect, useState } from 'react'
import { CalendarClock, RefreshCw } from 'lucide-react'
import { supabase } from '../../lib/supabase'

function nextRun(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

export default function RecurringDonationSchedules({ userId }) {
  const [donations, setDonations] = useState([])
  const [schedules, setSchedules] = useState([])
  const [sourceId, setSourceId] = useState('')
  const [name, setName] = useState('')
  const [cadence, setCadence] = useState('weekly')
  const [startsAt, setStartsAt] = useState(() => {
    const date = new Date(Date.now() + 24 * 60 * 60 * 1000)
    return new Date(
      date.getTime() - date.getTimezoneOffset() * 60000
    ).toISOString().slice(0, 16)
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async (isActive = () => true) => {
    if (!userId) return

    const [donationResult, scheduleResult] = await Promise.all([
      supabase
        .from('food_donations')
        .select('id,title,created_at')
        .eq('donor_user_id', userId)
        .order('created_at', { ascending: false })
        .limit(100),

      supabase
        .from('recurring_donation_schedules')
        .select('id,schedule_name,cadence,next_run_at,is_active,last_run_at,source_donation_id')
        .eq('donor_user_id', userId)
        .order('created_at', { ascending: false }),
    ])

    if (donationResult.error) throw donationResult.error
    if (scheduleResult.error) throw scheduleResult.error

    if (!isActive()) return

    setDonations(donationResult.data || [])
    setSchedules(scheduleResult.data || [])
  }, [userId])

  useEffect(() => {
    let active = true

    async function initialize() {
      try {
        await load(() => active)
      } catch (err) {
        if (active) setError(err.message)
      }
    }

    void initialize()

    return () => {
      active = false
    }
  }, [load])

  async function createSchedule(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')

    try {
      const source = donations.find((item) => item.id === sourceId)

      if (!source) {
        throw new Error(
          'Choose one of your existing donations as the schedule template.'
        )
      }

      const scheduledDate = nextRun(startsAt)

      if (!scheduledDate || new Date(scheduledDate) <= new Date()) {
        throw new Error('Choose a valid future date and time.')
      }

      const { error: insertError } = await supabase
        .from('recurring_donation_schedules')
        .insert({
          donor_user_id: userId,
          source_donation_id: sourceId,
          schedule_name: name.trim() || `${source.title} recurring donation`,
          cadence,
          template: {
            source_donation_id: sourceId,
            confirmation_required: true,
          },
          next_run_at: scheduledDate,
          is_active: true,
        })

      if (insertError) throw insertError

      setName('')
      setMessage(
        'Recurring schedule saved. Each occurrence will be created as a draft for your review and confirmation before publication.'
      )

      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function toggleSchedule(schedule) {
    setBusy(schedule.id)
    setError('')
    setMessage('')

    try {
      const { error: updateError } = await supabase
        .from('recurring_donation_schedules')
        .update({
          is_active: !schedule.is_active,
          updated_at: new Date().toISOString(),
        })
        .eq('id', schedule.id)
        .eq('donor_user_id', userId)

      if (updateError) throw updateError

      setMessage(
        schedule.is_active ? 'Schedule paused.' : 'Schedule resumed.'
      )

      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mm-panel">
      <div className="mm-panel-heading">
        <div>
          <h2>Recurring donation schedules</h2>
          <p>
            Use an existing donation as a template. Each scheduled occurrence
            is created as a draft so you can verify availability, food
            condition and pickup details before publishing.
          </p>
        </div>
        <CalendarClock size={20} />
      </div>

      {error && <div className="mm-alert error">{error}</div>}
      {message && <div className="mm-alert success">{message}</div>}

      <form className="mm-form-grid" onSubmit={createSchedule}>
        <label className="mm-field mm-span-2">
          Donation template
          <select
            required
            value={sourceId}
            onChange={(event) => setSourceId(event.target.value)}
          >
            <option value="">Choose an existing donation</option>
            {donations.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>

        <label className="mm-field">
          Schedule name
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Weekly meal donation"
            maxLength={120}
          />
        </label>

        <label className="mm-field">
          Repeat
          <select
            value={cadence}
            onChange={(event) => setCadence(event.target.value)}
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="biweekly">Every two weeks</option>
            <option value="monthly">Monthly</option>
          </select>
        </label>

        <label className="mm-field">
          First occurrence
          <input
            type="datetime-local"
            required
            value={startsAt}
            onChange={(event) => setStartsAt(event.target.value)}
          />
        </label>

        <div className="mm-span-2">
          <button
            className="mm-primary"
            disabled={busy || !sourceId}
          >
            {busy ? 'Saving…' : 'Confirm recurring schedule'}
          </button>
        </div>
      </form>

      <div className="mm-section-title">
        <div>
          <h3>Your schedules</h3>
          <p>Pause or resume a schedule at any time.</p>
        </div>

        <button
          type="button"
          className="mm-icon-button"
          onClick={() => load().catch((err) => setError(err.message))}
          aria-label="Refresh schedules"
        >
          <RefreshCw size={16} />
        </button>
      </div>

      {!schedules.length ? (
        <p className="mm-muted">No recurring schedules configured.</p>
      ) : (
        <div className="mm-compact-list">
          {schedules.map((schedule) => (
            <div key={schedule.id}>
              <span>
                <strong>{schedule.schedule_name}</strong>
                <small>
                  {schedule.cadence} · Next run{' '}
                  {new Date(schedule.next_run_at).toLocaleString()} ·{' '}
                  {schedule.is_active ? 'Active' : 'Paused'}
                </small>
              </span>

              <button
                type="button"
                className="mm-secondary"
                disabled={busy === schedule.id || busy === true}
                onClick={() => toggleSchedule(schedule)}
              >
                {schedule.is_active ? 'Pause' : 'Resume'}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
