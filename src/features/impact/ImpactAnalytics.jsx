import { useCallback, useEffect, useState } from 'react'
import { ChartNoAxesCombined, RefreshCw } from 'lucide-react'
import { supabase } from '../../lib/supabase'

export default function ImpactAnalytics() {
  const [rows, setRows] = useState([])
  const [auditRows, setAuditRows] = useState([])
  const [factor, setFactor] = useState('2.5')
  const [factorSource, setFactorSource] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    const [analytics, config, audit] = await Promise.all([
      supabase.rpc('get_admin_impact_analytics'),
      supabase.from('impact_calculation_config').select('co2e_kg_per_kg,factor_source').eq('id', true).maybeSingle(),
      supabase.from('impact_calculation_audit').select('id,claim_id,calculation_method,source_meals,source_weight_kg,co2e_factor,calculated_co2e_kg,created_at').order('created_at', { ascending: false }).limit(25),
    ])
    if (analytics.error || config.error || audit.error) {
      setError(analytics.error?.message || config.error?.message || audit.error?.message)
      return
    }
    setRows(analytics.data || [])
    setAuditRows(audit.data || [])
    if (config.data) {
      setFactor(String(config.data.co2e_kg_per_kg))
      setFactorSource(config.data.factor_source || '')
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  function exportAnalytics() {
    const header = ['month_start','delivered_donations','estimated_meals','measured_food_weight_kg','estimated_co2e_kg']
    const lines = [header.join(','), ...rows.map((row) => header.map((key) => {
      const value = row[key] ?? ''
      return `"${String(value).replaceAll('"', '""')}"`
    }).join(','))]
    const blob = new Blob([lines.join('\\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `mealmitra-impact-${new Date().toISOString().slice(0, 10)}.csv`.replaceAll(' ', '')
    document.body.appendChild(anchor); anchor.click(); anchor.remove()
    URL.revokeObjectURL(url)
  }

  async function saveFactor(event) {
    event.preventDefault()
    const value = Number(factor)
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      setError('Enter a CO₂e factor between 0 and 100 kg per kg of food.')
      return
    }
    setBusy(true); setError(''); setMessage('')
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const { error: updateError } = await supabase.from('impact_calculation_config').update({
        co2e_kg_per_kg: value,
        factor_source: factorSource.trim(),
        updated_by: user?.id || null,
        updated_at: new Date().toISOString(),
      }).eq('id', true)
      if (updateError) throw updateError
      setMessage('Impact factor updated. New delivery records will use this factor; historical records are unchanged.')
      await load()
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  return <section className="mm-panel">
    <div className="mm-panel-heading"><div><h2>Auditable impact analytics</h2><p>Aggregated only from deliveries completed through the QR workflow.</p></div><div className="mm-panel-actions"><button className="mm-secondary" type="button" onClick={exportAnalytics} disabled={!rows.length}>Export CSV</button><button className="mm-icon-button" type="button" onClick={load} aria-label="Refresh impact analytics"><RefreshCw size={16}/></button></div></div>
    {error && <div className="mm-alert error">{error}</div>}{message && <div className="mm-alert success">{message}</div>}
    {rows.length ? <div className="mm-table-wrap"><table className="mm-table"><thead><tr><th>Month</th><th>Delivered</th><th>Est. meals</th><th>Weight recorded (kg)</th><th>Est. CO₂e (kg)</th></tr></thead><tbody>{rows.map((row) => <tr key={row.month_start}><td>{new Date(`${row.month_start}T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</td><td>{row.delivered_donations}</td><td>{row.estimated_meals}</td><td>{Number(row.measured_food_weight_kg || 0).toFixed(2)}</td><td>{Number(row.estimated_co2e_kg || 0).toFixed(2)}</td></tr>)}</tbody></table></div> : <p className="mm-muted">No completed deliveries have generated impact records yet.</p>}
    <div className="mm-section-title"><div><h3>Impact calculation audit</h3><p>Source values and factor retained for each automatically recorded delivery.</p></div></div>
    {auditRows.length ? <div className="mm-table-wrap"><table className="mm-table"><thead><tr><th>Recorded</th><th>Claim</th><th>Meals input</th><th>Weight input (kg)</th><th>Factor</th><th>CO₂e estimate (kg)</th></tr></thead><tbody>{auditRows.map((item) => <tr key={item.id}><td>{new Date(item.created_at).toLocaleDateString()}</td><td>{item.claim_id.slice(0, 8)}</td><td>{item.source_meals}</td><td>{Number(item.source_weight_kg).toFixed(2)}</td><td>{Number(item.co2e_factor).toFixed(4)}</td><td>{Number(item.calculated_co2e_kg).toFixed(2)}</td></tr>)}</tbody></table></div> : <p className="mm-muted">No automated impact calculations have been recorded yet.</p>}
    <form className="mm-form-grid" onSubmit={saveFactor}>
      <div className="mm-span-2"><h3>CO₂e estimation factor</h3><p className="mm-muted">This factor is an estimate, not a measured emissions result. Document the methodology and source before relying on public comparisons.</p></div>
      <label className="mm-field">kg CO₂e per kg food<input type="number" min="0" max="100" step="0.0001" value={factor} onChange={(e) => setFactor(e.target.value)}/></label>
      <label className="mm-field">Methodology / source note<input value={factorSource} onChange={(e) => setFactorSource(e.target.value)} required/></label>
      <div className="mm-span-2"><button className="mm-primary" disabled={busy}>Save factor</button></div>
    </form>
    <p className="mm-muted"><ChartNoAxesCombined size={14}/> Factor changes apply to future delivery records only. Existing records retain the factor used at calculation time.</p>
  </section>
}
