// Electron main process for Eixo.IA.
// Starts the Express API (tsx) and loads the app served by the API on port 8787.
import { app, BrowserWindow } from 'electron'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { spawn } from 'node:child_process'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')

function startServer() {
  const tsxCli = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  const server = spawn(process.execPath, [tsxCli, path.join(ROOT, 'server', 'index.ts')], {
    cwd: ROOT,
    stdio: 'inherit',
  })
  server.on('exit', () => app.quit())
}

async function waitForServer(url, timeout = 20000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    try {
      const res = await fetch(url)
      if (res.ok) return true
    } catch {
      /* ainda não está no ar */
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return false
}

async function main() {
  await app.whenReady()
  startServer()
  const ready = await waitForServer('http://localhost:8787/api/health')
  if (!ready) {
    app.quit()
    return
  }
  const win = new BrowserWindow({ width: 1440, height: 900 })
  win.loadURL('http://localhost:8787')
}

void main()
