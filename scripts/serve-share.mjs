// Local-only preview. Reproduce the audited static rewrites without starting a backend.
import { createServer } from 'node:http'
import { readFile, realpath } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
const root = await realpath('dist')
const { rewrites } = JSON.parse(await readFile('vercel.json', 'utf8'))
const types = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png',
  '.webp': 'image/webp', '.avif': 'image/avif', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.json': 'application/json', '.mp4': 'video/mp4', '.txt': 'text/plain'
}
createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw Error()
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    if (path === '/api' || path.startsWith('/api/')) throw Error()
    const route = rewrites.find(rule => rule.source === path)
    const file = path === '/' ? '/index.html' : route?.destination ?? path
    const absolute = await realpath(resolve(root, '.' + file))
    if (!absolute.startsWith(root + sep)) throw Error()
    const bytes = await readFile(absolute)
    res.writeHead(200, {'Content-Type': types[extname(absolute)] || 'application/octet-stream', 'Cache-Control': 'no-store'})
    res.end(req.method === 'GET' ? bytes : undefined)
  } catch {
    res.writeHead(404)
    res.end()
  }
}).listen(4178, '127.0.0.1', () => console.log('Static previews on http://127.0.0.1:4178 (no API)'))
