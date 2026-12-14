import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ClipboardCheck, RefreshCw } from 'lucide-react'
import { supabase } from '../../lib/supabase'

export default function SafetyAndReports({ userId, role }) {
  const [donations, setDonations] = useState([])
  const [reports, setReports] = useState([])
  const [donationId, setDonationId] = useState('')
  const [temperature, setTemperature] = useState('')
  const [packagingOk, setPackagingOk] = useState(false)
  const [hygieneOk, setHygieneOk] = useState(false)
  const [safetyNotes, setSafetyNotes] = useState('')
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [reportType, setReportType] = useState('incident')
  const [adminStatus, setAdminStatus] = useState({})
  const [adminNotes, setAdminNotes] = useState({})
  const [storedAdminNotes, setStoredAdminNotes] = useState({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    if (!userId) return
    setError('')
    const tasks = [
      supabase.from('reports').select('id,subject,description,report_type,status,created_at').order('created_at', { ascending: false }).limit(30),
    ]
    if (role === 'donor') {
      tasks.push(supabase.from('food_donations').select('id,title,workflow_status').eq('donor_user_id', userId).order('created_at', { ascending: false }).limit(100))
    }
    if (role === 'administrator') {
      tasks.push(supabase.from('reports').select('id,subject,description,report_type,status,assigned_to,created_at,submitted_by').order('created_at', { ascending: false }).limit(100))
      tasks.push(supabase.from('report_admin_notes').select('report_id,admin_notes'))
    }
    const results = await Promise.all(tasks)
    if (results.some((result) => result.error)) {
      setError(results.find((result) => result.error)?.error.message || 'Unable to load safety and report data.')
      return
    }
    if (role === 'donor') {
      setReports(results[0].data || [])
      setDonations(results[1].data || [])
    } else if (role === 'administrator') {
      setReports(results[1].data || [])
      setStoredAdminNotes(Object.fromEntries((results[2].data || []).map((row) => [row.report_id, row.admin_notes])))
    } else {
      setReports(results[0].data || [])
    }
  }, [role, userId])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  async function submitSafety(event) {
    event.preventDefault()
    setBusy('safety'); setError(''); setMessage('')
    try {
      const { error: rpcError } = await supabase.rpc('submit_food_safety_check', {
        p_donation_id: donationId,
        p_temperature_c: temperature === '' ? null : Number(temperature),
        p_packaging_ok: packagingOk,
        p_hygiene_ok: hygieneOk,
        p_notes: safetyNotes.trim() || null,
      })
      if (rpcError) throw rpcError
      setMessage('Food safety check recorded. The result is a recorded checklist, not a substitute for local food-safety requirements.')
      setTemperature(''); setPackagingOk(false); setHygieneOk(false); setSafetyNotes('')
      await load()
    } catch (err) { setError(err.message) }
    finally { setBusy('') }
  }

  async function submitReport(event) {
    event.preventDefault()
    setBusy('report'); setError(''); setMessage('')
    try {
      const { error: insertError } = await supabase.from('reports').insert({
        submitted_by: userId,
        subject: subject.trim(),
        description: description.trim(),
        report_type: reportType,
      })
      if (insertError) throw insertError
      setSubject(''); setDescription('')
      setMessage('Your report has been submitted to the MealMitra administrators.')
      await load()
    } catch (err) { setError(err.message) }
    finally { setBusy('') }
  }

  async function updateReport(report) {
    const status = adminStatus[report.id] || report.status
    setBusy(report.id); setError(''); setMessage('')
    try {
      const { error: rpcError } = await supabase.rpc('admin_update_report', {
        p_report_id: report.id,
        p_status: status,
        p_assigned_to: null,
        p_admin_notes: adminNotes[report.id] ?? null,
      })
      if (rpcError) throw rpcError
      setMessage('Report updated and administrator action audited.')
      await load()
    } catch (err) { setError(err.message) }
    finally { setBusy('') }
  }

  return <>
    <section className="mm-panel">
      <div className="mm-panel-heading"><div><h2>Food safety procedures</h2><p>Review donor preparation, collection, transport, NGO handover and incident-response guidance.</p></div><ClipboardCheck size={20}/></div>
      <a className="mm-secondary" href="/food-safety-procedures.md" target="_blank" rel="noreferrer">Read documented food safety procedures</a>
    </section>

    <section className="mm-panel">
      <div className="mm-panel-heading"><div><h2>Food safety checklist</h2><p>Record packaging and hygiene observations for a donation. Temperature is recorded as supplied and is not automatically judged against a universal threshold.</p></div><ClipboardCheck size={20}/></div>
      {role === 'donor' ? donations.length ? <form className="mm-form-grid" onSubmit={submitSafety}>
        <label className="mm-field mm-span-2">Your donation<select required value={donationId} onChange={(e) => setDonationId(e.target.value)}><option value="">Select a donation</option>{donations.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.workflow_status || 'draft'}</option>)}</select></label>
        <label className="mm-field">Temperature (°C), optional<input type="number" step="0.1" value={temperature} onChange={(e) => setTemperature(e.target.value)} /></label>
        <label className="mm-field">Notes<input value={safetyNotes} onChange={(e) => setSafetyNotes(e.target.value)} placeholder="Storage, preparation or handling notes" /></label>
        <label className="mm-check"><input type="checkbox" checked={packagingOk} onChange={(e) => setPackagingOk(e.target.checked)} /> Packaging appears intact</label>
        <label className="mm-check"><input type="checkbox" checked={hygieneOk} onChange={(e) => setHygieneOk(e.target.checked)} /> Hygiene checklist completed</label>
        <div className="mm-span-2"><button className="mm-primary" disabled={!donationId || busy === 'safety'}>Record safety check</button></div>
      </form> : <p className="mm-muted">Create a donation before recording a food safety check.</p> : <p className="mm-muted">Food safety checklist submission is available to the donation owner. Administrators can review submitted reports and audit history.</p>}
    </section>

    <section className="mm-panel">
      <div className="mm-panel-heading"><div><h2>Report an incident or concern</h2><p>Send a food-safety concern, delivery issue or platform report to the administrator team.</p></div><AlertTriangle size={20}/></div>
      <form className="mm-form-grid" onSubmit={submitReport}>
        <label className="mm-field">Report type<select value={reportType} onChange={(e) => setReportType(e.target.value)}><option value="incident">Food or delivery incident</option><option value="safety">Food safety concern</option><option value="platform">Platform issue</option><option value="other">Other</option></select></label>
        <label className="mm-field">Subject<input required maxLength={160} value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
        <label className="mm-field mm-span-2">Details<textarea required rows={4} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <div className="mm-span-2"><button className="mm-primary" disabled={busy === 'report' || !subject.trim() || !description.trim()}>Submit report</button></div>
      </form>
    </section>

    <section className="mm-panel">
      <div className="mm-panel-heading"><div><h2>{role === 'administrator' ? 'Incident report queue' : 'Your submitted reports'}</h2><p>{role === 'administrator' ? 'Review, assign and resolve incoming reports. Each administrator update is recorded in the audit log.' : 'Track the status of concerns you have submitted.'}</p></div><button className="mm-icon-button" type="button" onClick={load} aria-label="Refresh reports"><RefreshCw size={16}/></button></div>
      {error && <div className="mm-alert error">{error}</div>}{message && <div className="mm-alert success">{message}</div>}
      {!reports.length ? <p className="mm-muted">No reports to display.</p> : <div className="mm-compact-list">{reports.map((report) => <article className="mm-report-row" key={report.id}>
        <div><strong>{report.subject}</strong><small>{report.report_type} · {new Date(report.created_at).toLocaleString()}</small><p>{report.description}</p></div>
        {role === 'administrator' ? <div className="mm-report-actions"><select value={adminStatus[report.id] || report.status} onChange={(e) => setAdminStatus((old) => ({ ...old, [report.id]: e.target.value }))}><option value="open">Open</option><option value="investigating">Investigating</option><option value="resolved">Resolved</option><option value="dismissed">Dismissed</option></select><input aria-label="Administrator notes" placeholder="Admin notes" value={adminNotes[report.id] ?? storedAdminNotes[report.id] ?? ''} onChange={(e) => setAdminNotes((old) => ({ ...old, [report.id]: e.target.value }))}/><button className="mm-secondary" disabled={busy === report.id} onClick={() => updateReport(report)}>Save review</button></div> : <span className={`mm-status ${report.status}`}>{report.status}</span>}
      </article>)}</div>}
    </section>
  </>
}
