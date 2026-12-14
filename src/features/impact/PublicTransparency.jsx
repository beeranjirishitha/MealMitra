import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Leaf, PackageCheck, Scale, Users } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import '../matching/phase5-6.css'

function ImpactMetric({ icon: Icon, label, value, detail }) {
  return <article className="mm-metric"><span className="mm-metric-icon"><Icon size={19}/></span><div><span>{label}</span><strong>{value}</strong><small>{detail}</small></div></article>
}

export default function PublicTransparency() {
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    async function load() {
      if (!supabase) { setError('Impact data is temporarily unavailable.'); setLoading(false); return }
      const { data, error: rpcError } = await supabase.rpc('get_public_impact_summary')
      if (!active) return
      if (rpcError) setError(rpcError.message)
      else setSummary(Array.isArray(data) ? data[0] : data)
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [])

  const number = (value, digits = 0) => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: digits })

  return <main className="mm-content" style={{ maxWidth: 1100, margin: '0 auto', padding: 28 }}>
    <Link to="/" className="mm-text-button"><ArrowLeft size={16}/> Back to MealMitra</Link>
    <header className="mm-welcome"><div><p className="mm-eyebrow">PUBLIC TRANSPARENCY</p><h1>Our community impact</h1><p>Aggregated results from deliveries recorded as completed in MealMitra.</p></div><Leaf size={34}/></header>
    {loading ? <p>Loading verified delivery records…</p> : error ? <div className="mm-alert error">{error}</div> : <>
      <div className="mm-metric-grid">
        <ImpactMetric icon={PackageCheck} label="Delivered donations" value={number(summary?.delivered_donations)} detail="Completed delivery records"/>
        <ImpactMetric icon={Users} label="Estimated meals" value={number(summary?.estimated_meals)} detail="Based on donor-entered serving estimates"/>
        <ImpactMetric icon={Scale} label="Food weight recorded" value={`${number(summary?.measured_food_weight_kg, 2)} kg`} detail="Only donation items entered in kg are included"/>
        <ImpactMetric icon={Leaf} label="Estimated CO₂e avoided" value={`${number(summary?.estimated_co2e_kg, 2)} kg`} detail="Model estimate; not independently verified"/>
      </div>
      <section className="mm-panel"><h2>How these figures are calculated</h2><ul>
        <li>Only donations with a completed delivery workflow are included.</li>
        <li>Meal counts use the estimated servings entered by donors; they are not a count of people served.</li>
        <li>Food weight includes only donation item quantities explicitly recorded in kilograms. Other units are excluded rather than converted.</li>
        <li>CO₂e is an estimate using the platform's configurable factor. It is not an independently verified emissions measurement.</li>
      </ul><p className="mm-muted">Last updated: {summary?.last_updated ? new Date(summary.last_updated).toLocaleString() : 'No completed delivery records yet.'}</p></section>
    </>}
  </main>
}
