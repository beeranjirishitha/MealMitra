import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Activity, Bell, Building2, ChartNoAxesCombined, CheckCircle2, ChevronDown, CircleHelp, Clock3, HeartHandshake, Home, Leaf, LogOut, Menu, Package, PackageCheck, Plus, RefreshCw, ShieldCheck, Truck, Users, X } from 'lucide-react'
import { useAuth } from '../auth/useAuth'
import { supabase } from '../lib/supabase'
import { AdminManagementPanel, DonorClaimsPanel, NgoReservationsPanel } from '../features/workflows/WorkflowPanels'
import MatchingWorkspace from '../features/matching/MatchingWorkspace'
import DeliveryQrIssuer from '../features/workflows/DeliveryQrIssuer'
import VolunteerCoordination from '../features/volunteers/VolunteerCoordination'
import OrganizationMatchingSettings from '../features/organizations/OrganizationMatchingSettings'
import DonationTimeline from '../features/timeline/DonationTimeline'
import AccountRequestStatus from '../features/organizations/AccountRequestStatus'
import SafetyAndReports from '../features/safety/SafetyAndReports'
import ImpactAnalytics from '../features/impact/ImpactAnalytics'
import RecurringDonationSchedules from '../features/donations/RecurringDonationSchedules'
import NotificationPreferences from '../features/notifications/NotificationPreferences'
import ThemeToggle from '../components/ThemeToggle'
import AdminAuditLogViewer from '../features/admin/AdminAuditLogViewer'
import '../features/matching/phase5-6.css'

const roleNames={donor:'Donor',ngo:'NGO partner',volunteer:'Volunteer',administrator:'Administrator'}
const statusLabel=(x='')=>x.replaceAll('_',' ')

function Metric({icon:Icon,label,value,detail}){return <article className="mm-metric"><span className="mm-metric-icon"><Icon size={19}/></span><div><span>{label}</span><strong>{value??'—'}</strong><small>{detail}</small></div></article>}
function Empty({title,detail}){return <div className="mm-empty compact"><Package size={25}/><strong>{title}</strong><p>{detail}</p></div>}

