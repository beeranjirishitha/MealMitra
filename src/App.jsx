import { lazy, Suspense } from 'react'
import { Link, Route, Routes } from 'react-router-dom'
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  HeartHandshake,
  Leaf,
  PackageCheck,
  Recycle,
  Truck,
  Users,
} from 'lucide-react'

import { AuthProvider } from './auth/AuthProvider'
import { useAuth } from './auth/useAuth'
import ProtectedRoute from './auth/ProtectedRoute'
import { isSupabaseConfigured } from './lib/supabase'

const Login = lazy(() => import('./pages/Login'))
const Register = lazy(() => import('./pages/Register'))
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'))
const UpdatePassword = lazy(() => import('./pages/UpdatePassword'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const DonationManager = lazy(() => import('./features/donations/DonationManager'))
const FoodExplorer = lazy(() => import('./features/explorer/FoodExplorer'))
const NGORegistration = lazy(() => import('./features/organizations/NGORegistration'))
const Unauthorized = lazy(() => import('./pages/Unauthorized'))
const PublicTransparency = lazy(() => import('./features/impact/PublicTransparency'))

function PageLoader() {
  return <div className="page-loader">Loading MealMitra...</div>
}

function Landing() {
  const { user } = useAuth()

  const getStartedLink = user ? '/dashboard' : '/register'

  const features = [
    {
      icon: PackageCheck,
      number: '01',
      title: 'Share surplus food',
      description:
        'Give good, excess food a second chance by connecting with people and organizations that can use it.',
    },
    {
      icon: Building2,
      number: '02',
      title: 'Connect communities',
      description:
        'Bring food donors, NGOs, community groups and volunteers together in one supportive network.',
    },
    {
      icon: HeartHandshake,
      number: '03',
      title: 'Make a difference',
      description:
        'Help more food reach people who need it while building a more thoughtful food ecosystem.',
    },
  ]

  const steps = [
    {
      icon: Users,
      number: '01',
      title: 'Join the community',
      description:
        'Create an account and become part of a network working to reduce food waste.',
    },
    {
      icon: Recycle,
      number: '02',
      title: 'Share and connect',
      description:
        'Food donors and community organizations can connect around surplus food.',
    },
    {
      icon: Truck,
      number: '03',
      title: 'Get food where it matters',
      description:
        'Coordinate the next steps so surplus food can reach the people who need it.',
    },
  ]

  return (
    <main className="landing">
      <nav className="landing-nav">
        <Link className="brand" to="/">
          <span className="brand-mark">
            <Leaf size={21} />
          </span>
          MealMitra
        </Link>

        <div className="landing-nav-links">
          <a href="#our-mission">Our mission</a>
          <a href="#what-we-do">What we do</a>
          <a href="#how-it-works">How it works</a>
          <Link to="/transparency">Impact transparency</Link>
        </div>

        <div className="landing-nav-actions">
          {user ? (
            <Link className="nav-cta" to="/dashboard">
              My dashboard <ArrowRight size={15} />
            </Link>
          ) : (
            <>
              <Link to="/login">Sign in</Link>
              <Link className="nav-cta" to="/register">
                Join MealMitra <ArrowRight size={15} />
              </Link>
            </>
          )}
        </div>
      </nav>

      <section className="landing-hero">
        <div className="landing-hero-content">
          <p className="eyebrow">
            GOOD FOOD DESERVES A GOOD DESTINATION
          </p>

          <h1>
            Less waste.
            <br />
            <em>More nourishment.</em>
          </h1>

          <p className="landing-description">
            MealMitra brings food donors, community organizations
            and volunteers together to help surplus food reach
            the people who need it.
          </p>

          <div className="hero-actions">
            <Link
              className="primary-button link-button"
              to={getStartedLink}
            >
              {user ? 'Go to dashboard' : 'Get started'}
              <ArrowRight size={17} />
            </Link>

            <a className="text-link" href="#how-it-works">
              Discover how it works ↗
            </a>
          </div>

          <div className="setup-note">
            {isSupabaseConfigured ? (
              <>
                <CheckCircle2 size={15} />
                Account services are configured
              </>
            ) : (
              <>
                <span>Backend setup required. Configure your Supabase
                  environment variables.</span>
              </>
            )}
          </div>
        </div>

        <div className="hero-visual" aria-hidden="true">
          <div className="hero-orbit" />
          <div className="hero-orbit orbit-two" />

          <div className="hero-leaf-circle">
            <Leaf size={88} strokeWidth={1.2} />
          </div>

          <div className="hero-floating-card floating-card-one">
            <span className="floating-icon">
              <HeartHandshake size={21} />
            </span>
            <span>
              <strong>Food with purpose</strong>
              <small>Sharing more, wasting less</small>
            </span>
          </div>

          <div className="hero-floating-card floating-card-two">
            <span className="floating-icon">
              <SproutIcon />
            </span>
            <span>
              <strong>Growing together</strong>
              <small>Stronger local communities</small>
            </span>
          </div>
        </div>
      </section>

      <section className="mission-strip" id="our-mission">
        <div>
          <span className="mission-label">WHY MEALMITRA EXISTS</span>
          <h2>
            A little less waste can mean a lot more hope.
          </h2>
        </div>

        <p>
          Good food should have the opportunity to do good.
          MealMitra aims to make it easier for people and
          organizations to work together, share resources and
          support their communities.
        </p>
      </section>

      <section className="landing-section" id="what-we-do">
        <div className="section-heading">
          <p className="eyebrow">ONE COMMUNITY, MANY POSSIBILITIES</p>
          <h2>
            Turning surplus into <em>support.</em>
          </h2>
          <p>
            A shared space for the people who want to make
            food redistribution easier and more meaningful.
          </p>
        </div>

        <div className="feature-grid">
          {features.map((feature) => {
            const Icon = feature.icon

            return (
              <article className="feature-card" key={feature.number}>
                <div className="feature-card-top">
                  <span className="feature-icon">
                    <Icon size={23} />
                  </span>
                  <span className="feature-number">
                    {feature.number}
                  </span>
                </div>

                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
                <span className="feature-bottom-line" />
              </article>
            )
          })}
        </div>
      </section>

      <section className="steps-section" id="how-it-works">
        <div className="section-heading">
          <p className="eyebrow">A SIMPLE SHARED PURPOSE</p>
          <h2>
            Small steps. <em>Real impact.</em>
          </h2>
          <p>
            The idea is simple: bring the right people together
            and make it easier for surplus food to find a purpose.
          </p>
        </div>

        <div className="steps-grid">
          {steps.map((step) => {
            const Icon = step.icon

            return (
              <article className="step-card" key={step.number}>
                <div className="step-card-heading">
                  <span>STEP {step.number}</span>
                  <Icon size={23} />
                </div>

                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </article>
            )
          })}
        </div>
      </section>

      <section className="landing-cta">
        <div>
          <p className="eyebrow">BE PART OF THE CHANGE</p>
          <h2>Good food.<br />Better futures.</h2>
          <p>
            Join a community that believes surplus food can
            become an opportunity to support someone else.
          </p>
        </div>

        <Link className="cta-button" to={getStartedLink}>
          {user ? 'Visit your dashboard' : 'Join MealMitra'}
          <ArrowRight size={17} />
        </Link>
      </section>

      <footer className="landing-footer">
        <Link className="brand" to="/">
          <span className="brand-mark">
            <Leaf size={18} />
          </span>
          MealMitra
        </Link>

        <p>Less waste. More nourishment. Stronger communities.</p>
        <span>© 2026 MealMitra</span>
      </footer>
    </main>
  )
}

function SproutIcon() {
  return <Leaf size={21} />
}

export default function App() {
  return (
    <AuthProvider>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/update-password" element={<UpdatePassword />} />
          <Route path="/unauthorized" element={<Unauthorized />} />
          <Route path="/transparency" element={<PublicTransparency />} />
          <Route path="/impact" element={<PublicTransparency />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/ngo-registration" element={<NGORegistration />} />
            <Route element={<ProtectedRoute allowedRoles={['donor']} />}><Route path="/donations" element={<DonationManager />} /></Route>
            <Route element={<ProtectedRoute allowedRoles={['ngo']} />}><Route path="/food-explorer" element={<FoodExplorer />} /></Route>
          </Route>

          <Route path="*" element={<Landing />} />
        </Routes>
      </Suspense>
    </AuthProvider>
  )
}