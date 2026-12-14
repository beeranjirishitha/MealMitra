
import { useCallback, useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { RefreshCw } from 'lucide-react'
import { supabase } from '../../lib/supabase'

/*
 * Avoid nested !inner embeds here.
 * Assignments are retrieved through separately scoped queries
 * to avoid hiding valid records when related rows are not visible
 * through RLS.
 */
export default function DeliveryQrIssuer({ role, userId }) {
  const [rows, setRows] = useState([])
  const [tokens, setTokens] = useState({})
  const [busy, setBusy] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async (isActive = () => true) => {
    if (!userId || !['donor', 'ngo'].includes(role)) return

    try {
      let claims = []

      if (role === 'donor') {
        const donationsResult = await supabase
          .from('food_donations')
          .select('id,title,donor_user_id')
          .eq('donor_user_id', userId)

        if (donationsResult.error) throw donationsResult.error

        const donationIds = (donationsResult.data || []).map(
          (item) => item.id
        )

        if (!donationIds.length) {
          if (isActive()) setRows([])
          return
        }

        const claimsResult = await supabase
          .from('donation_claims')
          .select('id,donation_id,ngo_user_id,status')
          .in('donation_id', donationIds)
          .in('status', ['approved', 'fulfilled'])

        if (claimsResult.error) throw claimsResult.error

        const titleByDonation = Object.fromEntries(
          (donationsResult.data || []).map((item) => [
            item.id,
            item.title,
          ])
        )

        claims = (claimsResult.data || []).map((claim) => ({
          ...claim,
          donation_title:
            titleByDonation[claim.donation_id] || 'Food collection',
        }))
      } else {
        const membershipsResult = await supabase
          .from('organization_members')
          .select('organization_id')
          .eq('user_id', userId)

        if (membershipsResult.error) {
          throw membershipsResult.error
        }

        const organizationIds = (
          membershipsResult.data || []
        ).map((item) => item.organization_id)

        const claimQueries = [
          supabase
            .from('donation_claims')
            .select(
              'id,donation_id,ngo_user_id,ngo_organization_id,status'
            )
            .eq('ngo_user_id', userId)
            .in('status', ['approved', 'fulfilled']),
        ]

        if (organizationIds.length) {
          claimQueries.push(
            supabase
              .from('donation_claims')
              .select(
                'id,donation_id,ngo_user_id,ngo_organization_id,status'
              )
              .in('ngo_organization_id', organizationIds)
              .in('status', ['approved', 'fulfilled'])
          )
        }

        const claimResults = await Promise.all(claimQueries)
        const claimError = claimResults.find(
          (result) => result.error
        )?.error

        if (claimError) throw claimError

        claims = [
          ...new Map(
            claimResults
              .flatMap((result) => result.data || [])
              .map((claim) => [claim.id, claim])
          ).values(),
        ]
      }

      const claimIds = claims.map((claim) => claim.id)

      if (!claimIds.length) {
        if (isActive()) setRows([])
        return
      }

      const assignmentsResult = await supabase
        .from('delivery_assignments')
        .select('id,status,claim_id,created_at')
        .in('claim_id', claimIds)
        .in('status', ['assigned', 'accepted', 'picked_up'])
        .order('created_at', { ascending: false })

      if (assignmentsResult.error) {
        throw assignmentsResult.error
      }

      const claimById = Object.fromEntries(
        claims.map((claim) => [claim.id, claim])
      )

      const assignmentRows = assignmentsResult.data || []

      const titleEntries =
        role === 'ngo'
          ? await Promise.all(
              assignmentRows.map(async (assignment) => {
                const routeResult = await supabase.rpc(
                  'get_assignment_route_details',
                  { p_assignment_id: assignment.id }
                )

                return [
                  assignment.id,
                  routeResult.error
                    ? null
                    : routeResult.data?.donation_title,
                ]
              })
            )
          : []

      const titleByAssignment = Object.fromEntries(titleEntries)

      const nextRows = assignmentRows.map((assignment) => ({
        ...assignment,
        claim: claimById[assignment.claim_id],
        donation_title:
          role === 'donor'
            ? claimById[assignment.claim_id]?.donation_title ||
              'Food collection'
            : titleByAssignment[assignment.id] || 'Food delivery',
      }))

      if (isActive()) {
        setRows(nextRows)
        setTokens((current) => {
          const rowById = Object.fromEntries(
            nextRows.map((row) => [row.id, row])
          )

          return Object.fromEntries(
            Object.entries(current).filter(([assignmentId, qr]) => {
              const row = rowById[assignmentId]
              if (!row) return false

              const currentStage =
                row.status === 'accepted'
                  ? 'pickup'
                  : row.status === 'picked_up'
                    ? 'delivery'
                    : null

              const roleCanShowStage =
                (role === 'donor' && currentStage === 'pickup') ||
                (role === 'ngo' && currentStage === 'delivery')

              return roleCanShowStage && qr.stage === currentStage
            })
          )
        })
        setError('')
      }
    } catch (err) {
      if (isActive()) {
        setError(
          err.message || 'Could not load QR-eligible assignments.'
        )
      }
    } finally {
      if (isActive()) setLoading(false)
    }
  }, [role, userId])

  useEffect(() => {
    let active = true

    async function initialize() {
      await load(() => active)
    }

    void initialize()

    return () => {
      active = false
    }
  }, [load])

  async function issue(row, stage) {
    setBusy(row.id)
    setError('')
    setMessage('')

    try {
      const { data, error: rpcError } = await supabase.rpc(
        'issue_delivery_qr',
        {
          p_assignment_id: row.id,
          p_stage: stage,
        }
      )

      if (rpcError) throw rpcError

      if (!data || typeof data !== 'string') {
        throw new Error('The server did not return a QR token.')
      }

      setTokens((old) => ({
        ...old,
        [row.id]: { stage, token: data },
      }))

      setMessage(
        `${stage === 'pickup' ? 'Pickup' : 'Delivery'} 4-digit OTP generated. It expires in 15 minutes. Keep it private and show it only to the assigned volunteer.`
      )
    } catch (err) {
      setError(err.message || 'QR generation failed.')
    } finally {
      setBusy('')
    }
  }

  function hideQr(assignmentId) {
    setTokens((old) => {
      const next = { ...old }
      delete next[assignmentId]
      return next
    })
  }

  return (
    <section className="mm-panel">
      <div className="mm-panel-heading">
        <div>
          <h2>
            {role === 'donor'
              ? 'Pickup OTP generation'
              : 'Delivery OTP generation'}
          </h2>

          <p>
            {role === 'donor'
              ? 'After the assigned volunteer accepts, generate a short-lived four-digit pickup OTP for collection.'
              : 'After the volunteer has verified collection, generate the short-lived four-digit delivery OTP for handover.'}
            {' '}Only the assigned, signed-in volunteer can verify it.
          </p>
        </div>

        <button
          type="button"
          className="mm-icon-button"
          onClick={() => {
            setLoading(true)
            void load()
          }}
          disabled={loading}
          aria-label="Refresh QR assignments"
        >
          <RefreshCw size={16} />
        </button>
      </div>

      {error && <div className="mm-alert error">{error}</div>}
      {message && <div className="mm-alert success">{message}</div>}

      {loading ? (
        <p className="mm-muted">Loading eligible assignments…</p>
      ) : !rows.length ? (
        <p className="mm-muted">
          No active assignments are ready for QR generation.
          {role === 'donor'
            ? ' The volunteer must accept the assignment before pickup OTP generation.'
            : ' Delivery OTP generation becomes available after pickup verification.'}
        </p>
      ) : (
        <div className="mm-compact-list">
          {rows.map((row) => {
            const stage =
              row.status === 'accepted'
                ? 'pickup'
                : row.status === 'picked_up'
                  ? 'delivery'
                  : null
            const qr = tokens[row.id]

            const canIssue =
              (role === 'donor' && stage === 'pickup') ||
              (role === 'ngo' && stage === 'delivery')

            return (
              <div key={row.id} className="mm-qr-row">
                <div>
                  <strong>{row.donation_title}</strong>
                  <small>
                    Assignment {row.id.slice(0, 8)} ·{' '}
                    {row.status.replaceAll('_', ' ')}
                  </small>
                </div>

                {!canIssue ? (
                  <small>
                    {role === 'donor'
                      ? row.status === 'assigned'
                        ? 'Waiting for volunteer acceptance.'
                        : 'Pickup has already been verified.'
                      : row.status === 'accepted'
                        ? 'Waiting for pickup verification.'
                        : 'Waiting for the assignment to become ready.'}
                  </small>
                ) : (
                  <button
                    type="button"
                    className="mm-secondary"
                    disabled={busy === row.id}
                    onClick={() => void issue(row, stage)}
                  >
                    {busy === row.id
                      ? 'Generating…'
                      : `Generate ${stage === 'pickup' ? 'pickup' : 'delivery'} OTP`}
                  </button>
                )}

                {canIssue && qr?.stage === stage && (
                  <div className="mm-qr-preview">
                    <QRCodeSVG
                      value={qr.token}
                      size={180}
                      level="M"
                    />

                    <div className="mm-manual-qr-code" style={{
                      marginTop: 12,
                      padding: 12,
                      background: '#f0f7f1',
                      borderRadius: 8,
                      textAlign: 'center',
                    }}>
                      <strong>Manual {stage} OTP</strong>
                      <code style={{
                        display: 'block',
                        marginTop: 8,
                        padding: 10,
                        background: '#ffffff',
                        borderRadius: 6,
                        overflowWrap: 'anywhere',
                        userSelect: 'all',
                        fontSize: 13,
                      }}>
                        {qr.token}
                      </code>
                      <button
                        type="button"
                        className="mm-secondary"
                        style={{ marginTop: 8 }}
                        onClick={() => {
                          if (!navigator.clipboard?.writeText) {
                            setError('Clipboard access is unavailable. Select and copy the code above.');
                            return;
                          }
                          navigator.clipboard.writeText(qr.token)
                            .then(() => setMessage(`${stage} code copied.`))
                            .catch(() => setError('Could not copy the code. Select and copy it manually.'));
                        }}
                      >
                        Copy code
                      </button>
                    </div>

                    <small>
                      Show this 4-digit OTP only to the assigned volunteer.
                      It expires after 15 minutes and can be used once.
                    </small>

                    <button
                      type="button"
                      className="mm-text-button"
                      onClick={() => hideQr(row.id)}
                    >
                      Hide QR
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
