import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkFoodEligibility,
  checkNgoEligibility,
  haversineKm,
  scoreNgoMatch,
} from './matchingEngine.js'

const future = new Date(Date.now() + 60 * 60 * 1000).toISOString()
const past = new Date(Date.now() - 60 * 60 * 1000).toISOString()
const safeDonation = {
  status: 'available',
  workflow_status: 'available',
  safety_declaration: true,
  prepared_at: past,
  packaging_condition: 'sealed',
  available_from: past,
  available_until: future,
  best_before: future,
}

test('haversine calculates Bengaluru-to-Mysuru distance approximately', () => {
  const distance = haversineKm(
    { latitude: 12.9716, longitude: 77.5946 },
    { latitude: 12.2958, longitude: 76.6394 },
  )
  assert.ok(distance > 125 && distance < 150)
})

test('missing coordinates return null rather than a fake distance', () => {
  assert.equal(haversineKm({}, { latitude: 12, longitude: 77 }), null)
})

test('eligible food passes mandatory safety and time checks', () => {
  assert.deepEqual(checkFoodEligibility(safeDonation).issues, [])
})

test('expired food is rejected', () => {
  const result = checkFoodEligibility({ ...safeDonation, available_until: past })
  assert.equal(result.eligible, false)
  assert.ok(result.issues.includes('Collection window has ended'))
})

test('unverified or inactive NGO is rejected', () => {
  const result = checkNgoEligibility({
    type: 'ngo',
    is_active: true,
    verification_status: 'pending',
    collection_capacity: 30,
    has_active_member: true,
  }, safeDonation)
  assert.equal(result.eligible, false)
  assert.ok(result.issues.includes('NGO is not verified'))
})

test('weighted match score stays within expected bounds', () => {
  const result = scoreNgoMatch({
    distanceKm: 5,
    capacity: 100,
    requestedQuantity: 50,
    pickupAvailable: true,
    remainingMinutes: 720,
    categoryMatch: true,
    dietaryMatch: true,
  })
  assert.ok(result.score > 70 && result.score <= 100)
})

test('incompatible food preferences reduce the match score', () => {
  const compatible = scoreNgoMatch({
    distanceKm: 10, capacity: 50, requestedQuantity: 25,
    pickupAvailable: true, remainingMinutes: 720,
    categoryMatch: true, dietaryMatch: true,
  })
  const incompatible = scoreNgoMatch({
    distanceKm: 10, capacity: 50, requestedQuantity: 25,
    pickupAvailable: true, remainingMinutes: 720,
    categoryMatch: false, dietaryMatch: false,
  })
  assert.ok(compatible.score > incompatible.score)
})


test('NGO with unavailable pickup schedule is rejected', () => {
  const result = checkNgoEligibility({
    type: 'ngo', is_active: true, verification_status: 'approved',
    collection_capacity: 20, capacity_unit: 'kg', has_active_member: true,
    pickup_available: false,
  }, safeDonation)
  assert.equal(result.eligible, false)
  assert.ok(result.issues.includes('Pickup is not possible within the collection window'))
})

test('NGO capacity must cover the requested quantity in the same unit', () => {
  const result = checkNgoEligibility({
    type: 'ngo', is_active: true, verification_status: 'approved',
    collection_capacity: 10, capacity_unit: 'kg', has_active_member: true,
    pickup_available: true,
  }, safeDonation, new Date(), 12, 'kg')
  assert.equal(result.eligible, false)
  assert.ok(result.issues.includes('NGO collection capacity is insufficient for the requested quantity and unit'))
})
