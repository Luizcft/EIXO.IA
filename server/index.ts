import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

// Carrega o .env antes de qualquer módulo do servidor ler process.env
const envFile = path.join(ROOT, '.env')
if (fs.existsSync(envFile)) {
  try {
    process.loadEnvFile(envFile)
  } catch (error) {
    console.warn('[env] não foi possível carregar o .env:', (error as Error).message)
  }
}

const { default: express } = await import('express')
const { api } = await import('./routes')
const { ensureAdminUser } = await import('./auth')
const { listProvidersForAdmin } = await import('./providers')
const { DATA_DIR } = await import('./db')
const { reconcileOrphanVideos } = await import('./videos')

ensureAdminUser()
reconcileOrphanVideos()

const app = express()
app.disable('x-powered-by')

app.use('/api', api)

// Frontend compilado (produção): sirva dist/ quando existir
const distDir = path.join(ROOT, 'dist')
const indexHtml = path.join(distDir, 'index.html')
if (fs.existsSync(indexHtml)) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }))
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    if (req.path.startsWith('/api')) return next()
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(indexHtml)
  })
} else {
  app.get('/', (_req, res) => {
    res
      .status(200)
      .type('text/plain; charset=utf-8')
      .send(
        'Eixo.IA — API em execução.\n\n' +
          'Para usar o app em desenvolvimento, rode "npm run dev" e abra http://localhost:5173.\n' +
          'Para servir o frontend por aqui, rode "npm run build" e reinicie o servidor.\n',
      )
  })
}

const port = Number(process.env.PORT || 8787)
const server = app.listen(port, () => {
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@eixo.ia'
  const adminPassword = process.env.ADMIN_PASSWORD || 'eixoia-admin'
  console.log('')
  console.log('  Eixo.IA — Todos os modelos de IA em um só lugar')
  console.log(`  API:      http://localhost:${port}/api`)
  console.log(`  Login:    http://localhost:${port}/auth`)
  console.log(`  Admin:    ${adminEmail} / ${adminPassword}`)
  console.log(`  Dados:    ${DATA_DIR}`)
  const providers = listProvidersForAdmin()
  const ready = providers.filter((p) => p.enabled && p.has_key).map((p) => p.name)
  console.log(`  Provedores com chave: ${ready.length ? ready.join(', ') : 'nenhum (configure em Admin > Provedores ou no .env)'}`)
  console.log('')
})

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`A porta ${port} já está em uso. Defina outra porta em PORT (arquivo .env).`)
    process.exit(1)
  }
  throw error
})

function shutdown() {
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1500).unref()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
