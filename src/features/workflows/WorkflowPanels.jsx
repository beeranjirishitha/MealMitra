
import { useEffect, useState } from 'react'
import { Check, X, RefreshCw, UserPlus } from 'lucide-react'
import { supabase } from '../../lib/supabase'

// --------------------------------------------------
// DATA FETCHING HELPERS
// --------------------------------------------------

async function fetchDonorClaims(userId) {
  return supabase
    .from('donation_claims')
    .select(
      'id,status,requested_at,ngo_user_id,ngo_organization_id,food_donations!inner(id,title,donor_user_id)'
    )
    .eq('food_donations.donor_user_id', userId)
    .order('requested_at', { ascending: false })
    .limit(100)
}

async function fetchNgoReservations(userId) {
  return supabase
    .from('donation_claims')
    .select(
      'id,status,requested_at,food_donations(title,workflow_status,available_until)'
    )
    .eq('ngo_user_id', userId)
    .order('requested_at', { ascending: false })
    .limit(100)
}

async function fetchVolunteerData(userId) {
  const { data: volunteer, error } = await supabase
    .from('volunteers')
    .select('id,transport_mode,is_available')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    return {
      volunteer: null,
      assignments: [],
      error,
    }
  }

  if (!volunteer) {
    return {
      volunteer: null,
      assignments: [],
      error: new Error(
        'Volunteer profile missing. An administrator-approved volunteer profile is required.'
      ),
    }
  }

  const result = await supabase
    .from('delivery_assignments')
    .select(
      'id,status,pickup_at,delivered_at,notes,claim_id,donation_claims!inner(id,donation_id,food_donations(title,pickup_address,available_until))'
    )
    .eq('volunteer_id', volunteer.id)
    .order('created_at', { ascending: false })
    .limit(100)

  return {
    volunteer,
    assignments: result.data || [],
    error: result.error,
  }
}

async function fetchAdminData() {
  const [users, claims, volunteers] = await Promise.all([
    supabase
      .from('profiles')
      .select(
        'id,full_name,role,is_active,verification_status,created_at'
      )
      .order('created_at', { ascending: false })
      .limit(200),

    supabase
      .from('donation_claims')
      .select('id,status,food_donations(title)')
      .eq('status', 'approved')
      .order('requested_at', { ascending: true })
      .limit(100),

    supabase
      .from('volunteers')
      .select(`id,user_id,transport_mode,is_available,profiles:profiles!volunteers_user_id_fkey(full_name)`)
      .eq('is_available', true),
  ])

  return {
    users: users.data || [],
    claims: claims.data || [],
    volunteers: volunteers.data || [],
    error: users.error || claims.error || volunteers.error,
  }
}

// --------------------------------------------------
// REUSABLE COMPONENTS
// --------------------------------------------------

function Panel({ title, subtitle, children, onRefresh, id }) {
  return (
    <section className="mm-panel" id={id}>
      <div className="mm-panel-heading">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>

        {onRefresh && (
          <button
            type="button"
            className="mm-icon-button"
            onClick={onRefresh}
            aria-label={`Refresh ${title}`}
          >
            <RefreshCw size={16} />
          </button>
        )}
      </div>

      {children}
    </section>
  )
}

function Alert({ error, message }) {
  return (
    <>
      {error && <div className="mm-alert error">{error}</div>}
      {message && <div className="mm-alert success">{message}</div>}
    </>
  )
}

// --------------------------------------------------
// DONOR CLAIM APPROVALS
// --------------------------------------------------

