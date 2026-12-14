
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  Clock3,
  Grid2X2,
  List,
  MapPin,
  PackageCheck,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { supabase } from '../../lib/supabase'
import { reserveDonation } from '../../services/donations'
import MealMitraMap from '../../components/MealMitraMap'
import { calculateDistanceKm } from './distance'

const HOUR = 60 * 60 * 1000

function itemTotals(items = []) {
  return items.reduce((totals, item) => {
    const unit = String(item.unit || 'unit').trim()
    totals[unit] = (totals[unit] || 0) + Number(item.quantity || 0)
    return totals
  }, {})
}

function formatQuantity(value) {
  return Number(value).toLocaleString(undefined, {
    maximumFractionDigits: 2,
  })
}

function getTimestamp(value) {
  if (!value) return null
  const timestamp = new Date(value).getTime()
  return Number.isFinite(timestamp) ? timestamp : null
}

async function fetchExplorerData(userId) {
  const memberships = await supabase
    .from('organization_members')
    .select(`
      organization_id,
      organizations!inner(
        id,
        name,
        type,
        verification_status,
        is_active,
        collection_capacity,
        capacity_unit,
        latitude,
        longitude
      )
    `)
    .eq('user_id', userId)
    .eq('organizations.type', 'ngo')
    .eq('organizations.verification_status', 'approved')
    .eq('organizations.is_active', true)

  if (memberships.error) throw memberships.error

  const organizations = (memberships.data || [])
    .map((item) => item.organizations)
    .flat()
    .filter(Boolean)

  if (!organizations.length) {
    return { donations: [], organizations: [] }
  }

  const food = await supabase.rpc('list_available_donations')
  if (food.error) throw food.error

  const donations = food.data || []
  const paths = [
    ...new Set(donations.flatMap((donation) => donation.image_paths || [])),
  ]

  let signedByPath = {}

  if (paths.length) {
    const { data } = await supabase.storage
      .from('food-donation-images')
      .createSignedUrls(paths, 60 * 60)

    // Image signing is best-effort: a broken/missing image must not hide otherwise eligible food.
    signedByPath = Object.fromEntries(
      (data || [])
        .filter((item) => item.signedUrl)
        .map((item) => [item.path, item.signedUrl]),
    )
  }

  return {
    organizations,
    donations: donations.map((donation) => ({
      ...donation,
      image_urls: (donation.image_paths || [])
        .map((path) => signedByPath[path])
        .filter(Boolean),
    })),
  }
}

