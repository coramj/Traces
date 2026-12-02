import { useEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import { Check, MapPin, X } from 'lucide-react'

type SearchFeature = { properties: { full_address?: string; name?: string; coordinates?: { longitude: number; latitude: number } }; geometry?: { coordinates?: [number, number] } }
export function MapLocationPicker({ initial, onSave, onClose }: { initial: [number, number] | null; onSave: (point: [number, number], label?: string) => void; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const markerRef = useRef<mapboxgl.Marker | null>(null)
  const token = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN
  const [picked, setPicked] = useState<[number, number] | null>(initial)
  const [query, setQuery] = useState('')
  const [label, setLabel] = useState('')
  const [results, setResults] = useState<SearchFeature[]>([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  useEffect(() => {
    if (!token || !host.current) return
    mapboxgl.accessToken = token
    const map = new mapboxgl.Map({ container: host.current, style: 'mapbox://styles/mapbox/light-v11', center: initial ? [initial[1], initial[0]] : [0, 20], zoom: initial ? 13 : 2, attributionControl: false })
    mapRef.current = map
    if (initial) markerRef.current = new mapboxgl.Marker({ color: '#39c98f' }).setLngLat([initial[1], initial[0]]).addTo(map)
    map.on('click', (event) => { const point: [number, number] = [event.lngLat.lat, event.lngLat.lng]; setPicked(point); setLabel('Dropped pin'); setQuery(''); setResults([]); if (markerRef.current) markerRef.current.setLngLat([point[1], point[0]]); else markerRef.current = new mapboxgl.Marker({ color: '#39c98f' }).setLngLat([point[1], point[0]]).addTo(map) })
    return () => { map.remove(); mapRef.current = null; markerRef.current = null }
  }, [token])
  useEffect(() => {
    if (!token || query.trim().length < 3) { setResults([]); return }
    const controller = new AbortController()
    const timeout = window.setTimeout(async () => {
      setSearching(true); setSearchError('')
      try {
        // Permanent geocoding is required because a chosen coordinate is saved with the memory.
        const url = new URL('https://api.mapbox.com/search/geocode/v6/forward')
        url.searchParams.set('q', query.trim()); url.searchParams.set('autocomplete', 'true'); url.searchParams.set('limit', '5'); url.searchParams.set('permanent', 'true'); url.searchParams.set('access_token', token)
        const response = await fetch(url, { signal: controller.signal })
        if (!response.ok) throw new Error('Place search is unavailable. Check your Mapbox token and account settings.')
        const data = await response.json() as { features?: SearchFeature[] }
        setResults(data.features ?? [])
      } catch (reason) { if (!controller.signal.aborted) { setResults([]); setSearchError(reason instanceof Error ? reason.message : 'Place search is unavailable.') } } finally { if (!controller.signal.aborted) setSearching(false) }
    }, 350)
    return () => { window.clearTimeout(timeout); controller.abort() }
  }, [query, token])
  const chooseFeature = (feature: SearchFeature) => {
    const coords = feature.properties.coordinates ?? (feature.geometry?.coordinates ? { longitude: feature.geometry.coordinates[0], latitude: feature.geometry.coordinates[1] } : null)
    if (!coords) return
    const next: [number, number] = [coords.latitude, coords.longitude]
    const nextLabel = feature.properties.full_address || feature.properties.name || ''
    setPicked(next); setLabel(nextLabel); setQuery(nextLabel); setResults([])
    mapRef.current?.easeTo({ center: [next[1], next[0]], zoom: 15 })
    if (markerRef.current) markerRef.current.setLngLat([next[1], next[0]])
    else if (mapRef.current) markerRef.current = new mapboxgl.Marker({ color: '#39c98f' }).setLngLat([next[1], next[0]]).addTo(mapRef.current)
  }
  return <div className="modal-backdrop" onClick={onClose}><section className="location-picker" onClick={(event) => event.stopPropagation()}><header><span><MapPin size={15}/> Pick a spot</span><button className="icon-button" onClick={onClose} aria-label="Close map"><X size={17}/></button></header>{token && <div className="location-search"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search a street, place, or landmark"/><span>{searching ? 'Searching…' : 'Mapbox search'}</span>{searchError && <small className="location-search-error">{searchError}</small>}{results.length > 0 && <div className="location-results">{results.map((feature, index) => <button key={`${feature.properties.full_address}-${index}`} onClick={() => chooseFeature(feature)}><MapPin size={13}/><span>{feature.properties.full_address || feature.properties.name}</span></button>)}</div>}</div>}{token ? <div ref={host} className="location-map"/> : <div className="picker-config"><MapPin size={22}/><b>Mapbox needs a public token.</b><p>Add <code>VITE_MAPBOX_ACCESS_TOKEN</code> to .env to pick a point on the map. Or enter coordinates below.</p></div>}<div className="picker-controls"><label>Latitude<input type="number" step="any" min="-90" max="90" value={picked?.[0] ?? ''} onChange={(event) => { setPicked([Number(event.target.value), picked?.[1] ?? 0]); setLabel('') }} placeholder="Latitude"/></label><label>Longitude<input type="number" step="any" min="-180" max="180" value={picked?.[1] ?? ''} onChange={(event) => { setPicked([picked?.[0] ?? 0, Number(event.target.value)]); setLabel('') }} placeholder="Longitude"/></label><button className="button button-primary" disabled={!picked || !Number.isFinite(picked[0]) || !Number.isFinite(picked[1])} onClick={() => picked && onSave(picked, label)}><Check size={14}/> Use this place</button></div></section></div>
}
