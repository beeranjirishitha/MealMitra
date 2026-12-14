
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Plus,
  Trash2,
  PackagePlus,
  RefreshCw,
} from 'lucide-react'

import { useAuth } from '../../auth/useAuth'
import {
  createDonation,
  fetchMyDonations,
  transitionDonation,
  updateDonation,
  publishDonation,
} from '../../services/donations'
import { supabase } from '../../lib/supabase'

const blankItem = () => ({
  item_name: '',
  quantity: '1',
  unit: 'kg',
  category: 'prepared_meals',
  dietary_type: 'vegetarian',
  estimated_servings: '',
  allergens: '',
})

const initial = () => {
  const now = new Date()
  const later = new Date(now.getTime() + 60 * 60 * 1000)
  const end = new Date(now.getTime() + 4 * 60 * 60 * 1000)

  const local = (d) =>
    new Date(d.getTime() - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16)

  return {
    title: '',
    description: '',
    category: 'prepared_meals',
    dietary_type: 'vegetarian',
    estimated_servings: '',
    allergens: '',
    prepared_at: local(now),
    best_before: '',
    storage_requirements: 'Keep refrigerated',
    packaging_condition: 'sealed',
    pickup_address: '',
    pickup_instructions: '',
    pickup_latitude: '',
    pickup_longitude: '',
    available_from: local(later),
    available_until: local(end),
    safety_declaration: false,
    donor_organization_id: '',
    city_id: '',
  }
}

const field = 'mm-field'

