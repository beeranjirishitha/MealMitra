import {
  Navigate,
  Outlet,
  useLocation,
} from 'react-router-dom'

import { useAuth } from '../auth/useAuth'

export default function ProtectedRoute({ allowedRoles }) {
  const { user, profile, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <main className="center-state">
        Loading your account…
      </main>
    )
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location }}
      />
    )
  }

  if (
    allowedRoles &&
    !allowedRoles.includes(profile?.role)
  ) {
    return <Navigate to="/unauthorized" replace />
  }

  return <Outlet />
}