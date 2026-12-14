
import { supabase } from '../lib/supabase'

export const FOOD_IMAGE_BUCKET = 'food-donation-images'

export async function fetchMyDonations(userId) {
  const { data, error } = await supabase
    .from('food_donations')
    .select(
      'id,title,description,pickup_address,available_from,available_until,status,workflow_status,created_at,estimated_servings,category,dietary_type,image_paths'
    )
    .eq('donor_user_id', userId)
    .order('created_at', { ascending: false })

  if (error) throw error
  return data ?? []
}

function validateDonation({ values, items, requireSafetyDeclaration }) {
  const from = new Date(values.available_from)
  const until = new Date(values.available_until)
  const prepared = new Date(values.prepared_at)
  const bestBefore = values.best_before
    ? new Date(values.best_before)
    : null

  if (
    !Number.isFinite(from.getTime()) ||
    !Number.isFinite(until.getTime()) ||
    until <= from
  ) {
    throw new Error('Pickup end time must be later than pickup start time.')
  }

  if (!Number.isFinite(prepared.getTime()) || prepared > new Date()) {
    throw new Error('Enter a valid preparation date and time in the past.')
  }

  if (bestBefore && bestBefore <= new Date()) {
    throw new Error('Best-before time must be in the future.')
  }

  if (requireSafetyDeclaration && !values.safety_declaration) {
    throw new Error(
      'Confirm the food safety declaration before publishing.'
    )
  }

  if (
    !items.length ||
    items.some(
      (item) =>
        !item.item_name.trim() ||
        Number(item.quantity) <= 0 ||
        !item.unit
    )
  ) {
    throw new Error(
      'Add at least one food item with a valid quantity and unit.'
    )
  }

  const lat =
    values.pickup_latitude === '' || values.pickup_latitude == null
      ? null
      : Number(values.pickup_latitude)

  const lon =
    values.pickup_longitude === '' || values.pickup_longitude == null
      ? null
      : Number(values.pickup_longitude)

  if (
    (lat !== null &&
      (!Number.isFinite(lat) || lat < -90 || lat > 90)) ||
    (lon !== null &&
      (!Number.isFinite(lon) || lon < -180 || lon > 180)) ||
    ((lat === null) !== (lon === null))
  ) {
    throw new Error(
      'Enter both valid pickup coordinates or leave both blank.'
    )
  }

  return { from, until, prepared, bestBefore, lat, lon }
}

function buildDonationPayload(values, dates) {
  const { from, until, prepared, bestBefore, lat, lon } = dates

  return {
    donor_organization_id: values.donor_organization_id || null,
    city_id: values.city_id || null,
    title: values.title.trim(),
    description: values.description.trim() || null,
    category: values.category,
    dietary_type: values.dietary_type,
    estimated_servings: values.estimated_servings
      ? Number(values.estimated_servings)
      : null,
    allergens: values.allergens
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
    prepared_at: prepared.toISOString(),
    best_before: bestBefore?.toISOString() ?? null,
    storage_requirements: values.storage_requirements || null,
    packaging_condition: values.packaging_condition,
    safety_declaration: !!values.safety_declaration,
    pickup_address: values.pickup_address.trim(),
    pickup_latitude: lat,
    pickup_longitude: lon,
    pickup_instructions: values.pickup_instructions.trim() || null,
    available_from: from.toISOString(),
    available_until: until.toISOString(),
  }
}

