import { useState } from 'react'
import { Link } from 'react-router-dom'
import AuthLayout from '../components/AuthLayout'
import { supabase } from '../lib/supabase'

const accountTypes = [
  { value: 'donor', label: 'Food donor', detail: 'Share surplus food with verified community organizations.' },
  { value: 'ngo', label: 'NGO / community organization', detail: 'Register your organization and submit documents for administrator verification.' },
  { value: 'volunteer', label: 'Volunteer', detail: 'Apply to help collect and deliver food. An administrator must approve your application first.' },
]

export default function Register() {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [accountType, setAccountType] = useState('donor')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!supabase) {
      setError('Supabase is not configured. Check your .env.local file and restart the development server.')
      return
    }
    setBusy(true)
    try {
      const { error: authError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: name.trim(),
            // This is a request only. The database trigger never assigns this role.
            requested_account_type: accountType,
          },
          emailRedirectTo: `${window.location.origin}/login`,
        },
      })
      if (authError) {
        setError(authError.message)
        return
      }
      setSuccess(true)
    } catch (err) {
      console.error('Registration request failed:', err)
      if (err instanceof TypeError || err.message?.toLowerCase().includes('fetch')) {
        setError('Could not connect to Supabase. Check your project URL, internet connection and Supabase project status.')
      } else {
        setError(err.message || 'Something went wrong while creating your account.')
      }
    } finally {
      setBusy(false)
    }
  }

  const selectedType = accountTypes.find((item) => item.value === accountType)

  return (
    <AuthLayout title="Create your account" subtitle="Join the community turning surplus into support.">
      {success ? (
        <div className="success-panel">
          <h3>Account request successful</h3>
          <p>Your registration request was accepted for {email.trim()}. If email confirmation is enabled in Supabase, verify your email before signing in.</p>
          {accountType === 'volunteer' && <p>Your account starts with donor-level permissions. An administrator must approve your volunteer application before volunteer tools become available.</p>}
          {accountType === 'ngo' && <p>Your account starts with basic permissions. Sign in and complete NGO organization registration and document verification; administrator approval is required before NGO access is granted.</p>}
          <Link to="/login">Return to sign in</Link>
        </div>
      ) : (
        <form className="auth-form" onSubmit={submit}>
          <label>Full name
            <input required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
          </label>
          <label>Account type
            <select required value={accountType} onChange={(e) => setAccountType(e.target.value)}>
              {accountTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
            </select>
          </label>
          <p className="helper-text">{selectedType?.detail}</p>
          <label>Email address
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </label>
          <label>Password
            <input type="password" minLength={8} required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" />
          </label>
          <p className="helper-text">Administrator accounts can only be provisioned through a trusted administrator workflow. Choosing an account type does not grant privileged access.</p>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
        </form>
      )}
      <p className="auth-switch">Already have an account? <Link to="/login">Sign in</Link></p>
    </AuthLayout>
  )
}
