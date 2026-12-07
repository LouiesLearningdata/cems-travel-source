import L from 'leaflet'
import { t } from '@/i18n'
import type { TileConfig } from '@/utils/mapTile'

/** Leaflet tile-layer options for a resolved base map. */
export function tileLayerOptions(cfg: TileConfig): L.TileLayerOptions {
  const options: L.TileLayerOptions = { attribution: cfg.attribution, maxZoom: cfg.maxZoom }
  if (cfg.subdomains !== undefined) options.subdomains = cfg.subdomains
  if (cfg.tileSize !== undefined) options.tileSize = cfg.tileSize
  if (cfg.zoomOffset !== undefined) options.zoomOffset = cfg.zoomOffset
  return options
}

/** Colour of the "my location" accuracy circle; the dot itself is styled by `<classPrefix>-me-dot`. */
const LOCATION_COLOR = '#1d7afc'

/**
 * Draw the accuracy circle and dot for the user's position into `layer`.
 * `classPrefix` keeps each map's own dot CSS (e.g. `it` → `.it-me-wrap` / `.it-me-dot`).
 */
export function drawMyLocation(layer: L.LayerGroup, fix: { lat: number; lon: number; accuracy: number }, classPrefix: string, interactive = true): void {
  L.circle([fix.lat, fix.lon], {
    radius: Math.max(fix.accuracy, 60),
    color: LOCATION_COLOR,
    weight: 1,
    fillColor: LOCATION_COLOR,
    fillOpacity: 0.12,
  }).addTo(layer)
  const label = t('我的位置', 'My location')
  L.marker([fix.lat, fix.lon], {
    icon: L.divIcon({
      className: `${classPrefix}-me-wrap`,
      html: `<div class="${classPrefix}-me-dot"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    }),
    zIndexOffset: 1000,
    ...(interactive ? {} : { interactive: false, keyboard: false }),
  })
    .bindTooltip(fix.accuracy ? `${label} (±${Math.round(fix.accuracy)} m)` : label, { direction: 'top', offset: [0, -12] })
    .addTo(layer)
}
