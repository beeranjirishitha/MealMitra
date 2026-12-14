export function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  if ([lat1, lon1, lat2, lon2].some((value) => value == null || value === '')) return null
  const values = [lat1, lon1, lat2, lon2].map(Number)
  if (values.some((value) => !Number.isFinite(value))) return null
  const [aLat, aLon, bLat, bLon] = values.map((value) => (value * Math.PI) / 180)
  const dLat = bLat - aLat
  const dLon = bLon - aLon
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(aLat) * Math.cos(bLat) * Math.sin(dLon / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(Math.min(1, a)), Math.sqrt(1 - Math.min(1, a)))
}