async function fetchDashboardSnapshot(userId, role) {
  const notificationResult = await supabase
    .from('notifications')
    .select('id,title,body,read_at,created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(8)

  if (notificationResult.error) throw notificationResult.error

  let data = {}
  let verificationRows = []

  if (role === 'donor') {
    const result = await supabase
      .from('food_donations')
      .select('id,title,status,workflow_status,created_at,available_until,estimated_servings')
      .eq('donor_user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100)
    if (result.error) throw result.error

    const rows = result.data || []
    data = {
      rows,
      total: rows.length,
      active: rows.filter((item) => ['available', 'reserved', 'accepted', 'volunteer_assigned', 'picked_up', 'delivered'].includes(item.workflow_status || item.status)).length,
      completed: rows.filter((item) => (item.workflow_status || item.status) === 'completed' || item.status === 'delivered').length,
      pending: rows.filter((item) => ['reserved', 'accepted', 'volunteer_assigned'].includes(item.workflow_status)).length,
      servings: rows.reduce((total, item) => total + (item.estimated_servings || 0), 0),
    }
  } else if (role === 'ngo') {
    const [memberships, claimsResult] = await Promise.all([
      supabase.from('organization_members').select('organization_id,organizations!inner(id,name,verification_status)').eq('user_id', userId).eq('organizations.type', 'ngo'),
      supabase.from('donation_claims').select('id,status,requested_at,donation_id,food_donations(title,workflow_status,available_until)').eq('ngo_user_id', userId).order('requested_at', { ascending: false }).limit(100),
    ])
    if (memberships.error) throw memberships.error
    if (claimsResult.error) throw claimsResult.error

    const claims = claimsResult.data || []
    const orgs = (memberships.data || []).map((item) => item.organizations).filter(Boolean)
    data = {
      orgs,
      claims,
      active: claims.filter((item) => ['pending', 'approved'].includes(item.status)).length,
      completed: claims.filter((item) => item.status === 'fulfilled').length,
      pending: claims.filter((item) => item.status === 'pending').length,
    }
  } else if (role === 'volunteer') {
    const volunteerResult = await supabase.from('volunteers').select('id').eq('user_id', userId).maybeSingle()
    if (volunteerResult.error) throw volunteerResult.error

    let assignments = []
    if (volunteerResult.data) {
      const assignmentResult = await supabase
        .from('delivery_assignments')
        .select('id,status,pickup_at,delivered_at,claim_id,donation_claims(donation_id,food_donations(title,pickup_address,available_until))')
        .eq('volunteer_id', volunteerResult.data.id)
        .order('created_at', { ascending: false })
        .limit(100)
      if (assignmentResult.error) throw assignmentResult.error
      assignments = assignmentResult.data || []
    }

    data = {
      assignments,
      available: assignments.filter((item) => item.status === 'assigned').length,
      active: assignments.filter((item) => ['accepted', 'picked_up'].includes(item.status)).length,
      completed: assignments.filter((item) => item.status === 'delivered').length,
    }
  } else if (role === 'administrator') {
    const count = async (table, query) => {
      let request = supabase.from(table).select('*', { count: 'exact', head: true })
      if (query) request = query(request)
      const result = await request
      if (result.error) throw result.error
      return result.count || 0
    }

    const [users, donors, ngos, verified, pending, donations, active, completed, rowsResult, queueResult] = await Promise.all([
      count('profiles'),
      count('profiles', (query) => query.eq('role', 'donor')),
      count('organizations', (query) => query.eq('type', 'ngo')),
      count('organizations', (query) => query.eq('type', 'ngo').eq('verification_status', 'approved')),
      count('ngo_verifications', (query) => query.eq('status', 'pending')),
      count('food_donations'),
      count('food_donations', (query) => query.in('workflow_status', ['available', 'reserved', 'accepted', 'volunteer_assigned', 'picked_up', 'delivered'])),
      count('food_donations', (query) => query.eq('workflow_status', 'completed')),
      supabase.from('food_donations').select('created_at,workflow_status').order('created_at', { ascending: false }).limit(1000),
      supabase.from('ngo_verifications').select('id,organization_id,document_type,document_path,submitted_at,organizations(name)').eq('status', 'pending').order('submitted_at', { ascending: true }).limit(25),
    ])
    if (rowsResult.error) throw rowsResult.error
    if (queueResult.error) throw queueResult.error

    verificationRows = queueResult.data || []
    data = { users, donors, ngos, verified, pending, donations, active, completed, rows: rowsResult.data || [] }
  }

  return { notifications: notificationResult.data || [], data, verificationRows }
}

export default function Dashboard(){
 const {user,profile,signOut,loading}=useAuth();const navigate=useNavigate();const location=useLocation()
 const [data,setData]=useState({});const [busy,setBusy]=useState(true);const [error,setError]=useState('');const [notifications,setNotifications]=useState([]);const [verificationRows,setVerificationRows]=useState([]);const [reviewingId,setReviewingId]=useState('');const [noticeOpen,setNoticeOpen]=useState(false);const [profileOpen,setProfileOpen]=useState(false);const [mobileOpen,setMobileOpen]=useState(false)
 const role = profile?.role ?? 'unknown';const name=profile?.full_name?.trim()||user?.email?.split('@')[0]||'there';
 async function load() {
   if (!user?.id || !supabase) return
   setBusy(true)
   setError('')
   try {
     const snapshot = await fetchDashboardSnapshot(user.id, role)
     setNotifications(snapshot.notifications)
     setData(snapshot.data)
     setVerificationRows(snapshot.verificationRows)
   } catch (e) {
     setError(e.message)
   } finally {
     setBusy(false)
   }
 }

 useEffect(() => {
   if (loading || !user?.id) return undefined

   let cancelled = false

   async function loadInitialDashboard() {
     try {
       const snapshot = await fetchDashboardSnapshot(user.id, role)
       if (cancelled) return
       setNotifications(snapshot.notifications)
       setData(snapshot.data)
       setVerificationRows(snapshot.verificationRows)
     } catch (e) {
       if (!cancelled) setError(e.message)
     } finally {
       if (!cancelled) setBusy(false)
     }
   }

   void loadInitialDashboard()
   return () => {
     cancelled = true
   }
 }, [loading, user?.id, role])

 useEffect(() => {
   if (!user?.id || !supabase) return undefined
   const channel = supabase.channel(`mealmitra-notifications-${user.id}`)
     .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, (payload) => {
       if (payload.eventType === 'INSERT') {
         setNotifications((current) => [payload.new, ...current.filter((item) => item.id !== payload.new.id)].slice(0, 20))
       } else if (payload.eventType === 'UPDATE') {
         setNotifications((current) => current.map((item) => item.id === payload.new.id ? { ...item, ...payload.new } : item))
       }
     })
     .subscribe()
   return () => { void supabase.removeChannel(channel) }
 }, [user?.id])

 function refreshDashboard() {
   void load()
 }
 async function logout(){await signOut();navigate('/login')}
 async function markRead(id){const {error:e}=await supabase.from('notifications').update({read_at:new Date().toISOString()}).eq('id',id);if(!e)setNotifications(old=>old.map(n=>n.id===id?{...n,read_at:new Date().toISOString()}:n))}
 async function reviewVerification(id,approve){const notes=window.prompt(approve?'Optional approval note:':'Reason for rejection:','');if(notes===null)return;setReviewingId(id);setError('');try{const {error:e}=await supabase.rpc('review_ngo_verification',{p_verification_id:id,p_approve:approve,p_notes:notes||null});if(e)throw e;await load()}catch(e){setError(e.message)}finally{setReviewingId('')}}
 async function openVerificationDocument(path){const previewWindow=window.open('about:blank','_blank');try{const {data,error:e}=await supabase.storage.from('ngo-verification-documents').createSignedUrl(path,60);if(e)throw e;if(!data?.signedUrl)throw new Error('Could not create a secure document link.');if(previewWindow)previewWindow.location.href=data.signedUrl;else setError('Your browser blocked the document preview popup. Allow popups for MealMitra and try again.')}catch(e){if(previewWindow)previewWindow.close();setError(e.message)}}
 const unread=notifications.filter(n=>!n.read_at).length
 const links=useMemo(()=>role==='donor'?[['Overview',Home,'/dashboard'],['My donations',Package,'/donations'],['Create donation',Plus,'/donations?create=1'],['Register an NGO',Building2,'/ngo-registration']]:role==='ngo'?[['Overview',Home,'/dashboard'],['Food explorer',PackageCheck,'/food-explorer'],['Reservations',Clock3,'/dashboard#reservations']]:role==='volunteer'?[['Overview',Home,'/dashboard'],['Assignments',Truck,'/dashboard#assignments']]:[['Overview',Home,'/dashboard'],['Users & organizations',Users,'/dashboard#users'],['NGO verifications',ShieldCheck,'/dashboard#verifications']], [role])
 const title=role==='donor'?'Your donation impact':role==='ngo'?'Your organization impact':role==='volunteer'?'Your delivery activity':'Platform overview'
 const monthBars=useMemo(()=>{const months=Array.from({length:6},(_,i)=>{const d=new Date();d.setMonth(d.getMonth()-(5-i));return {key:`${d.getFullYear()}-${d.getMonth()}`,label:d.toLocaleString('en',{month:'short'}),count:0}});(data.rows||[]).forEach(r=>{const d=new Date(r.created_at);const k=`${d.getFullYear()}-${d.getMonth()}`;const m=months.find(x=>x.key===k);if(m)m.count++});const max=Math.max(1,...months.map(x=>x.count));return months.map(x=>({...x,height:Math.max(5,x.count/max*100)}))},[data.rows])
 return <div className="mm-shell">
  <aside className={`mm-sidebar ${mobileOpen?'open':''}`}><Link to="/" className="mm-brand"><span><Leaf size={21}/></span>MealMitra</Link><div className="mm-side-caption">WORKSPACE</div><nav>{links.map(([label,Icon,to])=><Link key={label} to={to} onClick={()=>setMobileOpen(false)} className={location.pathname===to.split('?')[0]?'active':''}><Icon size={18}/>{label}</Link>)}</nav><div className="mm-sidebar-bottom"><div className="mm-help"><CircleHelp size={17}/><span><strong>Need help?</strong><small>Visit support resources</small></span></div><button onClick={logout}><LogOut size={17}/> Sign out</button></div></aside>
  {mobileOpen&&<button className="mm-mobile-scrim" onClick={()=>setMobileOpen(false)} aria-label="Close menu"/>}
  <main className="mm-main"><header className="mm-topbar"><button className="mm-icon-button mm-menu-toggle" onClick={()=>setMobileOpen(!mobileOpen)} aria-label="Toggle navigation">{mobileOpen?<X size={19}/>:<Menu size={19}/>}</button><div className="mm-breadcrumb">Home <span>/</span> <strong>{roleNames[role]||'Dashboard'}</strong></div><div className="mm-top-actions"><ThemeToggle/><div className="mm-pop-wrap"><button className="mm-icon-button notification-button" onClick={()=>{setNoticeOpen(!noticeOpen);setProfileOpen(false)}} aria-label="Notifications"><Bell size={19}/>{unread>0&&<i>{unread}</i>}</button>{noticeOpen&&<div className="mm-popover"><div className="mm-pop-title"><strong>Notifications</strong><span>{unread} unread</span></div>{notifications.length?notifications.map(n=><button key={n.id} className={`mm-notice ${n.read_at?'read':''}`} onClick={()=>markRead(n.id)}><strong>{n.title}</strong><span>{n.body}</span><small>{new Date(n.created_at).toLocaleString()}</small></button>):<p className="mm-muted">You're all caught up.</p>}</div>}</div><div className="mm-pop-wrap"><button className="mm-user-button" onClick={()=>{setProfileOpen(!profileOpen);setNoticeOpen(false)}}><span className="mm-avatar">{name.slice(0,1).toUpperCase()}</span><span><strong>{name}</strong><small>{roleNames[role]}</small></span><ChevronDown size={15}/></button>{profileOpen&&<div className="mm-popover profile-pop"><strong>{name}</strong><small>{user?.email}</small><button onClick={logout}><LogOut size={15}/> Sign out</button></div>}</div></div></header>
  <div className="mm-content"><div className="mm-welcome"><div><p className="mm-eyebrow">{roleNames[role]?.toUpperCase()} DASHBOARD</p><h1>{title}</h1><p>Welcome back, {name.split(' ')[0]}. Here's what's happening today.</p></div><button className="mm-icon-button" onClick={refreshDashboard} aria-label="Refresh dashboard"><RefreshCw size={17}/></button></div>
  {error&&<div className="mm-alert error">{error}</div>}
  {busy?<div className="mm-metric-grid">{[1,2,3,4].map(i=><div className="mm-metric skeleton" key={i}/>)}</div>:<>
   {role==='donor'&&<AccountRequestStatus userId={user.id}/>}
   {role==='donor'&&<><div className="mm-metric-grid"><Metric icon={Package} label="Total donations" value={data.total} detail="All your listings"/><Metric icon={Activity} label="Active donations" value={data.active} detail="In the rescue workflow"/><Metric icon={CheckCircle2} label="Completed" value={data.completed} detail="Successfully delivered"/><Metric icon={Clock3} label="Pending pickup" value={data.pending} detail="Awaiting next step"/></div><div className="mm-content-grid"><section className="mm-panel"><div className="mm-panel-heading"><div><h2>Recent donations</h2><p>Your latest food listings</p></div><Link to="/donations">View all</Link></div>{data.rows?.length?<div className="mm-compact-list">{data.rows.slice(0,5).map(r=><div key={r.id}><span className="mm-list-icon"><Package size={17}/></span><span><strong>{r.title}</strong><small>{new Date(r.created_at).toLocaleDateString()}</small></span><em className={`mm-status ${r.workflow_status||r.status}`}>{statusLabel(r.workflow_status||r.status)}</em></div>)}</div>:<Empty title="No donations yet" detail="Create your first listing to start rescuing food."/>}</section><section className="mm-panel mm-impact-panel"><div className="mm-panel-heading"><div><h2>Community contribution</h2><p>Based on your recorded listings</p></div><HeartHandshake size={20}/></div><strong className="mm-big-number">{data.servings||0}</strong><span className="mm-muted">Estimated servings listed</span><Link className="mm-primary mm-full" to="/donations"><Plus size={17}/> Create a donation</Link></section></div></>}
   {role==='ngo'&&<><div className="mm-metric-grid"><Metric icon={Package} label="Active reservations" value={data.active} detail="Current claims"/><Metric icon={Clock3} label="Pending requests" value={data.pending} detail="Awaiting donor decision"/><Metric icon={CheckCircle2} label="Completed collections" value={data.completed} detail="Fulfilled claims"/><Metric icon={ShieldCheck} label="Verification" value={data.orgs?.some(o=>o.verification_status==='approved')?'Verified':'Pending'} detail="Organization status"/></div><section className="mm-panel"><div className="mm-panel-heading"><div><h2>Organization access</h2><p>Verified organizations linked to your account</p></div><Building2 size={20}/></div>{data.orgs?.length?<div className="mm-compact-list">{data.orgs.map(o=><div key={o.id}><span className="mm-list-icon"><Building2 size={17}/></span><span><strong>{o.name}</strong><small>NGO partner</small></span><em className={`mm-status ${o.verification_status}`}>{statusLabel(o.verification_status)}</em></div>)}</div>:<Empty title="No approved NGO organization" detail="An administrator must approve your NGO verification before you can reserve donations."/>}</section><section className="mm-panel" id="reservations"><div className="mm-panel-heading"><div><h2>Recent reservations</h2><p>Your food collection requests</p></div><Link to="/food-explorer">Explore food</Link></div>{data.claims?.length?<div className="mm-compact-list">{data.claims.slice(0,6).map(c=><div key={c.id}><span className="mm-list-icon"><PackageCheck size={17}/></span><span><strong>{c.food_donations?.title||'Food donation'}</strong><small>{new Date(c.requested_at).toLocaleDateString()}</small></span><em className={`mm-status ${c.status}`}>{statusLabel(c.status)}</em></div>)}</div>:<Empty title="No reservations yet" detail="Explore available donations from verified food donors."/>}</section></>}
   {role==='volunteer'&&<><div className="mm-metric-grid"><Metric icon={Truck} label="Available assignments" value={data.available} detail="Assigned to you"/><Metric icon={Activity} label="Active deliveries" value={data.active} detail="In progress"/><Metric icon={CheckCircle2} label="Completed deliveries" value={data.completed} detail="Successfully delivered"/><Metric icon={ChartNoAxesCombined} label="Contribution score" value={data.completed||0} detail="Completed delivery count"/></div><section className="mm-panel" id="assignments"><div className="mm-panel-heading"><div><h2>Your assignments</h2><p>Delivery tasks linked to your volunteer profile</p></div><Truck size={20}/></div>{data.assignments?.length?<div className="mm-compact-list">{data.assignments.map(a=><div key={a.id}><span className="mm-list-icon"><Truck size={17}/></span><span><strong>{a.donation_claims?.food_donations?.title||'Food collection'}</strong><small>{a.donation_claims?.food_donations?.pickup_address||'Pickup address restricted'}</small></span><em className={`mm-status ${a.status}`}>{statusLabel(a.status)}</em></div>)}</div>:<Empty title="No delivery assignments" detail="Your assignments will appear when an NGO or administrator assigns a collection."/>}</section></>}
   {role==='administrator'&&<><div className="mm-metric-grid"><Metric icon={Users} label="Total users" value={data.users} detail="Registered profiles"/><Metric icon={HeartHandshake} label="Donors" value={data.donors} detail="Donor accounts"/><Metric icon={Building2} label="NGOs" value={data.ngos} detail="Registered organizations"/><Metric icon={ShieldCheck} label="Verified NGOs" value={data.verified} detail={`${data.pending||0} pending reviews`}/><Metric icon={Package} label="Total donations" value={data.donations} detail="All listings"/><Metric icon={Activity} label="Active donations" value={data.active} detail="Open workflow"/><Metric icon={CheckCircle2} label="Completed donations" value={data.completed} detail="Completed workflow"/></div><section className="mm-panel"><div className="mm-panel-heading"><div><h2>Donation activity</h2><p>New donations by month · last six months</p></div><ChartNoAxesCombined size={20}/></div><div className="mm-bar-chart">{monthBars.map(m=><div key={m.key}><div className="mm-bar-track"><span style={{height:`${m.height}%`}} title={`${m.count} donations`}/></div><small>{m.label}</small><b>{m.count}</b></div>)}</div></section><section className="mm-panel" id="verifications"><div className="mm-panel-heading"><div><h2>NGO verification queue</h2><p>Pending applications requiring administrator review</p></div><ShieldCheck size={20}/></div>{verificationRows.length?<div className="mm-compact-list">{verificationRows.map(v=><div key={v.id}><span className="mm-list-icon"><ShieldCheck size={17}/></span><span><strong>{v.organizations?.name||'NGO verification'}</strong><small>{v.document_type} · {new Date(v.submitted_at).toLocaleDateString()}</small></span><button className="mm-text-button" onClick={()=>openVerificationDocument(v.document_path)}>View document</button><button className="mm-text-button" disabled={reviewingId===v.id} onClick={()=>reviewVerification(v.id,true)}>Approve</button><button className="mm-text-button danger" disabled={reviewingId===v.id} onClick={()=>reviewVerification(v.id,false)}>Reject</button></div>)}</div>:<Empty title="No pending applications" detail="There are no NGO verification requests awaiting review."/>}</section></>}
   {role==='donor'&&<><RecurringDonationSchedules userId={user.id}/><section className="mm-panel"><div className="mm-panel-heading"><div><h2>Register your NGO</h2><p>Have an NGO account? Create its organization profile and submit verification documents for administrator review.</p></div><Building2 size={20}/></div><Link className="mm-primary mm-full" to="/ngo-registration"><Building2 size={17}/> Start NGO registration</Link></section><DonorClaimsPanel userId={user.id}/><MatchingWorkspace role="donor" userId={user.id}/><DeliveryQrIssuer role="donor" userId={user.id}/></>}
   {role==='ngo'&&<><NgoReservationsPanel userId={user.id}/><OrganizationMatchingSettings userId={user.id}/><MatchingWorkspace role="ngo" userId={user.id}/><DeliveryQrIssuer role="ngo" userId={user.id}/></>}
   {role==='volunteer'&&<VolunteerCoordination userId={user.id}/>}
   {role==='administrator'&&<><AdminManagementPanel/><AdminAuditLogViewer/></>}
   <NotificationPreferences userId={user.id}/>
   <SafetyAndReports userId={user.id} role={role}/>
   {role==='administrator'&&<ImpactAnalytics/>}
   {['donor','ngo','volunteer'].includes(role)&&<DonationTimeline userId={user.id} role={role}/>}
  </>}
  <footer className="mm-footer"><span>MealMitra · Rescue Food. Connect Communities. Reduce Waste.</span><span>Dashboard data is loaded from your authorized Supabase records. · <Link to="/transparency">Public impact transparency</Link></span></footer>
  </div></main></div>
}