export function DonorClaimsPanel({ userId }) {
  const [claims, setClaims] = useState([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function load() {
    if (!userId) return

    const { data, error: fetchError } =
      await fetchDonorClaims(userId)

    if (fetchError) {
      setError(fetchError.message)
      return
    }

    setError('')
    setClaims(data || [])
  }

  useEffect(() => {
    if (!userId) return

    let active = true

    fetchDonorClaims(userId).then(
      ({ data, error: fetchError }) => {
        if (!active) return

        if (fetchError) {
          setError(fetchError.message)
        } else {
          setError('')
          setClaims(data || [])
        }
      }
    )

    return () => {
      active = false
    }
  }, [userId])

  async function decide(claim, status) {
    setBusy(claim.id)
    setError('')
    setMessage('')

    try {
      const { error: updateError } = await supabase.rpc(
        'respond_to_donation_claim',
        {
          p_claim_id: claim.id,
          p_action: status,
        }
      )

      if (updateError) throw updateError

      setMessage(`Claim ${status}.`)
      await load()
    } catch (err) {
      setError(err.message || 'Unable to update this claim.')
    } finally {
      setBusy('')
    }
  }

  return (
    <Panel
      title="Donor claim approvals"
      subtitle="Review NGO requests for your donations"
      onRefresh={load}
    >
      <Alert error={error} message={message} />

      {userId && claims.length ? (
        <div className="mm-table-wrap">
          <table className="mm-table">
            <thead>
              <tr>
                <th>Donation</th>
                <th>Requested</th>
                <th>Status</th>
                <th>Decision</th>
              </tr>
            </thead>

            <tbody>
              {claims.map((claim) => (
                <tr key={claim.id}>
                  <td>
                    <strong>
                      {claim.food_donations?.title || 'Donation'}
                    </strong>

                    <small>
                      NGO account{' '}
                      {claim.ngo_user_id?.slice(0, 8) || 'Unknown'}…
                    </small>
                  </td>

                  <td>
                    {new Date(claim.requested_at).toLocaleString()}
                  </td>

                  <td>
                    <span className={`mm-status ${claim.status}`}>
                      {claim.status}
                    </span>
                  </td>

                  <td>
                    {claim.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          className="mm-text-button"
                          disabled={busy === claim.id}
                          onClick={() => decide(claim, 'approved')}
                        >
                          <Check size={13} /> Approve
                        </button>

                        {' '}

                        <button
                          type="button"
                          className="mm-text-button danger"
                          disabled={busy === claim.id}
                          onClick={() => decide(claim, 'rejected')}
                        >
                          <X size={13} /> Reject
                        </button>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mm-muted">
          {!userId
            ? 'Please sign in to view your claims.'
            : 'No NGO claims have been submitted for your donations.'}
        </p>
      )}
    </Panel>
  )
}

// --------------------------------------------------
// NGO RESERVATIONS
// --------------------------------------------------

export function NgoReservationsPanel({ userId }) {
  const [claims, setClaims] = useState([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')

  async function load() {
    if (!userId) return

    const { data, error: fetchError } =
      await fetchNgoReservations(userId)

    if (fetchError) {
      setError(fetchError.message)
      return
    }

    setError('')
    setClaims(data || [])
  }

  useEffect(() => {
    if (!userId) return

    let active = true

    fetchNgoReservations(userId).then(
      ({ data, error: fetchError }) => {
        if (!active) return

        if (fetchError) {
          setError(fetchError.message)
        } else {
          setError('')
          setClaims(data || [])
        }
      }
    )

    return () => {
      active = false
    }
  }, [userId])

  async function cancel(claim) {
    if (
      !window.confirm(
        'Cancel this reservation? The food will become available again if no later workflow step has started.'
      )
    ) {
      return
    }

    setBusy(claim.id)
    setError('')
    setMessage('')

    try {
      const { error: updateError } = await supabase.rpc(
        'respond_to_donation_claim',
        {
          p_claim_id: claim.id,
          p_action: 'cancelled',
        }
      )

      if (updateError) throw updateError

      setMessage('Reservation cancelled.')
      await load()
    } catch (err) {
      setError(err.message || 'Unable to cancel this reservation.')
    } finally {
      setBusy('')
    }
  }

  return (
    <Panel
      title="NGO reservations"
      subtitle="Track requests and cancel pending or approved reservations"
      onRefresh={load}
    >
      <Alert error={error} message={message} />

      {userId && claims.length ? (
        <div className="mm-table-wrap">
          <table className="mm-table">
            <thead>
              <tr>
                <th>Food donation</th>
                <th>Requested</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {claims.map((claim) => (
                <tr key={claim.id}>
                  <td>
                    <strong>
                      {claim.food_donations?.title || 'Donation'}
                    </strong>

                    <small>
                      {claim.food_donations?.available_until
                        ? `Collect by ${new Date(
                            claim.food_donations.available_until
                          ).toLocaleString()}`
                        : ''}
                    </small>
                  </td>

                  <td>
                    {new Date(claim.requested_at).toLocaleString()}
                  </td>

                  <td>
                    <span className={`mm-status ${claim.status}`}>
                      {claim.status}
                    </span>
                  </td>

                  <td>
                    {(
                      claim.status === 'pending' ||
                      (
                        claim.status === 'approved' &&
                        ['reserved', 'accepted'].includes(
                          claim.food_donations?.workflow_status
                        )
                      )
                    ) ? (
                      <button
                        type="button"
                        className="mm-text-button danger"
                        disabled={busy === claim.id}
                        onClick={() => cancel(claim)}
                      >
                        Cancel request
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mm-muted">
          {!userId
            ? 'Please sign in to view your reservations.'
            : 'You have not reserved any donations yet.'}
        </p>
      )}
    </Panel>
  )
}

// --------------------------------------------------
// VOLUNTEER ASSIGNMENTS
// --------------------------------------------------

export function VolunteerAssignmentsPanel({ userId }) {
  const [volunteer, setVolunteer] = useState(null)
  const [assignments, setAssignments] = useState([])
  const [transport, setTransport] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')

  async function load() {
    if (!userId) return

    const result = await fetchVolunteerData(userId)

    if (result.error) {
      setError(result.error.message)
      return
    }

    setError('')
    setVolunteer(result.volunteer)
    setTransport(result.volunteer?.transport_mode || '')
    setAssignments(result.assignments)
  }

  useEffect(() => {
    if (!userId) return

    let active = true

    fetchVolunteerData(userId).then((result) => {
      if (!active) return

      if (result.error) {
        setError(result.error.message)
        return
      }

      setError('')
      setVolunteer(result.volunteer)
      setTransport(result.volunteer?.transport_mode || '')
      setAssignments(result.assignments)
    })

    return () => {
      active = false
    }
  }, [userId])

  async function saveProfile() {
    if (!volunteer || !userId) return

    setError('')
    setMessage('')

    const { error: updateError } = await supabase
      .from('volunteers')
      .update({ transport_mode: transport || null })
      .eq('id', volunteer.id)

    if (updateError) {
      setError(updateError.message)
    } else {
      setMessage('Volunteer profile updated.')
    }
  }

  async function act(assignment, action) {
    setBusy(assignment.id)
    setError('')
    setMessage('')

    try {
      const { error: updateError } = await supabase.rpc(
        'volunteer_update_assignment',
        {
          p_assignment_id: assignment.id,
          p_action: action,
        }
      )

      if (updateError) throw updateError

      setMessage('Assignment updated.')
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <Panel
      id="assignments"
      title="Volunteer assignments"
      subtitle="Accept tasks and confirm pickup and delivery"
      onRefresh={load}
    >
      <Alert error={error} message={message} />

      <div className="mm-form-grid" style={{ marginBottom: 16 }}>
        <label className="mm-field">
          Transport mode

          <select
            value={userId ? transport : ''}
            onChange={(event) => setTransport(event.target.value)}
            disabled={!userId}
          >
            <option value="">Not specified</option>
            <option value="walk">Walking</option>
            <option value="bicycle">Bicycle</option>
            <option value="two_wheeler">Two-wheeler</option>
            <option value="car">Car</option>
            <option value="public_transport">Public transport</option>
          </select>
        </label>

        <div style={{ display: 'flex', alignItems: 'end' }}>
          <button
            type="button"
            className="mm-secondary"
            disabled={!userId || !volunteer}
            onClick={saveProfile}
          >
            Save volunteer profile
          </button>
        </div>
      </div>

      {userId && assignments.length ? (
        <div className="mm-table-wrap">
          <table className="mm-table">
            <thead>
              <tr>
                <th>Donation / pickup</th>
                <th>Status</th>
                <th>Workflow action</th>
              </tr>
            </thead>

            <tbody>
              {assignments.map((assignment) => (
                <tr key={assignment.id}>
                  <td>
                    <strong>
                      {assignment.donation_claims?.food_donations?.title ||
                        'Food collection'}
                    </strong>

                    <small>
                      {assignment.donation_claims?.food_donations
                        ?.pickup_address || 'Pickup details unavailable'}
                    </small>
                  </td>

                  <td>
                    <span className={`mm-status ${assignment.status}`}>
                      {assignment.status}
                    </span>
                  </td>

                  <td>
                    {assignment.status === 'assigned' ? (
                      <button
                        type="button"
                        className="mm-text-button"
                        disabled={busy === assignment.id}
                        onClick={() => act(assignment, 'accept')}
                      >
                        Accept assignment
                      </button>
                    ) : assignment.status === 'accepted' ? (
                      <button
                        type="button"
                        className="mm-text-button"
                        disabled={busy === assignment.id}
                        onClick={() => act(assignment, 'pickup')}
                      >
                        Confirm pickup
                      </button>
                    ) : assignment.status === 'picked_up' ? (
                      <button
                        type="button"
                        className="mm-text-button"
                        disabled={busy === assignment.id}
                        onClick={() => act(assignment, 'deliver')}
                      >
                        Confirm delivery
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mm-muted">
          {!userId
            ? 'Please sign in to view your assignments.'
            : 'No assignments yet. Accepted tasks will appear here.'}
        </p>
      )}
    </Panel>
  )
}

// --------------------------------------------------
// ADMIN MANAGEMENT
// --------------------------------------------------

export function AdminManagementPanel() {
  const [users, setUsers] = useState([])
  const [claims, setClaims] = useState([])
  const [volunteers, setVolunteers] = useState([])
  const [volunteerRequests, setVolunteerRequests] = useState([])
  const [claimId, setClaimId] = useState('')
  const [volunteerId, setVolunteerId] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')

  async function load() {
    const result = await fetchAdminData()

    if (result.error) {
      setError(result.error.message)
      return
    }

    setError('')
    setUsers(result.users)
    setClaims(result.claims)
    setVolunteers(result.volunteers)

    const requestResult = await supabase
      .from('account_role_requests')
      .select(`id,user_id,requested_at,profiles:profiles!account_role_requests_user_id_fkey(full_name)`)
      .eq('requested_role', 'volunteer')
      .eq('status', 'pending')
      .order('requested_at', { ascending: true })

    if (requestResult.error) {
      setError(requestResult.error.message)
      return
    }

    setVolunteerRequests(requestResult.data || [])
  }

  useEffect(() => {
    let active = true

    async function initialLoad() {
      const result = await fetchAdminData()

      if (!active) return

      if (result.error) {
        setError(result.error.message)
        return
      }

      setUsers(result.users)
      setClaims(result.claims)
      setVolunteers(result.volunteers)

      const requestResult = await supabase
        .from('account_role_requests')
        .select(`id,user_id,requested_at,profiles:profiles!account_role_requests_user_id_fkey(full_name)`)
        .eq('requested_role', 'volunteer')
        .eq('status', 'pending')
        .order('requested_at', { ascending: true })

      if (!active) return

      if (requestResult.error) {
        setError(requestResult.error.message)
        return
      }

      setVolunteerRequests(requestResult.data || [])
    }

    void initialLoad()

    return () => {
      active = false
    }
  }, [])

  async function reviewVolunteerRequest(request, approve) {
    const notes = window.prompt(
      approve ? 'Optional approval note:' : 'Reason for rejection:',
      ''
    )

    if (notes === null) return

    if (!approve && !notes.trim()) {
      setError('Please provide a rejection reason.')
      return
    }

    setBusy(request.id)
    setError('')
    setMessage('')

    try {
      const { error: rpcError } = await supabase.rpc(
        'admin_review_volunteer_request',
        {
          p_request_id: request.id,
          p_approve: approve,
          p_notes: notes || null,
        }
      )

      if (rpcError) throw rpcError

      setMessage(
        approve
          ? 'Volunteer approved. Ask the applicant to refresh or sign in again to load the new role.'
          : 'Volunteer application rejected.'
      )

      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  async function setRole(user, role) {
    setBusy(user.id)
    setError('')
    setMessage('')

    try {
      const { error: updateError } = await supabase.rpc(
        'admin_set_profile_role',
        {
          p_user_id: user.id,
          p_role: role,
        }
      )

      if (updateError) throw updateError

      setMessage('User role updated and audit event recorded.')
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  async function toggleActive(user) {
    setBusy(user.id)
    setError('')
    setMessage('')

    try {
      const { error: updateError } = await supabase.rpc(
        'admin_set_profile_active',
        {
          p_user_id: user.id,
          p_is_active: !user.is_active,
        }
      )

      if (updateError) throw updateError

      setMessage(
        `Account ${user.is_active ? 'suspended' : 'activated'}.`
      )

      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  async function assign(event) {
    event.preventDefault()

    setError('')
    setMessage('')
    setBusy('assignment')

    try {
      const { error: assignError } = await supabase.rpc(
        'admin_assign_delivery',
        {
          p_claim_id: claimId,
          p_volunteer_id: volunteerId,
          p_notes: null,
        }
      )

      if (assignError) throw assignError

      setMessage('Volunteer assignment created.')
      setClaimId('')
      setVolunteerId('')

      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <>
      <Panel
        title="Volunteer approval queue"
        subtitle="Applicants receive no volunteer permissions until an administrator approves them"
        onRefresh={load}
      >
        <Alert error={error} message={message} />

        {volunteerRequests.length ? (
          <div className="mm-compact-list">
            {volunteerRequests.map((request) => (
              <div key={request.id}>
                <span>
                  <strong>
                    {request.profiles?.full_name || 'Volunteer applicant'}
                  </strong>

                  <small>
                    {request.user_id} ·{' '}
                    {new Date(request.requested_at).toLocaleDateString()}
                  </small>
                </span>

                <button
                  type="button"
                  className="mm-text-button"
                  disabled={busy === request.id}
                  onClick={() => reviewVolunteerRequest(request, true)}
                >
                  Approve
                </button>

                <button
                  type="button"
                  className="mm-text-button danger"
                  disabled={busy === request.id}
                  onClick={() => reviewVolunteerRequest(request, false)}
                >
                  Reject
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="mm-muted">
            No pending volunteer applications.
          </p>
        )}
      </Panel>

      <Panel
        id="users"
        title="Administrator user management"
        subtitle="Manage account roles and active status"
        onRefresh={load}
      >
        <Alert error={error} message={message} />

        {users.length ? (
          <div className="mm-table-wrap">
            <table className="mm-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Account</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <strong>
                        {user.full_name || 'Unnamed user'}
                      </strong>

                      <small>{user.id}</small>
                    </td>

                    <td>
                      <select
                        aria-label={`Role for ${user.full_name || 'user'}`}
                        value={user.role}
                        disabled={
                          busy === user.id ||
                          user.role === 'administrator'
                        }
                        onChange={(event) =>
                          setRole(user, event.target.value)
                        }
                      >
                        <option value="donor">Donor</option>
                        <option value="ngo">NGO</option>
                        <option value="volunteer">Volunteer</option>
                        <option value="administrator">
                          Administrator
                        </option>
                      </select>
                    </td>

                    <td>
                      <span
                        className={`mm-status ${
                          user.is_active ? 'approved' : 'rejected'
                        }`}
                      >
                        {user.is_active ? 'Active' : 'Suspended'}
                      </span>
                    </td>

                    <td>
                      <button
                        type="button"
                        className="mm-text-button"
                        disabled={
                          busy === user.id ||
                          user.role === 'administrator'
                        }
                        onClick={() => toggleActive(user)}
                      >
                        {user.is_active ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mm-muted">No user profiles found.</p>
        )}
      </Panel>

      <Panel
        title="Create volunteer assignment"
        subtitle="Assign an approved NGO claim to an available volunteer"
      >
        <Alert error={error} message={message} />

        <form className="mm-form-grid" onSubmit={assign}>
          <label className="mm-field">
            Approved claim

            <select
              required
              value={claimId}
              onChange={(event) => setClaimId(event.target.value)}
            >
              <option value="">Select a claim</option>

              {claims.map((claim) => (
                <option key={claim.id} value={claim.id}>
                  {claim.food_donations?.title || 'Donation'} ·{' '}
                  {claim.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>

          <label className="mm-field">
            Available volunteer

            <select
              required
              value={volunteerId}
              onChange={(event) => setVolunteerId(event.target.value)}
            >
              <option value="">Select volunteer</option>

              {volunteers.map((volunteer) => (
                <option key={volunteer.id} value={volunteer.id}>
                  {volunteer.profiles?.full_name ||
                    volunteer.user_id.slice(0, 8)}{' '}
                  · {volunteer.transport_mode || 'Transport not set'}
                </option>
              ))}
            </select>
          </label>

          <div className="mm-span-2">
            <button
              type="submit"
              className="mm-primary"
              disabled={
                !claimId ||
                !volunteerId ||
                busy === 'assignment'
              }
            >
              <UserPlus size={16} /> Assign volunteer
            </button>
          </div>
        </form>
      </Panel>
    </>
  )
}