export default function DonationManager() {
  const { user, profile } = useAuth()
  const [searchParams] = useSearchParams()

  const [mode, setMode] = useState(
    searchParams.get('create') === '1' ? 'create' : 'list'
  )
  const [values, setValues] = useState(initial)
  const [items, setItems] = useState([blankItem()])
  const [images, setImages] = useState([])
  const [editingId, setEditingId] = useState('')
  const [editingStatus, setEditingStatus] = useState('')
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function refresh() {
    if (!user?.id) return

    setError('')

    try {
      const donations = await fetchMyDonations(user.id)
      setRows(donations)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!user?.id) return undefined

    let cancelled = false

    async function loadInitialDonations() {
      try {
        const donations = await fetchMyDonations(user.id)
        if (!cancelled) setRows(donations)
      } catch (e) {
        if (!cancelled) setError(e.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void loadInitialDonations()

    return () => {
      cancelled = true
    }
  }, [user?.id])

  function handleRefresh() {
    setLoading(true)
    void refresh()
  }

  function change(name, value) {
    setValues((old) => ({ ...old, [name]: value }))
  }

  function changeItem(index, name, value) {
    setItems((old) =>
      old.map((item, i) =>
        i === index ? { ...item, [name]: value } : item
      )
    )
  }

  async function submit(event) {
    event.preventDefault()

    setError('')
    setMessage('')
    setBusy(true)

    const action = event.nativeEvent.submitter?.value || 'publish'

    try {
      if (editingId) {
        await updateDonation({
          donationId: editingId,
          userId: user.id,
          values,
          items,
          requireSafetyDeclaration:
            editingStatus !== 'draft' || action === 'publish',
        })

        if (
          action === 'publish' &&
          editingStatus === 'draft'
        ) {
          await publishDonation(editingId)
          setMessage('Your draft has been published successfully.')
        } else {
          setMessage(
            action === 'draft'
              ? 'Your donation has been saved as a draft.'
              : 'Donation updated successfully.'
          )
        }
      } else {
        await createDonation({
          userId: user.id,
          values,
          items,
          images,
          publish: action === 'publish',
        })

        setMessage(
          action === 'publish'
            ? 'Donation published successfully.'
            : 'Your donation has been saved as a draft.'
        )
      }

      setValues(initial())
      setItems([blankItem()])
      setImages([])
      setEditingId('')
      setEditingStatus('')
      setMode('list')

      await refresh()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  function toLocalInput(value) {
    if (!value) return ''

    const date = new Date(value)

    return new Date(
      date.getTime() - date.getTimezoneOffset() * 60000
    )
      .toISOString()
      .slice(0, 16)
  }

  async function editDonation(row) {
    setError('')
    setMessage('')
    setBusy(true)

    try {
      const [donationResult, itemResult] = await Promise.all([
        supabase
          .from('food_donations')
          .select('*')
          .eq('id', row.id)
          .eq('donor_user_id', user.id)
          .single(),

        supabase
          .from('donation_items')
          .select('*')
          .eq('donation_id', row.id)
          .order('created_at'),
      ])

      if (donationResult.error) throw donationResult.error
      if (itemResult.error) throw itemResult.error

      const d = donationResult.data

      setValues({
        title: d.title || '',
        description: d.description || '',
        category: d.category || 'prepared_meals',
        dietary_type: d.dietary_type || 'unspecified',
        estimated_servings: d.estimated_servings || '',
        allergens: (d.allergens || []).join(', '),
        prepared_at: toLocalInput(d.prepared_at),
        best_before: toLocalInput(d.best_before),
        storage_requirements:
          d.storage_requirements || 'Keep refrigerated',
        packaging_condition: d.packaging_condition || 'sealed',
        pickup_address: d.pickup_address || '',
        pickup_instructions: d.pickup_instructions || '',
        pickup_latitude: d.pickup_latitude ?? '',
        pickup_longitude: d.pickup_longitude ?? '',
        available_from: toLocalInput(d.available_from),
        available_until: toLocalInput(d.available_until),
        safety_declaration: !!d.safety_declaration,
        donor_organization_id: d.donor_organization_id || '',
        city_id: d.city_id || '',
      })

      setItems(
        (itemResult.data || []).map((item) => ({
          item_name: item.item_name,
          quantity: String(item.quantity),
          unit: item.unit,
          category:
            item.category || d.category || 'prepared_meals',
          dietary_type:
            item.dietary_type ||
            d.dietary_type ||
            'unspecified',
          estimated_servings: item.estimated_servings || '',
          allergens: (item.allergens || []).join(', '),
        }))
      )

      if (!itemResult.data?.length) {
        setItems([blankItem()])
      }

      setEditingId(row.id)
      setEditingStatus(row.workflow_status || row.status)
      setMode('create')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function cancel(row) {
    if (
      !window.confirm(
        'Cancel this donation? This action is recorded in its event history.'
      )
    ) {
      return
    }

    setError('')
    setMessage('')

    try {
      await transitionDonation(row.id, 'cancelled')
      setMessage('Donation cancelled.')
      await refresh()
    } catch (e) {
      setError(e.message)
    }
  }

  function resetForm() {
    setValues(initial())
    setItems([blankItem()])
    setImages([])
    setEditingId('')
    setEditingStatus('')
    setMode('list')
    setError('')
    setMessage('')
  }

  return (
    <div className="mm-page-content">
      <div className="mm-page-heading">
        <div>
          <Link to="/dashboard" className="mm-back">
            <ArrowLeft size={16} /> Dashboard
          </Link>

          <p className="mm-eyebrow">DONOR WORKSPACE</p>

          <h1>
            {mode === 'create'
              ? editingId
                ? 'Edit food donation'
                : 'Create a food donation'
              : 'My donations'}
          </h1>

          <p>
            Publish safe surplus food and track every collection.
          </p>
        </div>

        <button
          className="mm-primary"
          onClick={() => {
            if (mode === 'list') {
              setValues(initial())
              setItems([blankItem()])
              setImages([])
              setEditingId('')
              setEditingStatus('')
              setMode('create')
            } else {
              resetForm()
            }

            setError('')
            setMessage('')
          }}
        >
          {mode === 'list' ? (
            <>
              <Plus size={17} /> Create donation
            </>
          ) : (
            'View donations'
          )}
        </button>
      </div>

      {message && (
        <div className="mm-alert success">{message}</div>
      )}

      {error && (
        <div className="mm-alert error">{error}</div>
      )}

      {mode === 'create' ? (
        <form
          className="mm-panel mm-form"
          onSubmit={submit}
        >
          <section>
            <h2>Donation details</h2>

            <div className="mm-form-grid">
              <label className={field}>
                Food title
                <input
                  required
                  maxLength="120"
                  value={values.title}
                  onChange={(e) =>
                    change('title', e.target.value)
                  }
                  placeholder="e.g. Fresh vegetable rice meals"
                />
              </label>

              <label className={field}>
                Food category
                <select
                  value={values.category}
                  onChange={(e) =>
                    change('category', e.target.value)
                  }
                >
                  <option value="prepared_meals">
                    Prepared meals
                  </option>
                  <option value="bakery">Bakery</option>
                  <option value="fruits_vegetables">
                    Fruits & vegetables
                  </option>
                  <option value="dairy">Dairy</option>
                  <option value="packaged">Packaged food</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label className={`${field} mm-span-2`}>
                Description
                <textarea
                  rows="3"
                  value={values.description}
                  onChange={(e) =>
                    change('description', e.target.value)
                  }
                  placeholder="Describe the food, portions and handling information"
                />
              </label>

              <label className={field}>
                Dietary classification
                <select
                  value={values.dietary_type}
                  onChange={(e) =>
                    change('dietary_type', e.target.value)
                  }
                >
                  <option value="vegetarian">Vegetarian</option>
                  <option value="non_vegetarian">
                    Non-vegetarian
                  </option>
                  <option value="vegan">Vegan</option>
                  <option value="unspecified">Unspecified</option>
                </select>
              </label>

              <label className={field}>
                Estimated total servings
                <input
                  type="number"
                  min="1"
                  value={values.estimated_servings}
                  onChange={(e) =>
                    change('estimated_servings', e.target.value)
                  }
                  placeholder="e.g. 30"
                />
              </label>

              <label className={`${field} mm-span-2`}>
                Allergens (comma separated)
                <input
                  value={values.allergens}
                  onChange={(e) =>
                    change('allergens', e.target.value)
                  }
                  placeholder="e.g. peanuts, milk, gluten"
                />
              </label>
            </div>
          </section>

          <section>
            <div className="mm-section-title">
              <div>
                <h2>Food items</h2>
                <p>Add every item included in this donation.</p>
              </div>

              <button
                type="button"
                className="mm-secondary"
                onClick={() =>
                  setItems((old) => [...old, blankItem()])
                }
              >
                <Plus size={15} /> Add item
              </button>
            </div>

            {items.map((item, i) => (
              <div className="mm-item-row" key={i}>
                <label className={field}>
                  Item name
                  <input
                    required
                    value={item.item_name}
                    onChange={(e) =>
                      changeItem(i, 'item_name', e.target.value)
                    }
                    placeholder="Food item"
                  />
                </label>

                <label className={field}>
                  Quantity
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={item.quantity}
                    onChange={(e) =>
                      changeItem(i, 'quantity', e.target.value)
                    }
                  />
                </label>

                <label className={field}>
                  Unit
                  <select
                    value={item.unit}
                    onChange={(e) =>
                      changeItem(i, 'unit', e.target.value)
                    }
                  >
                    <option>kg</option>
                    <option>g</option>
                    <option>litre</option>
                    <option>packets</option>
                    <option>pieces</option>
                    <option>boxes</option>
                  </select>
                </label>

                <button
                  type="button"
                  className="mm-icon-button danger"
                  aria-label="Remove item"
                  disabled={items.length === 1}
                  onClick={() =>
                    setItems((old) =>
                      old.filter((_, j) => j !== i)
                    )
                  }
                >
                  <Trash2 size={17} />
                </button>
              </div>
            ))}
          </section>

          <section>
            <h2>Food safety and storage</h2>

            <div className="mm-form-grid">
              <label className={field}>
                Preparation date & time
                <input
                  required
                  type="datetime-local"
                  value={values.prepared_at}
                  onChange={(e) =>
                    change('prepared_at', e.target.value)
                  }
                />
              </label>

              <label className={field}>
                Use-by / best-before
                <input
                  type="datetime-local"
                  value={values.best_before}
                  onChange={(e) =>
                    change('best_before', e.target.value)
                  }
                />
              </label>

              <label className={field}>
                Storage requirements
                <select
                  value={values.storage_requirements}
                  onChange={(e) =>
                    change('storage_requirements', e.target.value)
                  }
                >
                  <option>Keep refrigerated</option>
                  <option>Keep frozen</option>
                  <option>Store in a cool, dry place</option>
                  <option>Room temperature</option>
                  <option>Other – see description</option>
                </select>
              </label>

              <label className={field}>
                Packaging condition
                <select
                  value={values.packaging_condition}
                  onChange={(e) =>
                    change('packaging_condition', e.target.value)
                  }
                >
                  <option value="sealed">Sealed</option>
                  <option value="intact">Intact</option>
                  <option value="reusable_container">
                    Reusable container
                  </option>
                  <option value="other">Other</option>
                </select>
              </label>

              {editingId ? (
                <p className="mm-muted mm-span-2">
                  Existing food images are retained when editing
                  this donation.
                </p>
              ) : (
                <label className={`${field} mm-span-2`}>
                  Food images
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    onChange={(e) =>
                      setImages(
                        Array.from(e.target.files || [])
                      )
                    }
                  />
                  <small>
                    Up to 6 MB per image. Images are stored in a
                    private Supabase bucket.
                  </small>
                </label>
              )}
            </div>

            <label className="mm-check">
              <input
                type="checkbox"
                checked={values.safety_declaration}
                onChange={(e) =>
                  change('safety_declaration', e.target.checked)
                }
              />
              I confirm that the food information is accurate,
              the food has been handled and stored appropriately,
              and it is suitable for donation.
            </label>

            <p className="mm-muted">
              This declaration is required before publishing.
              You can save a draft without checking it.
            </p>
          </section>

          <section>
            <h2>Pickup information</h2>

            <div className="mm-form-grid">
              <label className={`${field} mm-span-2`}>
                Pickup address
                <input
                  required
                  value={values.pickup_address}
                  onChange={(e) =>
                    change('pickup_address', e.target.value)
                  }
                  placeholder="Full pickup address"
                />
              </label>

              <label className={`${field} mm-span-2`}>
                Pickup instructions
                <textarea
                  rows="2"
                  value={values.pickup_instructions}
                  onChange={(e) =>
                    change('pickup_instructions', e.target.value)
                  }
                  placeholder="Landmark, entrance or contact instructions"
                />
              </label>

              <div className="mm-span-2">
                <button
                  type="button"
                  className="mm-secondary"
                  onClick={() => {
                    if (!navigator.geolocation) {
                      setError(
                        'Location is not supported by this browser. Enter coordinates manually.'
                      )
                      return
                    }

                    navigator.geolocation.getCurrentPosition(
                      (position) => {
                        change(
                          'pickup_latitude',
                          String(position.coords.latitude)
                        )
                        change(
                          'pickup_longitude',
                          String(position.coords.longitude)
                        )
                        setError('')
                      },
                      () =>
                        setError(
                          'Location permission was not granted. You can enter the coordinates manually.'
                        ),
                      {
                        enableHighAccuracy: true,
                        timeout: 10000,
                      }
                    )
                  }}
                >
                  Use my current location
                </button>

                <small className="mm-muted">
                  Location access is optional. You can enter
                  coordinates manually or leave these blank.
                  Coordinates are used for distance and map
                  matching.
                </small>
              </div>

              <label className={field}>
                Pickup latitude
                <input
                  type="number"
                  step="any"
                  value={values.pickup_latitude}
                  onChange={(e) =>
                    change('pickup_latitude', e.target.value)
                  }
                  placeholder="e.g. 12.9716"
                />
              </label>

              <label className={field}>
                Pickup longitude
                <input
                  type="number"
                  step="any"
                  value={values.pickup_longitude}
                  onChange={(e) =>
                    change('pickup_longitude', e.target.value)
                  }
                  placeholder="e.g. 77.5946"
                />
              </label>

              <label className={field}>
                Pickup available from
                <input
                  required
                  type="datetime-local"
                  value={values.available_from}
                  onChange={(e) =>
                    change('available_from', e.target.value)
                  }
                />
              </label>

              <label className={field}>
                Pickup deadline
                <input
                  required
                  type="datetime-local"
                  value={values.available_until}
                  onChange={(e) =>
                    change('available_until', e.target.value)
                  }
                />
              </label>
            </div>
          </section>

          <div className="mm-form-actions">
            <button
              type="button"
              className="mm-secondary"
              onClick={resetForm}
              disabled={busy}
            >
              Cancel
            </button>

            {editingStatus !== 'available' && (
              <button
                type="submit"
                name="action"
                value="draft"
                className="mm-secondary"
                disabled={busy}
              >
                {busy ? 'Saving…' : 'Save as Draft'}
              </button>
            )}

            <button
              type="submit"
              name="action"
              value={
                editingStatus === 'available' ? 'save' : 'publish'
              }
              className="mm-primary"
              disabled={busy}
            >
              {busy ? (
                'Saving…'
              ) : editingStatus === 'available' ? (
                'Save changes'
              ) : (
                <>
                  <PackagePlus size={17} /> Publish donation
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        <div className="mm-panel">
          <div className="mm-section-title">
            <div>
              <h2>Donation history</h2>
              <p>Live records from your MealMitra account.</p>
            </div>

            <button
              className="mm-icon-button"
              onClick={handleRefresh}
              aria-label="Refresh donations"
            >
              <RefreshCw size={17} />
            </button>
          </div>

          {loading ? (
            <div className="mm-skeleton-list">
              <i />
              <i />
              <i />
            </div>
          ) : rows.length === 0 ? (
            <div className="mm-empty">
              <PackagePlus size={30} />
              <h3>No donations yet</h3>
              <p>
                Your food donations will appear here after you
                create them.
              </p>
              <button
                className="mm-primary"
                onClick={() => setMode('create')}
              >
                Create your first donation
              </button>
            </div>
          ) : (
            <div className="mm-table-wrap">
              <table className="mm-table">
                <thead>
                  <tr>
                    <th>Donation</th>
                    <th>Pickup deadline</th>
                    <th>Servings</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.title}</strong>
                        <small>
                          {row.category || 'Food donation'} ·{' '}
                          {row.pickup_address}
                        </small>
                      </td>

                      <td>
                        {new Date(
                          row.available_until
                        ).toLocaleString()}
                      </td>

                      <td>
                        {row.estimated_servings ?? '—'}
                      </td>

                      <td>
                        <span
                          className={`mm-status ${
                            row.workflow_status || row.status
                          }`}
                        >
                          {(
                            row.workflow_status ||
                            row.status ||
                            'unknown'
                          ).replaceAll('_', ' ')}
                        </span>
                      </td>

                      <td>
                        {[
                          'available',
                          'draft',
                        ].includes(
                          row.workflow_status || row.status
                        ) ? (
                          <>
                            <button
                              className="mm-text-button"
                              onClick={() => editDonation(row)}
                              disabled={busy}
                            >
                              Edit
                            </button>{' '}
                            <button
                              className="mm-text-button danger"
                              onClick={() => cancel(row)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (row.workflow_status || row.status) ===
                          'reserved' ? (
                          <button
                            className="mm-text-button danger"
                            onClick={() => cancel(row)}
                          >
                            Cancel
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {profile?.role !== 'donor' && (
        <p className="mm-muted">
          Donation publishing is available to donor accounts.
        </p>
      )}
    </div>
  )
}