export default function FoodExplorer() {
  const { user } = useAuth()
  const userId = user?.id

  const [donations, setDonations] = useState([])
  const [organizations, setOrganizations] = useState([])
  const [organizationId, setOrganizationId] = useState('')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [diet, setDiet] = useState('all')
  const [maxDistance, setMaxDistance] = useState('all')
  const [minimumQuantity, setMinimumQuantity] = useState('')
  const [quantityUnit, setQuantityUnit] = useState('all')
  const [deadlineHours, setDeadlineHours] = useState('all')
  const [sortBy, setSortBy] = useState('nearest')
  const [view, setView] = useState('grid')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [quantities, setQuantities] = useState({})
  const [units, setUnits] = useState({})
  const [now, setNow] = useState(0)

  const reloadListings = useCallback(async (showLoader = true) => {
    if (!userId) return

    if (showLoader) setLoading(true)
    setError('')

    try {
      const result = await fetchExplorerData(userId)

      setDonations(result.donations)
      setOrganizations(result.organizations)

      setOrganizationId((current) =>
        result.organizations.some((org) => org.id === current)
          ? current
          : result.organizations[0]?.id || '',
      )
    } catch (e) {
      setError(e.message || 'Could not load food donations.')
    } finally {
      if (showLoader) setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    let cancelled = false

    async function load() {
      if (!userId) return

      try {
        const result = await fetchExplorerData(userId)

        if (cancelled) return

        setDonations(result.donations)
        setOrganizations(result.organizations)

        setOrganizationId((current) =>
          result.organizations.some((org) => org.id === current)
            ? current
            : result.organizations[0]?.id || '',
        )
      } catch (e) {
        if (!cancelled) {
          setError(e.message || 'Could not load food donations.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [userId])

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now())
    }, 30_000)

    return () => window.clearInterval(timer)
  }, [])

  const selectedOrganization = useMemo(
    () => organizations.find((org) => org.id === organizationId),
    [organizations, organizationId],
  )

  const visible = useMemo(() => {
    const result = donations
      .map((donation, index) => {
        const distanceKm = calculateDistanceKm(
          selectedOrganization?.latitude,
          selectedOrganization?.longitude,
          donation.pickup_latitude,
          donation.pickup_longitude,
        )

        return {
          donation,
          index,
          distanceKm,
          totals: itemTotals(donation.donation_items),
          deadline: getTimestamp(donation.available_until),
          expiry: getTimestamp(donation.best_before),
          urgent: [getTimestamp(donation.available_until), getTimestamp(donation.best_before)].filter((value) => value != null).some((value) => value - Date.now() <= 6 * HOUR),
        }
      })
      .filter(({ donation, distanceKm, totals, deadline }) => {
        const searchable = `
          ${donation.title || ''}
          ${donation.description || ''}
          ${(donation.donation_items || [])
            .map((item) => item.item_name)
            .join(' ')}
        `.toLowerCase()

        const meetsMinimum = !minimumQuantity ||
          (
            quantityUnit === 'all'
              ? Object.values(totals).some(
                  (value) => value >= Number(minimumQuantity),
                )
              : (totals[quantityUnit] || 0) >= Number(minimumQuantity)
          )

        return (
          (!search || searchable.includes(search.toLowerCase())) &&
          (
            category === 'all' ||
            donation.category === category ||
            (donation.donation_items || []).some(
              (item) => item.category === category,
            )
          ) &&
          (
            diet === 'all' ||
            donation.dietary_type === diet ||
            (donation.donation_items || []).some(
              (item) => item.dietary_type === diet,
            )
          ) &&
          (
            maxDistance === 'all' ||
            (distanceKm != null && distanceKm <= Number(maxDistance))
          ) &&
          meetsMinimum &&
          (
            deadlineHours === 'all' ||
            (
              now > 0 &&
              deadline != null &&
              deadline > now &&
              deadline - now <= Number(deadlineHours) * HOUR
            )
          )
        )
      })

    result.sort((a, b) => {
      if (sortBy === 'urgent') {
        if (a.urgent !== b.urgent) return Number(b.urgent) - Number(a.urgent)
        const aDeadline = Math.min(a.deadline ?? Infinity, a.expiry ?? Infinity)
        const bDeadline = Math.min(b.deadline ?? Infinity, b.expiry ?? Infinity)
        return aDeadline - bDeadline
      }

      if (sortBy === 'expiry') {
        if (a.expiry == null && b.expiry == null) {
          return a.index - b.index
        }
        if (a.expiry == null) return 1
        if (b.expiry == null) return -1
        return a.expiry - b.expiry
      }

      if (sortBy === 'deadline') {
        if (a.deadline == null && b.deadline == null) {
          return a.index - b.index
        }
        if (a.deadline == null) return 1
        if (b.deadline == null) return -1
        return a.deadline - b.deadline
      }

      if (sortBy === 'quantity') {
        const totalA = Object.values(a.totals).reduce((s, n) => s + n, 0)
        const totalB = Object.values(b.totals).reduce((s, n) => s + n, 0)
        return totalB - totalA
      }

      if (sortBy === 'newest') {
        const dateA = getTimestamp(
          a.donation.created_at || a.donation.available_from,
        ) ?? 0

        const dateB = getTimestamp(
          b.donation.created_at || b.donation.available_from,
        ) ?? 0

        return dateB - dateA
      }

      if (a.distanceKm == null && b.distanceKm == null) {
        return a.index - b.index
      }

      if (a.distanceKm == null) return 1
      if (b.distanceKm == null) return -1

      return a.distanceKm - b.distanceKm
    })

    return result
  }, [
    donations,
    search,
    category,
    diet,
    maxDistance,
    minimumQuantity,
    quantityUnit,
    deadlineHours,
    sortBy,
    selectedOrganization,
    now,
  ])

  async function reserve(donation) {
    if (!organizationId) {
      setError('Please select an approved NGO organization first.')
      return
    }

    const options = Object.keys(
      itemTotals(donation.donation_items || []),
    )

    const unit = units[donation.id] || options[0]

    const available = itemTotals(
      donation.donation_items || [],
    )[unit] || 0

    const quantity = Number(
      quantities[donation.id] || Math.min(1, available),
    )

    if (
      !unit ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      quantity > available
    ) {
      setError(
        `Enter a quantity greater than 0 and no more than ${formatQuantity(available)} ${unit || ''}.`,
      )
      return
    }

    setBusyId(donation.id)
    setError('')
    setNotice('')

    try {
      await reserveDonation(
        donation.id,
        organizationId,
        quantity,
        unit,
      )

      setNotice(
        `Reservation request submitted for “${donation.title}”.`,
      )

      await reloadListings(false)
    } catch (e) {
      setError(e.message || 'Reservation could not be submitted.')
    } finally {
      setBusyId('')
    }
  }

  function resetFilters() {
    setSearch('')
    setCategory('all')
    setDiet('all')
    setMaxDistance('all')
    setMinimumQuantity('')
    setQuantityUnit('all')
    setDeadlineHours('all')
    setSortBy('nearest')
  }

  const mapPoints = visible
    .filter(({ donation }) =>
      donation.pickup_latitude != null &&
      donation.pickup_longitude != null,
    )
    .map(({ donation, distanceKm }) => ({
      id: donation.id,
      latitude: donation.pickup_latitude,
      longitude: donation.pickup_longitude,
      label: donation.title,
      detail: distanceKm == null
        ? 'Approximate pickup area'
        : `${distanceKm.toFixed(1)} km from selected NGO`,
    }))

  return (
    <div className="mm-page-content">
      <div className="mm-page-heading">
        <div>
          <Link to="/dashboard" className="mm-back">
            <ArrowLeft size={16} /> Dashboard
          </Link>

          <p className="mm-eyebrow">VERIFIED NGO FOOD EXPLORER</p>
          <h1>Find food nearby</h1>
          <p>
            Discover available donations and filter by distance,
            quantity and collection deadline.
          </p>
        </div>

        <button
          className="mm-icon-button"
          onClick={() => void reloadListings()}
          aria-label="Refresh food listings"
          disabled={loading}
        >
          <RefreshCw size={17} />
        </button>
      </div>

      {notice && <div className="mm-alert success">{notice}</div>}
      {error && <div className="mm-alert error" role="alert">{error}</div>}

      {organizations.length === 0 && !loading && (
        <div className="mm-alert warning">
          Your account is not linked to an approved active NGO.
          Complete organization registration and administrator
          verification before reserving food.
        </div>
      )}

      <section
        className="mm-panel mm-explorer-filters"
        aria-label="Food donation filters"
      >
        <label className="mm-search">
          <Search size={17} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search food, item or description"
          />
        </label>

        <label className="mm-filter">
          <SlidersHorizontal size={16} />
          <select
            aria-label="Food category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="all">All categories</option>
            <option value="prepared_meals">Prepared meals</option>
            <option value="bakery">Bakery</option>
            <option value="fruits_vegetables">Fruits & vegetables</option>
            <option value="dairy">Dairy</option>
            <option value="packaged">Packaged</option>
            <option value="other">Other</option>
          </select>
        </label>

        <label className="mm-filter">
          <select
            aria-label="Dietary type"
            value={diet}
            onChange={(e) => setDiet(e.target.value)}
          >
            <option value="all">All dietary types</option>
            <option value="vegetarian">Vegetarian</option>
            <option value="non_vegetarian">Non-vegetarian</option>
            <option value="vegan">Vegan</option>
            <option value="unspecified">Unspecified</option>
          </select>
        </label>

        <label className="mm-filter">
          <select
            aria-label="Maximum distance"
            value={maxDistance}
            onChange={(e) => setMaxDistance(e.target.value)}
          >
            <option value="all">Any distance</option>
            <option value="5">Within 5 km</option>
            <option value="10">Within 10 km</option>
            <option value="25">Within 25 km</option>
            <option value="50">Within 50 km</option>
            <option value="100">Within 100 km</option>
          </select>
        </label>

        <label className="mm-filter">
          <select
            aria-label="Pickup deadline"
            value={deadlineHours}
            onChange={(e) => setDeadlineHours(e.target.value)}
          >
            <option value="all">Any pickup deadline</option>
            <option value="3">Within 3 hours</option>
            <option value="6">Within 6 hours</option>
            <option value="12">Within 12 hours</option>
            <option value="24">Within 24 hours</option>
            <option value="48">Within 48 hours</option>
          </select>
        </label>

        <label className="mm-filter">
          <select
            aria-label="Sort donations"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            <option value="nearest">Nearest first</option>
            <option value="urgent">Urgent first</option>
            <option value="expiry">Soonest expiry</option>
            <option value="deadline">Soonest pickup deadline</option>
            <option value="quantity">Largest quantity</option>
            <option value="newest">Recently listed</option>
          </select>
        </label>

        {organizations.length > 1 && (
          <label className="mm-filter">
            <select
              aria-label="Selected NGO organization"
              value={organizationId}
              onChange={(e) => setOrganizationId(e.target.value)}
            >
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="mm-explorer-quantity-filter">
          <label className="mm-field">
            Minimum quantity
            <input
              type="number"
              min="0"
              step="0.01"
              value={minimumQuantity}
              onChange={(e) => setMinimumQuantity(e.target.value)}
              placeholder="Any quantity"
            />
          </label>

          <label className="mm-field">
            Unit
            <select
              value={quantityUnit}
              onChange={(e) => setQuantityUnit(e.target.value)}
            >
              <option value="all">Any unit</option>
              {[
                ...new Set(
                  donations.flatMap((d) =>
                    (d.donation_items || [])
                      .map((item) => item.unit)
                      .filter(Boolean),
                  ),
                ),
              ].map((unit) => (
                <option key={unit} value={unit}>{unit}</option>
              ))}
            </select>
          </label>
        </div>

        <button
          className="mm-secondary mm-reset-filters"
          onClick={resetFilters}
        >
          Clear filters
        </button>
      </section>

      <div className="mm-explorer-toolbar">
        <div>
          <strong>
            {loading
              ? 'Loading donations…'
              : `${visible.length} donation${visible.length === 1 ? '' : 's'} found`}
          </strong>
          {selectedOrganization && <span> for {selectedOrganization.name}</span>}
        </div>

        <div
          className="mm-view-toggle"
          role="group"
          aria-label="Choose explorer view"
        >
          <button
            className={view === 'grid' ? 'active' : ''}
            onClick={() => setView('grid')}
            aria-pressed={view === 'grid'}
          >
            <Grid2X2 size={15} /> Cards
          </button>

          <button
            className={view === 'list' ? 'active' : ''}
            onClick={() => setView('list')}
            aria-pressed={view === 'list'}
          >
            <List size={15} /> List
          </button>

          <button
            className={view === 'map' ? 'active' : ''}
            onClick={() => setView('map')}
            aria-pressed={view === 'map'}
          >
            <MapPin size={15} /> Map
          </button>
        </div>
      </div>

      {selectedOrganization && (
        <p className="mm-food-detail">
          <MapPin size={15} />
          Distance is estimated from the selected organization's
          registered coordinates. Map pins show approximate pickup
          areas, not private street addresses.
        </p>
      )}

      {loading ? (
        <div className="mm-card-grid">
          {[1, 2, 3].map((i) => (
            <div className="mm-food-card skeleton" key={i} />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="mm-panel mm-empty">
          <PackageCheck size={32} />
          <h3>No matching food donations</h3>
          <p>
            Try clearing one or more filters. Only published donations
            inside their active collection window and meeting the
            server-side food-safety checks are listed.
          </p>
          <button className="mm-secondary" onClick={resetFilters}>
            Clear filters
          </button>
        </div>
      ) : view === 'map' ? (
        <div className="mm-panel">
          <MealMitraMap points={mapPoints} height={520} />
          <p className="mm-muted">
            {mapPoints.length} approximate pickup location(s).
            Donations without coordinates remain available in Cards
            or List view.
          </p>
        </div>
      ) : (
        <div className={view === 'list' ? 'mm-explorer-list' : 'mm-card-grid'}>
          {visible.map(({ donation: d, distanceKm, totals, urgent }) => {
            const availableUnits = Object.keys(totals)
            const selectedUnit = units[d.id] || availableUnits[0] || ''
            const available = totals[selectedUnit] || 0

            return (
              <article
                className={`mm-food-card ${view === 'list' ? 'mm-food-card-list' : ''}`}
                key={d.id}
              >
                <div className="mm-food-image">
                  {d.image_urls?.length ? (
                    <img
                      src={d.image_urls[0]}
                      alt={`Food donation: ${d.title}`}
                      loading="lazy"
                      onError={(event) => { if (!event.currentTarget.dataset.fallback) { event.currentTarget.dataset.fallback = 'true'; event.currentTarget.src = '/food-placeholder.svg' } }}
                    />
                  ) : (
                    <PackageCheck size={35} />
                  )}

                  {d.image_urls?.length > 1 && (
                    <span className="mm-image-count">
                      +{d.image_urls.length - 1} photos
                    </span>
                  )}
                </div>

                <div className="mm-food-card-body">
                  <div className="mm-food-meta">
                    {urgent && <strong className="mm-urgent-badge">Urgent · collect soon</strong>}
                    <span>{(d.category || 'food').replaceAll('_', ' ')}</span>
                    <span>{(d.dietary_type || 'unspecified').replaceAll('_', ' ')}</span>
                  </div>

                  <h3>{d.title}</h3>
                  <p>
                    {d.description || 'Surplus food available for community collection.'}
                  </p>

                  <div className="mm-food-detail">
                    <MapPin size={15} />
                    <strong>
                      {distanceKm == null
                        ? 'Distance unavailable'
                        : `${distanceKm.toFixed(1)} km away`}
                    </strong>
                    <span>· Approximate area</span>
                  </div>

                  <div className="mm-food-detail">
                    <Clock3 size={15} />
                    Collect by {d.available_until
                      ? new Date(d.available_until).toLocaleString()
                      : 'Not specified'}
                  </div>

                  <div className="mm-food-detail">
                    <PackageCheck size={15} />
                    {d.estimated_servings
                      ? `${d.estimated_servings} estimated servings`
                      : 'Servings not specified'}
                  </div>

                  <div className="mm-food-detail">
                    <Clock3 size={15} />
                    Best before: {d.best_before
                      ? new Date(d.best_before).toLocaleString()
                      : 'Not specified'}
                  </div>

                  <div className="mm-explorer-items">
                    <strong>Available food items</strong>
                    {(d.donation_items || []).length ? (
                      d.donation_items.map((item, index) => (
                        <div key={`${item.item_name}-${index}`}>
                          <span>{item.item_name}</span>
                          <b>
                            {formatQuantity(item.quantity)} {item.unit}
                          </b>
                        </div>
                      ))
                    ) : (
                      <small>Item quantities not supplied.</small>
                    )}
                  </div>

                  {d.allergens?.length > 0 && (
                    <p className="mm-allergen">
                      Allergens: {d.allergens.join(', ')}
                    </p>
                  )}

                  <div className="mm-form-grid mm-reserve-fields">
                    <label className="mm-field">
                      Requested quantity
                      <input
                        type="number"
                        min="0.01"
                        max={available || undefined}
                        step="0.01"
                        value={
                          quantities[d.id] ??
                          String(Math.min(1, available) || 1)
                        }
                        onChange={(e) =>
                          setQuantities((old) => ({
                            ...old,
                            [d.id]: e.target.value,
                          }))
                        }
                      />
                    </label>

                    <label className="mm-field">
                      Unit
                      <select
                        value={selectedUnit}
                        onChange={(e) =>
                          setUnits((old) => ({
                            ...old,
                            [d.id]: e.target.value,
                          }))
                        }
                      >
                        {availableUnits.map((unit) => (
                          <option key={unit} value={unit}>
                            {unit} ({formatQuantity(totals[unit])} available)
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <button
                    className="mm-primary mm-full"
                    disabled={!organizations.length || busyId === d.id}
                    onClick={() => void reserve(d)}
                  >
                    {busyId === d.id ? 'Requesting…' : 'Reserve donation'}
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
