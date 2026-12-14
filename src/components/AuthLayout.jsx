import { Link } from 'react-router-dom'
import { Leaf } from 'lucide-react'
import heroImage from '../assets/hero.png'

export default function AuthLayout({
  title,
  subtitle,
  children,
}) {
  return (
    <main className="auth-shell">
      <section className="auth-panel">
        <div className="auth-panel-inner">
          <Link className="brand" to="/">
            <span className="brand-mark">
              <Leaf size={22} />
            </span>
            <span>MealMitra</span>
          </Link>

          <div className="auth-heading">
            <p className="eyebrow">EVERY MEAL MATTERS</p>
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>

          {children}

          <p className="auth-foot">
            By continuing, you agree to use MealMitra
            responsibly and follow food-safety requirements.
          </p>
        </div>
      </section>

      <aside
        className="auth-aside"
        style={{
          '--auth-hero-image': `url("${heroImage}")`,
        }}
      >
        <div className="auth-aside-content">
          <span className="aside-kicker">
            GOOD FOOD. BETTER FUTURES.
          </span>

          <h2>
            Rescue food.
            <br />
            <em>Restore hope.</em>
          </h2>

          <p>
            Bring communities together to make sure
            good food reaches the people who need it.
          </p>

          <div className="aside-decoration">
            <span />
            <span />
            <span />
          </div>

          <div className="aside-caption">
            <Leaf size={17} />
            <span>Less waste. More nourishment.</span>
          </div>
        </div>
      </aside>
    </main>
  )
}