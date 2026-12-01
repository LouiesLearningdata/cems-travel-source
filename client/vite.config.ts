import { defineConfig, loadEnv, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

/**
 * 本地开发用的行政区边界接口（与线上 netlify/functions/boundary.mjs 行为一致）。
 *
 * 为什么不用 server.proxy：geoBoundaries 要先查元数据、再取几何，两步请求一次代理做不完，
 * 而前端必须拿到的就是最终的 FeatureCollection（否则本地和线上返回结构不一致）。
 */
function boundaryDevApi(): Plugin {
  return {
    name: 'boundary-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/geo/boundary', async (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.end(JSON.stringify(body))
        }
        const iso = (new URLSearchParams((req.url || '').split('?')[1] || '').get('iso') || '')
          .trim()
          .toUpperCase()
        if (!/^[A-Z]{3}$/.test(iso)) return send(400, { error: 'iso 参数非法' })

        try {
          const metaRes = await fetch(`https://www.geoboundaries.org/api/current/gbOpen/${iso}/ADM1/`)
          if (!metaRes.ok) throw new Error(`元数据 ${metaRes.status}`)
          const meta = (await metaRes.json()) as { simplifiedGeometryGeoJSON?: string; gjDownloadURL?: string }
          const url = meta.simplifiedGeometryGeoJSON || meta.gjDownloadURL
          if (!url) throw new Error('无下载地址')
          const geoRes = await fetch(url)
          if (!geoRes.ok) throw new Error(`几何 ${geoRes.status}`)
          const geo = (await geoRes.json()) as { features?: any[] }
          const features = (geo.features ?? [])
            .filter((f) => f?.geometry && Array.isArray(f.geometry.coordinates))
            .map((f) => ({
              type: 'Feature',
              properties: { shapeName: f.properties?.shapeName ?? '', shapeISO: f.properties?.shapeISO ?? '' },
              geometry: f.geometry,
            }))
          if (!features.length) throw new Error('无行政区数据')
          send(200, { type: 'FeatureCollection', features })
        } catch (error) {
          server.config.logger.info(`[boundary] ${iso} 拉取失败: ${(error as Error).message}`)
          send(502, { error: (error as Error).message })
        }
      })
    },
  }
}

/**
 * 本地开发用的瑞士山区天气接口（与线上 netlify/functions/mountain-weather.mjs 行为一致，
 * 两者都复用 src/server/mountainWeatherCore.mjs，避免本地与线上口径不一致）。
 */
function mountainWeatherDevApi(): Plugin {
  return {
    name: 'mountain-weather-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/mountain/weather', async (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.end(JSON.stringify(body))
        }
        const resort = (new URLSearchParams((req.url || '').split('?')[1] || '').get('resort') || '').trim()
        if (!resort) return send(400, { error: '缺少 resort 参数' })

        try {
          // @ts-expect-error 运行时模块（.mjs），无类型声明
          const mod = await server.ssrLoadModule('/src/server/mountainWeatherCore.mjs')
          const data = await mod.getMountainWeather(resort)
          if (data?.error) return send(404, data)
          send(200, data)
        } catch (error) {
          server.config.logger.info(`[mountain-weather] ${resort} 失败: ${(error as Error).message}`)
          send(502, { error: (error as Error).message, source: 'unavailable' })
        }
      })
    },
  }
}

/** Share the exact production handler with local development. */
function routeWeatherDevApi(): Plugin {
  return {
    name: 'route-weather-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/route-weather', async (req, res) => {
        try {
          const module = await server.ssrLoadModule('/netlify/functions/route-weather.mts')
          const result: Response = await module.default(new Request('http://localhost/api/route-weather' + (req.url || ''), { method: req.method || 'GET' }))
          res.statusCode = result.status
          result.headers.forEach((value, key) => res.setHeader(key, value))
          res.end(await result.text())
        } catch {
          res.statusCode = 502
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: '路线天气暂不可用' }))
        }
      })
    },
  }
}


/** Isolated password preview; this adapter is never selected for a production build. */
function localPreviewApi():Plugin {
 let active=false
 return{name:'local-preview-data',enforce:'pre',configResolved(config){active=config.command==='serve'&&process.env.VITE_LOCAL_PREVIEW==='true';if(active)config.server.fs.deny.push('**/server/data/**','**/server/local-preview/**','**/.build/**','**/.deploy/**')},resolveId(source,importer){if(active&&(source==='@/utils/cloudbase'||source.replace(/\.ts$/,'')===fileURLToPath(new URL('./src/utils/cloudbase',import.meta.url))||source==='./cloudbase'&&importer?.includes('/src/utils/')))return fileURLToPath(new URL('./src/utils/localPreviewCloudbase.ts',import.meta.url))}}
}

export default defineConfig(({ mode }) => ({
  plugins: [localPreviewApi(),vue(), boundaryDevApi(), mountainWeatherDevApi(), routeWeatherDevApi()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    fs: { allow: ['..'] },
    proxy: {
      '/api/directions': { target:loadEnv(mode, process.cwd(), 'CEMS_').CEMS_MAP_PROXY_ORIGIN || 'http://127.0.0.1:8888', changeOrigin:true },
      // 本地开发：地理编码同源请求转发到本地后端（线上由 Netlify Function 代理）
      '/api/geo/search': {
        target: 'http://localhost:8787',
        changeOrigin: true,
      },
      // Reuse the deployed Places/photo handler for local previews, including the demo.
      // This keeps photo attribution identical without requiring a local Agent server.
      '/api/places': {
        target: loadEnv(mode, process.cwd(), 'CEMS_').CEMS_MAP_PROXY_ORIGIN || 'http://127.0.0.1:8888',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
  },
}))
