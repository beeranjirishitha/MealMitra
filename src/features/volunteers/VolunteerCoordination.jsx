
import { useCallback, useEffect, useState } from 'react'
import { Html5Qrcode } from 'html5-qrcode'
import { MapPin, RefreshCw, Truck } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import MealMitraMap from '../../components/MealMitraMap'

export default function VolunteerCoordination({ userId }) {
  const [volunteer, setVolunteer] = useState(null)
  const [assignments, setAssignments] = useState([])
  const [routes, setRoutes] = useState({})
  const [transport, setTransport] = useState('two_wheeler')
  const [available, setAvailable] = useState(true)
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [scannerOpen, setScannerOpen] = useState(false)
  const [manualToken, setManualToken] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [safetyValues, setSafetyValues] = useState({
    packaging: false,
    contained: false,
    temperature: false,
    hygiene: false,
    notes: '',
  })

  const load = useCallback(async () => {
    if (!userId) return

    setError('')

    try {
      const { data: profile, error: profileError } = await supabase
        .from('volunteers')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle()

      if (profileError) throw profileError

      if (!profile) {
        setVolunteer(null)
        setAssignments([])
        setRoutes({})
        throw new Error(
          'Your volunteer profile has not been provisioned. An administrator must approve your volunteer application first.'
        )
      }

      setVolunteer(profile)
      setTransport(profile.transport_mode || 'two_wheeler')
      setAvailable(profile.is_available ?? true)
      setLatitude(profile.latitude ?? '')
      setLongitude(profile.longitude ?? '')

      const result = await supabase
        .from('delivery_assignments')
        .select('id,status,pickup_at,delivered_at,claim_id,created_at')
        .eq('volunteer_id', profile.id)
        .order('created_at', { ascending: false })
        .limit(100)

      if (result.error) throw result.error

      const rows = result.data || []
      setAssignments(rows)

      const routeEntries = await Promise.all(
        rows.map(async (row) => {
          const routeResult = await supabase.rpc(
            'get_assignment_route_details',
            { p_assignment_id: row.id }
          )

          if (routeResult.error) {
            console.error(
              `Could not load route for assignment ${row.id}:`,
              routeResult.error.message
            )
            return [row.id, null]
          }

          return [row.id, routeResult.data]
        })
      )

      setRoutes(Object.fromEntries(routeEntries))
    } catch (err) {
      setError(err.message || 'Could not load volunteer information.')
    }
  }, [userId])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load()
    }, 0)

    return () => window.clearTimeout(timer)
  }, [load])

  async function saveProfile(event) {
    event.preventDefault()

    if (!volunteer) return

    setBusy('profile')
    setError('')
    setMessage('')

    try {
      const result = await supabase
        .from('volunteers')
        .update({
          transport_mode: transport,
          is_available: available,
          latitude: latitude === '' ? null : Number(latitude),
          longitude: longitude === '' ? null : Number(longitude),
        })
        .eq('id', volunteer.id)
        .eq('user_id', userId)

      if (result.error) throw result.error

      setMessage('Volunteer profile updated.')
      await load()
    } catch (err) {
      setError(err.message || 'Could not update volunteer profile.')
    } finally {
      setBusy('')
    }
  }

  async function accept(id) {
    setBusy(id)
    setError('')
    setMessage('')

    try {
      const result = await supabase.rpc(
        'volunteer_accept_assignment',
        { p_assignment_id: id }
      )

      if (result.error) throw result.error

      setMessage(
        'Assignment accepted. Pickup and delivery require QR verification.'
      )

      await load()
    } catch (err) {
      setError(err.message || 'Could not accept this assignment.')
    } finally {
      setBusy('')
    }
  }

  async function submitDeliverySafety(assignment, stage) {
    setBusy(`safety-${assignment.id}`)
    setError('')
    setMessage('')

    try {
      const result = await supabase.rpc(
        'record_delivery_safety_check',
        {
          p_assignment_id: assignment.id,
          // The database RPC accepts only 'pickup' or 'delivery'.
          p_stage: stage === 'collection' ? 'pickup' : 'delivery',
          p_packaging_intact: safetyValues.packaging,
          p_food_contained: safetyValues.contained,
          p_temperature_recorded: safetyValues.temperature,
          p_hygiene_confirmed: safetyValues.hygiene,
          p_notes: safetyValues.notes.trim() || null,
        }
      )

      if (result.error) throw result.error

      const passed =
        safetyValues.packaging &&
        safetyValues.contained &&
        safetyValues.temperature &&
        safetyValues.hygiene

      setMessage(
        passed
          ? `${stage === 'collection' ? 'Collection' : 'Handover'} safety checklist passed. You can now scan the corresponding QR code.`
          : 'Safety concern recorded. QR completion remains blocked until the issue is resolved and a passing checklist is recorded.'
      )

      setSafetyValues({
        packaging: false,
        contained: false,
        temperature: false,
        hygiene: false,
        notes: '',
      })

      await load()
    } catch (err) {
      setError(err.message || 'Could not record the safety check.')
    } finally {
      setBusy('')
    }
  }

  function estimateRoute(route) {
    if (
      route?.pickup_latitude == null ||
      route?.pickup_longitude == null ||
      route?.delivery_latitude == null ||
      route?.delivery_longitude == null
    ) {
      return null
    }

    const radians = (value) => (value * Math.PI) / 180

    const dLat = radians(
      route.delivery_latitude - route.pickup_latitude
    )
    const dLon = radians(
      route.delivery_longitude - route.pickup_longitude
    )

    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(radians(route.pickup_latitude)) *
        Math.cos(radians(route.delivery_latitude)) *
        Math.sin(dLon / 2) ** 2

    const km =
      6371 *
      2 *
      Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))

    const speed = {
      walking: 4,
      bicycle: 12,
      two_wheeler: 22,
      car: 25,
      van: 20,
    }[transport] || 18

    return {
      km,
      minutes: Math.max(1, Math.round((km / speed) * 60)),
    }
  }

  const verify = useCallback(async (token) => {
    if (!token?.trim()) return

    setBusy('scan')
    setError('')
    setMessage('')

    try {
      const result = await supabase.rpc(
        'verify_delivery_qr',
        { p_token: token.trim() }
      )

      if (result.error) throw result.error

      if (result.data?.success === false) {
        throw new Error(result.data.message || 'OTP verification failed.')
      }

      if (!result.data?.success || !result.data?.stage) {
        throw new Error('The OTP verification response was invalid.')
      }

      setMessage(
        result.data.stage === 'pickup'
          ? 'Pickup verified successfully.'
          : 'Delivery verified successfully.'
      )

      setManualToken('')
      await load()
    } catch (err) {
      setError(err.message || 'QR verification failed.')
    } finally {
      setBusy('')
    }
  }, [load])

  useEffect(() => {
    if (!scannerOpen) return undefined

    const scanner = new Html5Qrcode('mealmitra-qr-reader')
    let stopped = false

    scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: 240 },
      async (decoded) => {
        if (stopped) return

        stopped = true

        try {
          await scanner.stop()
        } catch {
          // Scanner may already have stopped.
        }

        setScannerOpen(false)
        await verify(decoded)
      },
      () => {}
    ).catch((err) => {
      if (!stopped) {
        setError(`Camera could not start: ${err.message}`)
        setScannerOpen(false)
      }
    })

    return () => {
      stopped = true
      scanner.stop().catch(() => {})
    }
  }, [scannerOpen, verify])

  const completedCount = assignments.filter(
    (item) => item.status === 'delivered'
  ).length

  const achievements = [1, 5, 10, 25].filter(
    (milestone) => completedCount >= milestone
  )

  return (
    <section className="mm-panel">
      <div className="mm-panel-heading">
        <div>
          <h2>Volunteer profile and deliveries</h2>
          <p>
            Manage availability, accept assignments and verify collection
            with secure QR codes.
          </p>
        </div>

        <button
          type="button"
          className="mm-icon-button"
          onClick={() => void load()}
          aria-label="Refresh"
          disabled={Boolean(busy)}
        >
          <RefreshCw size={16} />
        </button>
      </div>

      {error && <div className="mm-alert error">{error}</div>}
      {message && <div className="mm-alert success">{message}</div>}

      <form className="mm-form-grid" onSubmit={saveProfile}>
        <label className="mm-field">
          Transport mode
          <select
            value={transport}
            onChange={(event) => setTransport(event.target.value)}
          >
            <option value="walking">Walking</option>
            <option value="bicycle">Bicycle</option>
            <option value="two_wheeler">Two-wheeler</option>
            <option value="car">Car</option>
            <option value="van">Van</option>
            <option value="other">Other</option>
          </select>
        </label>

        <label className="mm-check">
          <input
            type="checkbox"
            checked={available}
            onChange={(event) => setAvailable(event.target.checked)}
          />
          Available for new assignments
        </label>

        <label className="mm-field">
          Latitude
          <input
            type="number"
            step="any"
            value={latitude}
            onChange={(event) => setLatitude(event.target.value)}
          />
        </label>

        <label className="mm-field">
          Longitude
          <input
            type="number"
            step="any"
            value={longitude}
            onChange={(event) => setLongitude(event.target.value)}
          />
        </label>

        <div>
          <button
            type="button"
            className="mm-secondary"
            onClick={() => {
              if (!navigator.geolocation) {
                setError(
                  'Location is not supported. Enter coordinates manually.'
                )
                return
              }

              navigator.geolocation.getCurrentPosition(
                (position) => {
                  setLatitude(String(position.coords.latitude))
                  setLongitude(String(position.coords.longitude))
                  setError('')
                },
                () => {
                  setError(
                    'Location permission was not granted. Enter coordinates manually.'
                  )
                },
                {
                  enableHighAccuracy: true,
                  timeout: 10000,
                }
              )
            }}
          >
            Use current location
          </button>
        </div>

        <div>
          <button
            className="mm-primary"
            type="submit"
            disabled={busy === 'profile' || !volunteer}
          >
            Save volunteer profile
          </button>
        </div>
      </form>

      <div className="mm-section-title">
        <div>
          <h3>Pickup and delivery OTP verification</h3>
          <p>
            Only the assigned, signed-in volunteer can complete a scan.
          </p>
        </div>
      </div>

      <div className="mm-form-grid">
        <label className="mm-field mm-span-2">
          Enter the 4-digit OTP manually
          <input
            value={manualToken}
            onChange={(event) =>
              setManualToken(event.target.value.replace(/\D/g, '').slice(0, 4))
            }
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
            placeholder="Enter 4-digit OTP"
            autoComplete="one-time-code"
          />
        </label>

        <div>
          <button
            className="mm-primary"
            type="button"
            disabled={!/^\d{4}$/.test(manualToken) || busy === 'scan'}
            onClick={() => void verify(manualToken)}
          >
            Verify OTP
          </button>
        </div>

        <div>
          <button
            className="mm-secondary"
            type="button"
            onClick={() => setScannerOpen((open) => !open)}
          >
            {scannerOpen ? 'Close camera' : 'Scan QR with camera'}
          </button>
        </div>
      </div>

      {scannerOpen && (
        <div
          id="mealmitra-qr-reader"
          style={{ maxWidth: 420, marginTop: 16 }}
        />
      )}

      <div className="mm-section-title">
        <div>
          <h3>Your assignments</h3>
          <p>
            Pickup address is shown only to an authorized assigned volunteer.
          </p>
        </div>
        <Truck size={20} />
      </div>

      {!assignments.length ? (
        <p className="mm-muted">No delivery assignments yet.</p>
      ) : (
        <div className="mm-compact-list">
          {assignments.map((item) => {
            const route = routes[item.id]

            const mapUrl = route?.pickup_address
              ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(route.pickup_address)}&destination=${encodeURIComponent(route.delivery_address || route.pickup_address)}`
              : null

            const estimate = estimateRoute(route)

            const points = [
              ...(route?.pickup_latitude != null &&
              route?.pickup_longitude != null
                ? [{
                    id: `${item.id}-pickup`,
                    latitude: route.pickup_latitude,
                    longitude: route.pickup_longitude,
                    label: 'Pickup',
                    detail: route.pickup_address,
                  }]
                : []),

              ...(route?.delivery_latitude != null &&
              route?.delivery_longitude != null
                ? [{
                    id: `${item.id}-delivery`,
                    latitude: route.delivery_latitude,
                    longitude: route.delivery_longitude,
                    label: route.ngo_name || 'Delivery',
                    detail: route.delivery_address,
                  }]
                : []),

              ...(route?.volunteer_latitude != null &&
              route?.volunteer_longitude != null
                ? [{
                    id: `${item.id}-volunteer`,
                    latitude: route.volunteer_latitude,
                    longitude: route.volunteer_longitude,
                    label: 'Volunteer location',
                  }]
                : []),
            ]

            return (
              <div key={item.id} className="mm-assignment-row">
                <span>
                  <strong>
                    {route?.donation_title || 'Food delivery'}
                  </strong>

                  <small>
                    {route?.pickup_address || 'Pickup address unavailable'}
                    {' · '}
                    {item.status}
                  </small>

                  {route?.delivery_address && (
                    <small>
                      Deliver to: {route.ngo_name || 'NGO'}
                      {' · '}
                      {route.delivery_address}
                    </small>
                  )}

                  {estimate && (
                    <small>
                      Approximate straight-line distance:{' '}
                      {estimate.km.toFixed(1)} km · indicative travel time:
                      {' '}about {estimate.minutes} min (not live traffic).
                    </small>
                  )}

                  {mapUrl && (
                    <a
                      href={mapUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <MapPin size={13} />
                      {' '}Open pickup-to-delivery route and traffic in Google Maps
                    </a>
                  )}

                  {points.length > 0 && (
                    <MealMitraMap points={points} height={220} />
                  )}
                </span>

                <span>
                  {item.status === 'assigned' && (
                    <button
                      className="mm-secondary"
                      type="button"
                      disabled={busy === item.id}
                      onClick={() => void accept(item.id)}
                    >
                      Accept assignment
                    </button>
                  )}

                  {['accepted', 'picked_up'].includes(item.status) && (
                    <div className="mm-safety-check">
                      <strong>
                        {item.status === 'accepted'
                          ? 'Collection safety check'
                          : 'Handover safety check'}
                      </strong>

                      <small>
                        Complete the checklist before scanning the{' '}
                        {item.status === 'accepted' ? 'pickup' : 'delivery'} QR.
                      </small>

                      <label className="mm-check">
                        <input
                          type="checkbox"
                          checked={safetyValues.packaging}
                          onChange={(event) =>
                            setSafetyValues((old) => ({
                              ...old,
                              packaging: event.target.checked,
                            }))
                          }
                        />
                        Packaging intact
                      </label>

                      <label className="mm-check">
                        <input
                          type="checkbox"
                          checked={safetyValues.contained}
                          onChange={(event) =>
                            setSafetyValues((old) => ({
                              ...old,
                              contained: event.target.checked,
                            }))
                          }
                        />
                        Food is securely contained
                      </label>

                      <label className="mm-check">
                        <input
                          type="checkbox"
                          checked={safetyValues.temperature}
                          onChange={(event) =>
                            setSafetyValues((old) => ({
                              ...old,
                              temperature: event.target.checked,
                            }))
                          }
                        />
                        Temperature checked / recorded where required
                      </label>

                      <label className="mm-check">
                        <input
                          type="checkbox"
                          checked={safetyValues.hygiene}
                          onChange={(event) =>
                            setSafetyValues((old) => ({
                              ...old,
                              hygiene: event.target.checked,
                            }))
                          }
                        />
                        Hygiene and handling requirements confirmed
                      </label>

                      <textarea
                        className="mm-field"
                        rows={2}
                        value={safetyValues.notes}
                        onChange={(event) =>
                          setSafetyValues((old) => ({
                            ...old,
                            notes: event.target.value,
                          }))
                        }
                        placeholder="Optional safety notes"
                      />

                      <button
                        className="mm-secondary"
                        type="button"
                        disabled={busy === `safety-${item.id}`}
                        onClick={() =>
                          void submitDeliverySafety(
                            item,
                            item.status === 'accepted'
                              ? 'collection'
                              : 'handover'
                          )
                        }
                      >
                        Record safety check
                      </button>
                    </div>
                  )}

                  {item.status === 'accepted' && (
                    <small>
                      After saving the collection check, scan the pickup QR.
                    </small>
                  )}

                  {item.status === 'picked_up' && (
                    <small>
                      After saving the handover check, scan the delivery QR.
                    </small>
                  )}

                  {item.status === 'delivered' && (
                    <span className="mm-status approved">
                      Delivered
                    </span>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      )}

      <div className="mm-section-title">
        <div>
          <h3>Volunteer history and achievements</h3>
          <p>
            Milestones are calculated from completed, recorded deliveries.
          </p>
        </div>
      </div>

      <div className="mm-metric-grid">
        <article className="mm-metric">
          <div>
            <span>Completed deliveries</span>
            <strong>{completedCount}</strong>
          </div>
        </article>

        <article className="mm-metric">
          <div>
            <span>Active assignments</span>
            <strong>
              {assignments.filter((item) =>
                ['accepted', 'picked_up'].includes(item.status)
              ).length}
            </strong>
          </div>
        </article>

        <article className="mm-metric">
          <div>
            <span>First milestone</span>
            <strong>
              {achievements.length
                ? `${achievements.length} milestones`
                : 'Not yet earned'}
            </strong>
          </div>
        </article>
      </div>

      {achievements.length > 0 && (
        <div className="mm-achievement-list">
          {achievements.map((milestone) => (
            <span className="mm-status approved" key={milestone}>
              {milestone} completed{' '}
              {milestone === 1 ? 'delivery' : 'deliveries'}
            </span>
          ))}
        </div>
      )}

      {completedCount > 0 && (
        <div className="mm-compact-list">
          {assignments
            .filter((item) => item.status === 'delivered')
            .map((item) => (
              <div key={`history-${item.id}`}>
                <span>
                  <strong>Completed delivery</strong>
                  <small>
                    {new Date(
                      item.delivered_at || item.created_at
                    ).toLocaleString()}
                    {' · '}
                    Assignment {item.id.slice(0, 8)}
                  </small>
                </span>

                <span className="mm-status approved">
                  Delivered
                </span>
              </div>
            ))}
        </div>
      )}
    </section>
  )
}
