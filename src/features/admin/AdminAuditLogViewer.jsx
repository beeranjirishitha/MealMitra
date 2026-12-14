import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import { supabase } from '../../lib/supabase'

export default function AdminAuditLogViewer() {
  const [rows, setRows] = useState([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const fetchAuditRows = useCallback(async () => {
    const { data, error: resultError } = await supabase
      .from('admin_audit_logs')
      .select('id,admin_id,action,target_table,target_id,before_data,after_data,created_at')
      .order('created_at', { ascending: false }).limit(250)
    if (resultError) throw resultError
    return data || []
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setRows(await fetchAuditRows())
    } catch (err) {
      setError(err.message || 'Could not load administrator audit events.')
    } finally {
      setLoading(false)
    }
  }, [fetchAuditRows])

  useEffect(() => {
    let active = true
    fetchAuditRows()
      .then((data) => {
        if (active) setRows(data)
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load administrator audit events.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [fetchAuditRows])

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return rows
    return rows.filter((row) => [row.action, row.target_table, row.target_id, row.admin_id,
      JSON.stringify(row.before_data || {}), JSON.stringify(row.after_data || {})]
      .join(' ').toLowerCase().includes(term))
  }, [rows, query])

  return <section className="mm-panel">
    <div className="mm-panel-heading">
      <div><h2>Administrator audit log</h2><p>Recent privileged changes, including before/after values. Showing up to 250 newest records.</p></div>
      <button type="button" className="mm-icon-button" onClick={() => { void load() }} aria-label="Refresh audit log"><RefreshCw size={16}/></button>
    </div>
    <label className="mm-field"><span><Search size={14}/> Filter audit events</span>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Action, table, record ID or changed value"/>
    </label>
    {error && <div className="mm-alert error" role="alert">{error}</div>}
    {loading ? <p className="mm-muted">Loading audit records…</p> : visible.length ? <div className="mm-table-wrap">
      <table className="mm-table"><thead><tr><th>When</th><th>Action</th><th>Target</th><th>Administrator</th><th>Before / after</th></tr></thead>
        <tbody>{visible.map((row) => <tr key={row.id}>
          <td>{new Date(row.created_at).toLocaleString()}</td><td><strong>{row.action.replaceAll('_', ' ')}</strong></td>
          <td>{row.target_table}<small>{row.target_id || '—'}</small></td><td><small>{row.admin_id}</small></td>
          <td><details><summary>View change</summary><pre className="mm-audit-json">{JSON.stringify({ before: row.before_data, after: row.after_data }, null, 2)}</pre></details></td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="mm-muted">No audit events match this filter.</p>}
  </section>
}
