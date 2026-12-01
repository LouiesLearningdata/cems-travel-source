/** English Google basemaps shared by the production app and presentation. */
import { BASE_MAP_KEY } from '@/constants'
import { GOOGLE_KEY, getTileSession } from '@/utils/googlemaps'

export interface TileConfig {
  url: string
  attribution: string
  maxZoom: number
  subdomains?: string[] | string
  tileSize?: number
  zoomOffset?: number
}
export type TileTheme = 'light' | 'dark'
export type TileProvider = 'google-roadmap' | 'google-satellite'
export interface TileProviderMeta {
  id: TileProvider
  label: string
  overseas: boolean
}
export const TILE_PROVIDERS: TileProviderMeta[] = [
  { id: 'google-roadmap', label: 'Google Maps (English)', overseas: true },
  { id: 'google-satellite', label: 'Google Satellite', overseas: true },
]
export function availableProviders(): TileProviderMeta[] { return TILE_PROVIDERS.map(p=>({...p})) }
export function defaultTileProvider(): TileProvider { return 'google-roadmap' }

/** Replace retired saved providers so an old browser cannot bring them back. */
export function getTileProvider(): TileProvider {
  const fallback=defaultTileProvider()
  try {
    const saved=localStorage.getItem(BASE_MAP_KEY)
    if(TILE_PROVIDERS.some(p=>p.id===saved)) return saved as TileProvider
    if(saved)localStorage.setItem(BASE_MAP_KEY,fallback)
  } catch { /* A map can still load without persistent preferences. */ }
  return fallback
}
export function setTileProvider(provider: TileProvider): void {
  const value=TILE_PROVIDERS.some(p=>p.id===provider)?provider:defaultTileProvider()
  try { localStorage.setItem(BASE_MAP_KEY,value) } catch { /* Optional preference. */ }
}
export async function resolveTileConfig(_theme: TileTheme, provider: TileProvider): Promise<{cfg:TileConfig;used:TileProvider}> {
  const selected=TILE_PROVIDERS.some(p=>p.id===provider)?provider:defaultTileProvider()
  const session=await getTileSession(selected==='google-satellite'?'satellite':'roadmap')
  if(!session)throw new Error('The English basemap is unavailable. Check the connection and try again.')
  return { cfg: {
    url:`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${session}&key=${GOOGLE_KEY}`,
    attribution:'&copy; <a href="https://maps.google.com">Google</a> · Google Maps Platform',
    maxZoom:21,
  },used:selected }
}
