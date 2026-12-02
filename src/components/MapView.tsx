import { useEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import type { Feature, Point } from 'geojson'
import type { Memory } from '../types'

type Props = { memories: Memory[]; selectedId: string | null; onSelect: (id: string) => void }
export function MapView({ memories, selectedId, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const photoMarkers = useRef<mapboxgl.Marker[]>([])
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
    return () => { photoMarkers.current.forEach((marker) => marker.remove()); photoMarkers.current = []; map.remove(); mapRef.current = null }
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
    if (!selectedId || !mapRef.current) return
    const memory = memories.find((item) => item.id === selectedId)
    if (memory && memory.lng !== null && memory.lat !== null) mapRef.current.flyTo({ center: [memory.lng, memory.lat], zoom: 14, speed: 1.2 })
  }, [selectedId, memories, mapReady])

  if (!token) return <div className="map-demo">
    <div className="map-demo-grid" /><div className="map-water water-one" /><div className="map-water water-two" />
    <svg className="map-roads" viewBox="0 0 1200 800" preserveAspectRatio="none" aria-hidden="true"><path d="M-30 590 C240 510 290 280 520 320 S820 560 1230 150"/><path d="M-30 240 C210 330 420 150 650 240 S900 540 1230 470"/><path d="M110 810 C270 580 670 610 800 -30"/><path d="M380 820 C510 620 780 410 1080 -20"/><path d="M-40 430 C260 400 620 390 1240 650"/><path d="M70 150 C280 200 390 460 570 820"/></svg>
    <div className="map-label map-label-a">OLD TOWN</div><div className="map-label map-label-b">THE RIVERSIDE</div>
    {memories.map((memory, index) => <button key={memory.id} className={`map-pin pin-${index} ${selectedId === memory.id ? 'pin-selected' : ''}`} onClick={() => onSelect(memory.id)} title={memory.title || memory.location}><img src={memory.image} alt="" /><span /></button>)}
    <div className="map-config-card"><span className="config-dot"/><div><strong>Map preview</strong><small>Add a Mapbox token for the interactive map.</small></div></div><button className="map-locate" title="Mapbox location requires a token"><span>◎</span></button>
  </div>
  return <div className="mapbox-container" ref={container}>{mapError && <div className="mapbox-error"><strong>The map could not load.</strong><span>Check your Mapbox token and allowed app URLs.</span></div>}</div>
}
