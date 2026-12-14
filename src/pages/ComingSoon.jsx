import { Link } from 'react-router-dom'
import { Leaf, ArrowLeft } from 'lucide-react'

export default function ComingSoon() {
  return (
    <section className="not-found">
      <Leaf size={45} color="#188653" />
      <h1>This section is not available</h1>
      <p>The requested MealMitra feature or page is not currently available. You can return to the home page or view the public impact summary.</p>
      <br />
      <Link to="/" className="btn btn-primary"><ArrowLeft size={17} /> Back to Home</Link>
      {' '}<Link to="/transparency">Public impact</Link>
    </section>
  )
}
