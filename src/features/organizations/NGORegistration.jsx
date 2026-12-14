
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Building2, CheckCircle2, FileUp, RefreshCw, ShieldCheck } from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { supabase } from '../../lib/supabase'
import './ngo-registration.css'

const BUCKET = 'ngo-verification-documents'
const MAX_FILE_SIZE = 10 * 1024 * 1024
const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png']

async function fetchNgoApplications(userId) {
  const [membershipResult, verificationResult] = await Promise.all([
    supabase
      .from('organization_members')
      .select('organization_id,role,organizations!inner(id,name,type,registration_number,email,phone,address,description,verification_status,created_at)')
      .eq('user_id', userId)
      .eq('organizations.type', 'ngo'),
    supabase
      .from('ngo_verifications')
      .select('id,organization_id,document_type,status,reviewer_notes,submitted_at,reviewed_at')
      .eq('submitted_by', userId)
      .order('submitted_at', { ascending: false }),
  ])

  if (membershipResult.error) throw membershipResult.error
  if (verificationResult.error) throw verificationResult.error

  const organizations = (membershipResult.data || [])
    .map((membership) => ({
      ...membership.organizations,
      membership_role: membership.role,
    }))
    .filter((organization) => organization?.id)

  return {
    organizations,
    verifications: verificationResult.data || [],
  }
}

