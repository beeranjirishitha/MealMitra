// Client-side presentation helpers. Database RPCs remain authoritative.
export const DEFAULT_MATCH_WEIGHTS = Object.freeze({
  distance: 0.30,
  capacity: 0.25,
  pickup: 0.25,
  preferences: 0.20,
})

export function haversineKm(a, b) {
  if (
    !Number.isFinite(a?.latitude) ||
    !Number.isFinite(a?.longitude) ||
    !Number.isFinite(b?.latitude) ||
    !Number.isFinite(b?.longitude)
  ) return null

  const radians = (value) => (value * Math.PI) / 180
  const dLat = radians(b.latitude - a.latitude)
  const dLon = radians(b.longitude - a.longitude)
  const lat1 = radians(a.latitude)
  const lat2 = radians(b.latitude)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2

  return 6371 * 2 * Math.asin(Math.sqrt(h))
}

export function checkFoodEligibility(donation, now = new Date()) {
  const issues = []
  if (!donation || donation.workflow_status !== 'available' || donation.status !== 'available') {
    issues.push('Donation is not available')
  }
  if (!donation?.safety_declaration || !donation?.prepared_at || !donation?.packaging_condition) {
    issues.push('Food safety information is incomplete')
  }
  if (!donation?.available_from || new Date(donation.available_from) > now) {
    issues.push('Collection window has not started')
  }
  if (!donation?.available_until || new Date(donation.available_until) <= now) {
    issues.push('Collection window has ended')
  }
  if (donation?.best_before && new Date(donation.best_before) <= now) {
    issues.push('Food is past its best-before time')
  }
  return { eligible: issues.length === 0, issues }
}

export function scoreNgoMatch({ distanceKm, capacity, requestedQuantity, pickupAvailable, remainingMinutes, categoryMatch, dietaryMatch }, weights = DEFAULT_MATCH_WEIGHTS) {
  const distanceScore = distanceKm == null ? 50 : Math.max(0, 100 * (1 - distanceKm / 50))
  const capacityScore = requestedQuantity > 0
    ? Math.min(100, Math.max(0, (capacity / requestedQuantity) * 100))
    : Math.min(100, Math.max(0, capacity))
  const windowFactor = Math.min(1, Math.max(0, (remainingMinutes ?? 0) / 1440))
  const pickupScore = pickupAvailable ? 100 * windowFactor : 0
  const preferenceScore = ((categoryMatch ? 100 : 0) + (dietaryMatch ? 100 : 0)) / 2

  const score =
    distanceScore * weights.distance +
    capacityScore * weights.capacity +
    pickupScore * weights.pickup +
    preferenceScore * weights.preferences

  return {
    score: Math.round(score * 100) / 100,
    components: {
      distance: Math.round(distanceScore * 100) / 100,
      capacity: Math.round(capacityScore * 100) / 100,
      pickup: Math.round(pickupScore * 100) / 100,
      preferences: preferenceScore,
    },
  }
}

export function checkNgoEligibility(ngo, donation, now = new Date(), requestedQuantity = null, requestedUnit = null) {
  const issues = []
  if (!ngo?.is_active) issues.push('Organization is inactive')
  if (ngo?.verification_status !== 'approved') issues.push('NGO is not verified')
  if (ngo?.type !== 'ngo') issues.push('Organization is not an NGO')
  if (!(Number(ngo?.collection_capacity) > 0)) issues.push('No collection capacity configured')
  if (!ngo?.has_active_member) issues.push('No active NGO member')
  if (ngo?.pickup_available === false) issues.push('Pickup is not possible within the collection window')
  if (requestedQuantity != null && (String(ngo?.capacity_unit || '').toLowerCase() !== String(requestedUnit || '').toLowerCase() || Number(ngo?.collection_capacity) < Number(requestedQuantity))) {
    issues.push('NGO collection capacity is insufficient for the requested quantity and unit')
  }
  const food = checkFoodEligibility(donation, now)
  issues.push(...food.issues)
  return { eligible: issues.length === 0, issues }
}
