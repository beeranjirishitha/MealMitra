import { Leaf, Heart } from 'lucide-react'

// Calculate the year outside the component
const CURRENT_YEAR = new Date().getFullYear()

export default function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-grid">

        <div>
          <a href="/" className="logo footer-logo">
            <Leaf size={23} />
            Meal<span>Mitra</span>
          </a>

          <p>
            Connecting surplus food with people who need it.
            Together, we can make every meal matter.
          </p>

          <div className="social-links">
            <a
              href="https://instagram.com/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Instagram
            </a>

            <a
              href="https://facebook.com/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Facebook
            </a>
          </div>
        </div>

        <div>
          <h4>Explore</h4>
          <a href="#about">About Us</a>
          <a href="#how-it-works">How It Works</a>
          <a href="#donations">Food Donations</a>
          <a href="#impact">Our Impact</a>
        </div>

        <div>
          <h4>Get Involved</h4>
          <a href="/register">Become a Donor</a>
          <a href="/register">Join as NGO</a>
          <a href="mailto:hello@mealmitra.org">Contact Us</a>
        </div>

      </div>

      <div className="container footer-bottom">
        <p>
          © {CURRENT_YEAR} MealMitra.
          All rights reserved.
        </p>

        <p>
          Made with <Heart size={15} fill="currentColor" />
          {' '}for a better tomorrow.
        </p>
      </div>
    </footer>
  )
}