export default function NGORegistration() {
  const { user, profile, refreshProfile } = useAuth()
  const [organizations, setOrganizations] = useState([])
  const [verifications, setVerifications] = useState([])
  const [selectedOrganizationId, setSelectedOrganizationId] = useState('')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [organizationForm, setOrganizationForm] = useState({
    name: '',
    registration_number: '',
    email: user?.email || '',
    phone: '',
    address: '',
    description: '',
  })
  const [documentType, setDocumentType] = useState('registration_certificate')
  const [documentFile, setDocumentFile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let active = true

    async function loadApplications() {
      try {
        const result = await fetchNgoApplications(user.id)
        if (!active) return

        setOrganizations(result.organizations)
        setVerifications(result.verifications)
        setSelectedOrganizationId((current) =>
          current && result.organizations.some((item) => item.id === current)
            ? current
            : result.organizations[0]?.id || ''
        )
        setShowCreateForm(result.organizations.length === 0)
      } catch (loadError) {
        if (active) setError(loadError.message)
      } finally {
        if (active) setLoading(false)
      }
    }

    if (user?.id && supabase) {
      void loadApplications()
    }

    return () => {
      active = false
    }
  }, [user?.id])

  const selectedOrganization = organizations.find(
    (organization) => organization.id === selectedOrganizationId
  )

  const latestVerification = useMemo(
    () => verifications.find((item) => item.organization_id === selectedOrganizationId),
    [verifications, selectedOrganizationId]
  )

  const currentStatus = latestVerification?.status || selectedOrganization?.verification_status || 'not_submitted'
  const canSubmitDocument = Boolean(
    selectedOrganizationId &&
    selectedOrganization?.membership_role === 'owner' &&
    !['pending', 'approved'].includes(currentStatus)
  )

  async function refreshApplications() {
    if (!user?.id || !supabase) return

    setBusy('refresh')
    setError('')

    try {
      const result = await fetchNgoApplications(user.id)
      setOrganizations(result.organizations)
      setVerifications(result.verifications)
      setSelectedOrganizationId((current) =>
        current && result.organizations.some((item) => item.id === current)
          ? current
          : result.organizations[0]?.id || ''
      )
      setMessage('NGO application status refreshed.')
    } catch (refreshError) {
      setError(refreshError.message)
    } finally {
      setBusy('')
    }
  }

  function updateOrganizationField(event) {
    const { name, value } = event.target
    setOrganizationForm((current) => ({ ...current, [name]: value }))
  }

  async function createOrganization(event) {
    event.preventDefault()
    setBusy('organization')
    setError('')
    setMessage('')

    try {
      // Get the authenticated user directly from Supabase.
      const {
        data: { user: authenticatedUser },
        error: authError,
      } = await supabase.auth.getUser()

      if (authError) throw authError

      if (!authenticatedUser) {
        throw new Error(
          'Your session has expired. Please sign out and sign in again.'
        )
      }

      // Confirm the Auth context and Supabase session agree.
      if (user?.id && user.id !== authenticatedUser.id) {
        throw new Error(
          'Your account session is out of sync. Please sign out and sign in again.'
        )
      }

      const payload = {
        name: organizationForm.name.trim(),
        type: 'ngo',
        registration_number: organizationForm.registration_number.trim(),
        email: organizationForm.email.trim(),
        phone: organizationForm.phone.trim(),
        address: organizationForm.address.trim(),
        description: organizationForm.description.trim() || null,
        created_by: authenticatedUser.id,
      }

      // Insert without requesting the inserted row in the same request.
      // This lets us test INSERT separately from SELECT/RETURNING permissions.
      const { error: insertError } = await supabase
        .from('organizations')
        .insert(payload)

      if (insertError) throw insertError

      // The database trigger should add the creator as organization owner.
      // Fetch the membership list separately after the INSERT succeeds.
      const result = await fetchNgoApplications(authenticatedUser.id)

      setOrganizations(result.organizations)
      setVerifications(result.verifications)

      const createdOrganization = result.organizations.find(
        (organization) =>
          organization.name === payload.name &&
          organization.registration_number === payload.registration_number &&
          organization.membership_role === 'owner'
      )

      if (!createdOrganization) {
        throw new Error(
          'The organization insert succeeded, but the new organization was not visible in your owner memberships. Please refresh the page before trying again.'
        )
      }

      setSelectedOrganizationId(createdOrganization.id)
      setShowCreateForm(false)

      setMessage(
        'NGO organization created successfully. You are its owner. Please submit your verification document.'
      )
    } catch (createError) {
      console.error('NGO organization creation failed:', createError)
      setError(createError.message)
    } finally {
      setBusy('')
    }
  }

  async function submitVerification(event) {
    event.preventDefault()
    setError('')
    setMessage('')

    if (!documentFile) {
      setError('Choose an NGO registration document before submitting.')
      return
    }

    if (!ALLOWED_TYPES.includes(documentFile.type)) {
      setError('Only PDF, JPG and PNG documents are accepted.')
      return
    }

    if (documentFile.size > MAX_FILE_SIZE) {
      setError('The document must be 10 MB or smaller.')
      return
    }

    setBusy('verification')
    const safeFileName = documentFile.name.replace(/[^a-zA-Z0-9._-]/g, '_')
    const documentPath = `${selectedOrganizationId}/${Date.now()}-${safeFileName}`

    try {
      const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(documentPath, documentFile, {
          cacheControl: '3600',
          upsert: false,
          contentType: documentFile.type,
        })

      if (uploadError) throw uploadError

      const { error: submissionError } = await supabase
        .from('ngo_verifications')
        .insert({
          organization_id: selectedOrganizationId,
          submitted_by: user.id,
          document_path: documentPath,
          document_type: documentType,
        })

      if (submissionError) {
        await supabase.storage.from(BUCKET).remove([documentPath])
        throw submissionError
      }

      setDocumentFile(null)
      const fileInput = document.getElementById('ngo-verification-file')
      if (fileInput) fileInput.value = ''

      const result = await fetchNgoApplications(user.id)
      setOrganizations(result.organizations)
      setVerifications(result.verifications)

      setMessage('Verification submitted successfully. Your application is now waiting for administrator review.')
    } catch (submissionError) {
      setError(submissionError.message)
    } finally {
      setBusy('')
    }
  }

  async function refreshAccountAccess() {
    setBusy('profile')
    setError('')

    try {
      await refreshProfile()
      await refreshApplications()
      setMessage('Your account profile and NGO application status have been refreshed. If approval has been completed, your dashboard should now show NGO access.')
    } catch (refreshError) {
      setError(refreshError.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <main className="ngo-registration-page">
      <header className="ngo-registration-header">
        <Link to="/dashboard" className="ngo-back-link">
          <ArrowLeft size={17} /> Dashboard
        </Link>
        <span className="ngo-page-brand">
          <Building2 size={20} /> MealMitra
        </span>
      </header>

      <section className="ngo-registration-content">
        <div className="ngo-registration-heading">
          <span className="ngo-eyebrow">ORGANIZATION ONBOARDING</span>
          <h1>Register your NGO</h1>
          <p>
            Create your organization profile, submit its registration document
            and wait for administrator verification.
          </p>
          <div className="ngo-account-note">
            Signed in as <strong>{profile?.full_name || user?.email}</strong>
            {' · Current account role: '}
            <strong>{profile?.role || 'loading'}</strong>
          </div>
        </div>

        {error && <div className="ngo-alert error" role="alert">{error}</div>}
        {message && <div className="ngo-alert success" role="status">{message}</div>}

        <section className="ngo-card">
          <div className="ngo-card-heading">
            <div className="ngo-step-icon"><Building2 size={20} /></div>
            <div>
              <h2>1. Organization details</h2>
              <p>The logged-in account becomes the organization owner.</p>
            </div>
          </div>

          {loading ? (
            <p className="ngo-muted">Loading your organization records…</p>
          ) : (
            <>
              {organizations.length > 0 && (
                <label className="ngo-field">
                  Your NGO organizations
                  <select
                    value={selectedOrganizationId}
                    onChange={(event) => setSelectedOrganizationId(event.target.value)}
                  >
                    {organizations.map((organization) => (
                      <option key={organization.id} value={organization.id}>
                        {organization.name} · {organization.verification_status.replaceAll('_', ' ')}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {organizations.length === 0 && (
                <p className="ngo-muted">
                  No NGO organization is linked to this account yet.
                </p>
              )}

              {selectedOrganization && (
                <div className="ngo-organization-summary">
                  <strong>{selectedOrganization.name}</strong>
                  <span>
                    Registration number: {selectedOrganization.registration_number || 'Not provided'}
                  </span>
                  <span>Membership: {selectedOrganization.membership_role}</span>
                  <span>
                    Organization status: {selectedOrganization.verification_status.replaceAll('_', ' ')}
                  </span>
                </div>
              )}

              {(showCreateForm || organizations.length === 0) ? (
                <form className="ngo-form-grid" onSubmit={createOrganization}>
                  <label className="ngo-field">
                    NGO legal name
                    <input
                      name="name"
                      required
                      maxLength={160}
                      value={organizationForm.name}
                      onChange={updateOrganizationField}
                      placeholder="Registered NGO name"
                    />
                  </label>

                  <label className="ngo-field">
                    Registration number
                    <input
                      name="registration_number"
                      required
                      maxLength={100}
                      value={organizationForm.registration_number}
                      onChange={updateOrganizationField}
                      placeholder="Trust / Society / Section 8 number"
                    />
                  </label>

                  <label className="ngo-field">
                    Organization email
                    <input
                      name="email"
                      type="email"
                      required
                      maxLength={254}
                      value={organizationForm.email}
                      onChange={updateOrganizationField}
                      placeholder="office@example.org"
                    />
                  </label>

                  <label className="ngo-field">
                    Contact phone
                    <input
                      name="phone"
                      type="tel"
                      required
                      maxLength={30}
                      value={organizationForm.phone}
                      onChange={updateOrganizationField}
                      placeholder="Contact number"
                    />
                  </label>

                  <label className="ngo-field ngo-field-wide">
                    Registered address, including city and state
                    <textarea
                      name="address"
                      required
                      rows={3}
                      maxLength={500}
                      value={organizationForm.address}
                      onChange={updateOrganizationField}
                      placeholder="Full registered address"
                    />
                  </label>

                  <label className="ngo-field ngo-field-wide">
                    About the NGO (optional)
                    <textarea
                      name="description"
                      rows={3}
                      maxLength={1500}
                      value={organizationForm.description}
                      onChange={updateOrganizationField}
                      placeholder="Briefly describe your organization and its work"
                    />
                  </label>

                  <div className="ngo-field-wide ngo-form-actions">
                    <button
                      className="ngo-primary-button"
                      type="submit"
                      disabled={busy === 'organization'}
                    >
                      {busy === 'organization' ? 'Creating organization…' : 'Create NGO organization'}
                    </button>

                    {organizations.length > 0 && (
                      <button
                        className="ngo-secondary-button"
                        type="button"
                        onClick={() => setShowCreateForm(false)}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              ) : (
                <button
                  className="ngo-secondary-button"
                  type="button"
                  onClick={() => setShowCreateForm(true)}
                >
                  Register another NGO organization
                </button>
              )}
            </>
          )}
        </section>

        <section className="ngo-card">
          <div className="ngo-card-heading">
            <div className="ngo-step-icon"><FileUp size={20} /></div>
            <div>
              <h2>2. Submit verification document</h2>
              <p>Documents are stored in a private Supabase bucket.</p>
            </div>
          </div>

          {!selectedOrganization ? (
            <p className="ngo-muted">
              Create an NGO organization first. The document submission form
              will become available afterwards.
            </p>
          ) : (
            <>
              <div className={`ngo-status-banner ${currentStatus}`}>
                <ShieldCheck size={18} />
                <span>
                  <strong>Verification: {currentStatus.replaceAll('_', ' ')}</strong>
                  {latestVerification?.reviewer_notes && (
                    <small>Administrator note: {latestVerification.reviewer_notes}</small>
                  )}
                  {currentStatus === 'pending' && (
                    <small>Your documents are waiting for administrator review.</small>
                  )}
                  {currentStatus === 'approved' && (
                    <small>
                      Your NGO has been approved. Refresh account access if the
                      dashboard still shows your previous role.
                    </small>
                  )}
                  {currentStatus === 'rejected' && (
                    <small>You may submit an updated document for another review.</small>
                  )}
                </span>
              </div>

              {canSubmitDocument ? (
                <form className="ngo-form-grid" onSubmit={submitVerification}>
                  <label className="ngo-field">
                    Document type
                    <select
                      value={documentType}
                      onChange={(event) => setDocumentType(event.target.value)}
                    >
                      <option value="registration_certificate">NGO registration certificate</option>
                      <option value="12A_certificate">12A certificate</option>
                      <option value="80G_certificate">80G certificate</option>
                      <option value="other">Other supporting document</option>
                    </select>
                  </label>

                  <label className="ngo-field ngo-field-wide">
                    Choose document (PDF, JPG or PNG; maximum 10 MB)
                    <input
                      id="ngo-verification-file"
                      type="file"
                      accept="application/pdf,image/jpeg,image/png"
                      required
                      onChange={(event) => setDocumentFile(event.target.files?.[0] || null)}
                    />
                  </label>

                  <div className="ngo-field-wide ngo-form-actions">
                    <button
                      className="ngo-primary-button"
                      type="submit"
                      disabled={busy === 'verification' || !documentFile}
                    >
                      {busy === 'verification'
                        ? 'Submitting document…'
                        : 'Submit for administrator verification'}
                    </button>
                  </div>
                </form>
              ) : (
                <p className="ngo-muted">
                  {currentStatus === 'pending'
                    ? 'No further action is needed while the application is pending.'
                    : currentStatus === 'approved'
                      ? 'This organization is verified.'
                      : 'Document submission is available to the organization owner.'}
                </p>
              )}
            </>
          )}
        </section>

        <section className="ngo-card ngo-next-step-card">
          <div className="ngo-step-icon"><CheckCircle2 size={20} /></div>
          <div className="ngo-next-step-copy">
            <h2>3. Administrator review</h2>
            <p>
              An administrator will inspect your submitted document and approve
              or reject the application. Your account keeps its current role
              until approval is recorded.
            </p>
          </div>

          <button
            className="ngo-secondary-button"
            type="button"
            onClick={refreshApplications}
            disabled={busy === 'refresh'}
          >
            <RefreshCw size={15} /> Refresh application
          </button>

          <button
            className="ngo-secondary-button"
            type="button"
            onClick={refreshAccountAccess}
            disabled={busy === 'profile'}
          >
            Refresh account access
          </button>
        </section>

        <p className="ngo-privacy-note">
          Do not upload passwords, personal identity documents unrelated to the
          NGO, or documents you are not authorized to share. Only the
          organization members and authorized administrators can access
          verification files.
        </p>
      </section>
    </main>
  )
}
