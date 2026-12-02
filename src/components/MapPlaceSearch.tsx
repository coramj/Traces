import { useEffect, useState } from 'react'
import { LoaderCircle, MapPin, Search } from 'lucide-react'

export type MapPlace = { label: string; latitude: number; longitude: number }
type Feature = { geometry?: { coordinates?: [number, number] }; properties?: { name?: string; full_address?: string; place_formatted?: string } }
type Props = { query: string; onQueryChange: (value: string) => void; onChoose: (place: MapPlace) => void }

export function MapPlaceSearch({ query, onQueryChange, onChoose }: Props) {
  const token = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN
  const [results, setResults] = useState<MapPlace[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const text = query.trim()
    if (!token || text.length < 3) { setResults([]); setError(''); setLoading(false); return }
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setError('')
      try {
        const url = new URL('https://api.mapbox.com/search/geocode/v6/forward')
        url.searchParams.set('q', text)
        url.searchParams.set('autocomplete', 'true')
        url.searchParams.set('limit', '5')
        url.searchParams.set('types', 'place,locality,neighborhood,address,poi')
        url.searchParams.set('access_token', token)
        const response = await fetch(url, { signal: controller.signal })
        if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'Map search is not enabled for this token.' : 'Place search is temporarily unavailable.')
        const data = await response.json() as { features?: Feature[] }
        setResults((data.features ?? []).flatMap((feature) => {
          const coordinates = feature.geometry?.coordinates
          if (!coordinates || coordinates.length < 2) return []
          const label = feature.properties?.full_address || [feature.properties?.name, feature.properties?.place_formatted].filter(Boolean).join(', ')
          if (!label) return []
          return [{ label, longitude: coordinates[0], latitude: coordinates[1] }]
        }))
      } catch (reason) {
        if (controller.signal.aborted) return
        setResults([])
        setError(reason instanceof Error ? reason.message : 'Place search is temporarily unavailable.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 320)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [query, token])

  return <div className="map-place-search">
    <label className="map-search"><Search size={14}/><input aria-label="Search places and memories" value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Search a place or memory…"/><span className="map-search-status">{loading ? <LoaderCircle size={12} className="oauth-spinner"/> : null}</span></label>
    {results.length > 0 && <div className="map-place-results" role="listbox" aria-label="Map search results">{results.map((place) => <button key={`${place.label}:${place.longitude}:${place.latitude}`} role="option" aria-selected="false" onClick={() => { onChoose(place); setResults([]) }}><MapPin size={14}/><span>{place.label}</span></button>)}<small>Powered by Mapbox</small></div>}
    {error && <div className="map-place-error" role="status">{error}</div>}
  </div>
}
