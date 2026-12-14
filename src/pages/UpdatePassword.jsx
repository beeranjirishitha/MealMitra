import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AuthLayout from '../components/AuthLayout'
import { supabase } from '../lib/supabase'

export default function UpdatePassword() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const navigate = useNavigate()

  async function submit(e) {
    e.preventDefault()
    setError('')

    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }

    if (!supabase) {
      setError('Supabase is not configured.')
      return
    }

    setBusy(true)

    const { error: updateError } =
      await supabase.auth.updateUser({ password })

    setBusy(false)

    if (updateError) {
      setError(updateError.message)
      return
    }

    setDone(true)
    setTimeout(() => navigate('/dashboard'), 1200)
  }

  return (
    <AuthLayout
      title="Choose a new password"
      subtitle="Use at least 8 characters for your new password."
    >
      {done ? (
        <div className="success-panel">
          <h3>Password updated</h3>
          <p>Your password has been changed.</p>
          <Link to="/dashboard">Continue</Link>
        </div>
      ) : (
        <form className="auth-form" onSubmit={submit}>
          <label>
            New password
            <input
              type="password"
              minLength={8}
              required
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          </label>

          <label>
            Confirm new password
            <input
              type="password"
              minLength={8}
              required
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
            />
          </label>

          {error && (
            <p className="form-error">{error}</p>
          )}

          <button className="primary-button" disabled={busy}>
            {busy ? 'Updating…' : 'Update password'}
          </button>
        </form>
      )}
    </AuthLayout>
  )
}