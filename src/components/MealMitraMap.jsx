
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import { useEffect, useMemo } from 'react'

const markerIcon = new L.Icon({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
})

function FitBounds({ points }) {
  const map = useMap()

  useEffect(() => {
    if (points.length > 1) {
      map.fitBounds(
        points.map((point) => [point.latitude, point.longitude]),
        { padding: [28, 28] },
      )
    } else if (points.length === 1) {
      map.setView(
        [points[0].latitude, points[0].longitude],
        13,
      )
    }
  }, [map, points])

  return null
}

export default function MealMitraMap({ points = [], height = 320 }) {
  const valid = useMemo(
    () =>
      points
        .filter(
          (point) =>
            Number.isFinite(Number(point.latitude)) &&
            Number.isFinite(Number(point.longitude)) &&
            point.latitude != null &&
            point.longitude != null,
        )
        .map((point, index) => ({
          ...point,
          latitude: Number(point.latitude),
          longitude: Number(point.longitude),
          mapKey: String(point.id ?? `${point.latitude}-${point.longitude}-${index}`),
        })),
    [points],
  )

  if (!valid.length) {
    return (
      <p className="mm-muted">
        Map coordinates have not been provided. Users can enter an address
        or allow location access where supported.
      </p>
    )
  }

  const center = [valid[0].latitude, valid[0].longitude]

  return (
    <div className="mm-map-frame" style={{ height }}>
      <MapContainer
        center={center}
        zoom={12}
        scrollWheelZoom
        style={{ height: '100%', width: '100%' }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <FitBounds points={valid} />

        {valid.map((point) => (
          <Marker
            key={point.mapKey}
            position={[point.latitude, point.longitude]}
            icon={markerIcon}
          >
            <Popup>
              <strong>{point.label}</strong>
              {point.detail ? <><br />{point.detail}</> : null}
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  )
}