function buildItemRows(items, values, prepared, bestBefore, donationId) {
  return items.map((item) => ({
    donation_id: donationId,
    item_name: item.item_name.trim(),
    quantity: Number(item.quantity),
    unit: item.unit,
    dietary_info: item.dietary_type,
    dietary_type: item.dietary_type,
    category: item.category || values.category,
    estimated_servings: item.estimated_servings
      ? Number(item.estimated_servings)
      : null,
    allergens: (item.allergens || '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
    allergen_info: (item.allergens || '').trim() || null,
    storage_requirements: values.storage_requirements || null,
    packaging_condition: values.packaging_condition,
    prepared_at: prepared.toISOString(),
    best_before: bestBefore?.toISOString() ?? null,
  }))
}

async function saveDonationItems({
  donationId,
  values,
  items,
  prepared,
  bestBefore,
}) {
  const itemRows = buildItemRows(
    items,
    values,
    prepared,
    bestBefore,
    donationId
  )

  const { error } = await supabase
    .from('donation_items')
    .insert(itemRows)

  if (error) throw error

  return itemRows
}

async function uploadDonationImages(donationId, images) {
  const paths = []

  for (const file of images || []) {
    if (
      !file.type.startsWith('image/') ||
      file.size > 6 * 1024 * 1024
    ) {
      throw new Error(
        'Each image must be JPG, PNG or WebP and no larger than 6 MB.'
      )
    }

    const extension =
      file.name.split('.').pop()?.toLowerCase() || 'jpg'

    const path = `${donationId}/${crypto.randomUUID()}.${extension}`

    const { error } = await supabase.storage
      .from(FOOD_IMAGE_BUCKET)
      .upload(path, file, {
        contentType: file.type,
        upsert: false,
      })

    if (error) throw error

    paths.push(path)
  }

  if (paths.length) {
    const { error } = await supabase
      .from('food_donations')
      .update({
        image_paths: paths,
        image_path: paths[0],
      })
      .eq('id', donationId)

    if (error) throw error
  }

  return paths
}

export async function createDonation({
  userId,
  values,
  items,
  images,
  publish = true,
}) {
  const dates = validateDonation({
    values,
    items,
    requireSafetyDeclaration: publish,
  })

  const payload = buildDonationPayload(values, dates)

  // The database function derives the owner from auth.uid().
  // It also sets both status fields to draft or available.
  const { data: donationId, error } = await supabase.rpc(
    'create_donation_secure',
    {
      p_payload: payload,
      p_publish: publish,
    }
  )

  if (error) throw error
  if (!donationId) {
    throw new Error('The donation could not be created.')
  }

  try {
    const itemRows = await saveDonationItems({
      donationId,
      userId,
      values,
      items,
      prepared: dates.prepared,
      bestBefore: dates.bestBefore,
    })

    const paths = await uploadDonationImages(
      donationId,
      images
    )

    const { error: eventError } = await supabase
      .from('donation_events')
      .insert({
        donation_id: donationId,
        actor_id: userId,
        event_type: publish ? 'created' : 'draft_saved',
        details: {
          item_count: itemRows.length,
          image_count: paths.length,
          status: publish ? 'available' : 'draft',
        },
      })

    if (eventError) throw eventError

    return donationId
  } catch (cause) {
    throw new Error(
      `Donation ${donationId} was created, but a related item, image or event could not be saved: ${cause.message}`
    )
  }
}

export async function publishDonation(donationId) {
  const { data, error } = await supabase.rpc(
    'publish_donation_draft',
    {
      p_donation_id: donationId,
    }
  )

  if (error) throw error
  return data
}

export async function reserveDonation(
  donationId,
  organizationId,
  quantity,
  unit
) {
  const { data, error } = await supabase.rpc(
    'claim_food_donation',
    {
      p_donation_id: donationId,
      p_ngo_organization_id: organizationId || null,
      p_quantity_requested: Number(quantity),
      p_quantity_unit: unit,
    }
  )

  if (error) throw error
  return data
}

export async function transitionDonation(
  donationId,
  nextStatus,
  details = {}
) {
  const { error } = await supabase.rpc(
    'transition_food_donation',
    {
      p_donation_id: donationId,
      p_next_status: nextStatus,
      p_details: details,
    }
  )

  if (error) throw error
}

export async function updateDonation({
  donationId,
  userId,
  values,
  items,
  requireSafetyDeclaration = true,
}) {
  const dates = validateDonation({
    values,
    items,
    requireSafetyDeclaration,
  })

  const payload = buildDonationPayload(values, dates);
  delete payload.donor_organization_id;
  delete payload.city_id;

  const { data: updated, error } = await supabase
    .from('food_donations')
    .update(payload)
    .eq('id', donationId)
    .eq('donor_user_id', userId)
    .in('workflow_status', ['draft', 'available'])
    .select('id')
    .maybeSingle()

  if (error) throw error

  if (!updated) {
    throw new Error(
      'This donation can no longer be edited because it is no longer available or you do not own it.'
    )
  }

  const { error: deleteError } = await supabase
    .from('donation_items')
    .delete()
    .eq('donation_id', donationId)

  if (deleteError) throw deleteError

  const itemRows = await saveDonationItems({
    donationId,
    userId,
    values,
    items,
    prepared: dates.prepared,
    bestBefore: dates.bestBefore,
  })

  const { error: eventError } = await supabase
    .from('donation_events')
    .insert({
      donation_id: donationId,
      actor_id: userId,
      event_type: 'updated',
      details: {
        item_count: itemRows.length,
      },
    })

  if (eventError) throw eventError
}
