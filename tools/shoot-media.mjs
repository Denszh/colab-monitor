#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import { extname, join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const MEDIA_DIR = join(ROOT, 'media')
const CHROME = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
].find((p) => existsSync(p))

if (!CHROME) {
  console.error('No Chrome/Chromium/Edge executable found.')
  process.exit(1)
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
}

mkdirSync(MEDIA_DIR, { recursive: true })
const profileDir = mkdtempSync(join(os.tmpdir(), 'colab-monitor-chrome-'))

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0]
  const safeRel = urlPath.replace(/^\/+/, '')
  const filePath = resolve(ROOT, safeRel)
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403)
    res.end('Forbidden')
    return
  }
  try {
    const body = readFileSync(filePath)
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end('Not found')
  }
})

await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
const { port } = server.address()
const base = `http://127.0.0.1:${port}`

function runChrome(args) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', rejectRun)
    child.on('close', (code) => {
      if (code === 0) resolveRun()
      else rejectRun(new Error(`Chrome exited ${code}: ${stderr.slice(-400)}`))
    })
  })
}

async function shoot(page, outName, width, height, scale = 1, transparent = false) {
  const outFile = join(MEDIA_DIR, outName)
  await runChrome([
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--force-prefers-reduced-motion',
    `--user-data-dir=${profileDir}`,
    `--window-size=${width},${height}`,
    `--force-device-scale-factor=${scale}`,
    ...(transparent ? ['--default-background-color=00000000'] : []),
    '--virtual-time-budget=4000',
    `--screenshot=${outFile}`,
    `${base}/tools/preview/${page}`
  ])
  const kb = Math.round(statSync(outFile).size / 1024)
  console.log(`✓ ${outName} (${width * scale}x${height * scale}, ${kb} KB)`)
}

try {
  await shoot('icon.html', 'icon.png', 512, 512, 1, true)
  await shoot('cover.html', 'cover.png', 1600, 1000, 1, false)
  await shoot('screenshot.html?theme=dark&scene=overview', 'screenshot-dark.png', 1280, 800, 2, false)
  await shoot('screenshot.html?theme=light&scene=overview', 'screenshot-light.png', 1280, 800, 2, false)
  await shoot('screenshot.html?theme=dark&scene=trends', 'screenshot-trends.png', 1280, 800, 2, false)
} finally {
  server.close()
  rmSync(profileDir, { recursive: true, force: true })
}
