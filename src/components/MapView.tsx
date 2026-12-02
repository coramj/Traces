import { useEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import type { Feature, Point } from 'geojson'
import type { Memory } from '../types'

type ParticipantLocation = { userId: string; name: string; initials: string; color: string; latitude: number; longitude: number; updatedAt: string }
type FocusLocation = { longitude: number; latitude: number; label: string }
type Props = { memories: Memory[]; selectedId: string | null; onSelect: (id: string) => void; locations?: ParticipantLocation[]; focusLocation?: FocusLocation | null }
export function MapView({ memories, selectedId, onSelect, locations = [], focusLocation = null }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const photoMarkers = useRef<mapboxgl.Marker[]>([])
  const participantMarkers = useRef<mapboxgl.Marker[]>([])
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const token = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN
  const [mapReady, setMapReady] = useState(false)
  const [mapError, setMapError] = useState(false)

  useEffect(() => {
    if (!token || !container.current) return
    mapboxgl.accessToken = token
    const map = new mapboxgl.Map({ accessToken: token, container: container.current, style: 'mapbox://styles/mapbox/light-v11', center: [0, 20], zoom: 2, attributionControl: false })
    mapRef.current = map
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'bottom-right')
    map.addControl(new mapboxgl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false }), 'bottom-right')
    map.on('error', () => setMapError(true))
    map.on('load', () => {
      map.addSource('memories', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, cluster: true, clusterRadius: 54, clusterMaxZoom: 14 })
      map.addLayer({ id: 'memory-clusters', type: 'circle', source: 'memories', filter: ['has', 'point_count'], paint: { 'circle-color': '#3cc98d', 'circle-radius': ['step', ['get', 'point_count'], 19, 5, 23, 10, 28], 'circle-stroke-width': 3, 'circle-stroke-color': '#fff' } })
      map.addLayer({ id: 'memory-cluster-count', type: 'symbol', source: 'memories', filter: ['has', 'point_count'], layout: { 'text-field': '{point_count_abbreviated}', 'text-size': 12 }, paint: { 'text-color': '#123b2c' } })
      map.addLayer({ id: 'memory-points', type: 'circle', source: 'memories', filter: ['!', ['has', 'point_count']], paint: { 'circle-color': '#f7fbf8', 'circle-radius': 14, 'circle-stroke-color': '#31bb83', 'circle-stroke-width': 4 } })
      map.addLayer({ id: 'memory-point-core', type: 'circle', source: 'memories', filter: ['!', ['has', 'point_count']], paint: { 'circle-color': '#31bb83', 'circle-radius': 5 } })
      map.on('click', 'memory-clusters', (event) => {
        const feature = map.queryRenderedFeatures(event.point, { layers: ['memory-clusters'] })[0] as (Feature<Point> & { properties: { cluster_id?: number } }) | undefined
        const clusterId = feature?.properties?.cluster_id
        const source = map.getSource('memories') as mapboxgl.GeoJSONSource
        if (clusterId !== undefined && feature?.geometry.type === 'Point') source.getClusterExpansionZoom(clusterId, (error, zoom) => { if (!error && zoom != null && feature.geometry.type === 'Point') map.easeTo({ center: feature.geometry.coordinates as [number, number], zoom }) })
      })
      map.on('click', 'memory-points', (event) => { const id = (event.features?.[0] as unknown as { properties?: { id?: string } } | undefined)?.properties?.id; if (id) onSelectRef.current(String(id)) })
      map.on('mouseenter', 'memory-points', () => { map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', 'memory-points', () => { map.getCanvas().style.cursor = '' })
      setMapReady(true)
    })
    return () => { photoMarkers.current.forEach((marker) => marker.remove()); photoMarkers.current = []; participantMarkers.current.forEach((marker) => marker.remove()); participantMarkers.current = []; map.remove(); mapRef.current = null }
  }, [token])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const features: Feature<Point>[] = memories.filter((memory) => memory.lng !== null && memory.lat !== null).map((memory) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [memory.lng!, memory.lat!] }, properties: { id: memory.id, title: memory.title || 'Untitled memory' } }))
    ;(map.getSource('memories') as mapboxgl.GeoJSONSource).setData({ type: 'FeatureCollection', features })
    photoMarkers.current.forEach((marker) => marker.remove())
    photoMarkers.current = []
    const groups = new Map<string, Memory[]>()
    memories.filter((memory) => memory.lng !== null && memory.lat !== null).forEach((memory) => { const key = `${memory.lat!.toFixed(5)},${memory.lng!.toFixed(5)}`; groups.set(key, [...(groups.get(key) ?? []), memory]) })
    groups.forEach((group) => {
      const memory = group[0]
      const element = document.createElement('button')
      element.className = `map-photo-marker ${group.some((item) => item.id === selectedId) ? 'selected' : ''}`
      element.type = 'button'; element.title = group.length > 1 ? `${group.length} memories at ${memory.location}` : (memory.title || memory.location)
      const img = document.createElement('img'); img.src = memory.image; img.alt = ''
      const badge = document.createElement('span'); badge.textContent = group.length > 1 ? String(group.length) : ''
      element.append(img, badge); element.addEventListener('click', (event) => { event.stopPropagation(); onSelectRef.current(memory.id) })
      photoMarkers.current.push(new mapboxgl.Marker({ element, anchor: 'bottom' }).setLngLat([memory.lng!, memory.lat!]).addTo(map))
    })
    const updateVisibility = () => { const showPhotos = map.getZoom() >= 13; photoMarkers.current.forEach((marker) => { marker.getElement().style.display = showPhotos ? '' : 'none' }); map.setLayoutProperty('memory-points', 'visibility', showPhotos ? 'none' : 'visible'); map.setLayoutProperty('memory-point-core', 'visibility', showPhotos ? 'none' : 'visible') }
    map.on('zoom', updateVisibility); updateVisibility()
    return () => { map.off('zoom', updateVisibility) }
  }, [memories, mapReady, selectedId])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    participantMarkers.current.forEach((marker) => marker.remove())
    participantMarkers.current = []
    locations.filter((item) => Date.now() - Date.parse(item.updatedAt) < 10 * 60_000).forEach((item) => {
      const element = document.createElement('div')
      element.className = 'participant-location-marker'
      element.title = `${item.name} · updated ${new Date(item.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
      const avatar = document.createElement('span')
      avatar.className = 'participant-avatar-pin'
      avatar.style.backgroundColor = item.color
      const initials = document.createElement('span')
      initials.textContent = item.initials
      avatar.append(initials)
      const dot = document.createElement('i')
      element.append(avatar, dot)
      participantMarkers.current.push(new mapboxgl.Marker({ element, anchor: 'bottom' }).setLngLat([item.longitude, item.latitude]).addTo(map))
    })
  }, [locations, mapReady])

  useEffect(() => {
    if (!selectedId || !mapRef.current) return
    const memory = memories.find((item) => item.id === selectedId)
    if (memory && memory.lng !== null && memory.lat !== null) mapRef.current.flyTo({ center: [memory.lng, memory.lat], zoom: 14, speed: 1.2 })
  }, [selectedId, memories, mapReady])

  useEffect(() => {
    if (!focusLocation || !mapReady || !mapRef.current) return
    mapRef.current.flyTo({ center: [focusLocation.longitude, focusLocation.latitude], zoom: 13, speed: 0.9, curve: 1.35, essential: false })
  }, [focusLocation, mapReady])

  if (!token) return <div className="map-config-card map-config-state"><span className="config-dot"/><div><strong>Mapbox is not configured</strong><small>Add <code>VITE_MAPBOX_ACCESS_TOKEN</code> to enable the interactive map.</small></div></div>
  return <div className="mapbox-container" ref={container}>{mapError && <div className="mapbox-error"><strong>The map could not load.</strong><span>Check your Mapbox token and allowed app URLs.</span></div>}</div>
}
