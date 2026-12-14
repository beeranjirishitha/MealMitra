import { Link } from 'react-router-dom'

export default function Unauthorized() {
  return (
    <main className="center-state">
      <h1>Access restricted</h1>
      <p>Your account does not currently have permission to view this page. Some account types require administrator approval before their tools become available.</p>
      <div className="auth-switch"><Link to="/dashboard">Return to dashboard</Link> · <Link to="/transparency">View public impact</Link></div>
    </main>
  )
}
