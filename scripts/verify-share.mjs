// Without an argument, test built files only. With a base URL, also test raw GETs.
// No JavaScript execution in pages. No API or form requests.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { BASE, routes, mime, metadata, esc } from './share-contract.mjs'

const target = process.argv[2] && new URL(process.argv[2])
if (target) assert(['http:', 'https:'].includes(target.protocol) && target.pathname === '/' && !target.search && !target.hash && !target.username && !target.password)
const digest = buf => createHash('sha256').update(buf).digest('hex')
const files = new Set(), pixels = new Set()
const expectedHome = 'c04f548528a2fed4fa187f4a3db4b3f0f6dfca79f9570b0224353f4a3f81d016'
const config = JSON.parse(await readFile('vercel.json', 'utf8'))
assert.equal(config.functions?.['api/distributors.ts']?.maxDuration, 30)
const fallback = config.rewrites.findIndex(r => r.source === '/((?!api/).*)' && r.destination === '/index.html')
assert(fallback > -1, 'Missing non-API SPA fallback')
const expectedKeys = ('description robots og:title og:description og:url og:type og:site_name og:image og:image:type og:image:width og:image:height og:image:alt twitter:card twitter:title twitter:description twitter:image twitter:image:alt').split(' ')
let appAssets
function tags(head, pattern) {
  return [...head.matchAll(pattern)].map(m => Object.fromEntries(
    [...m[0].matchAll(/\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)]
      .map(a => [a[1].toLowerCase(), a[2] ?? a[3] ?? a[4]])
  ))
}
function checkHead(html, r, local) {
  const headList = [...html.matchAll(/<head\b[^>]*>([\s\S]*?)<\/head>/gi)]
  assert.equal(headList.length, 1, r.path + ' head')
  const head = headList[0][1].replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  assert(!head.includes('data-tiltshield-share'))
  assert.deepEqual([...head.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)].map(m => m[1]), [esc(r.title)], r.path + ' title')
  const links = tags(head, /<link\b[^>]*>/gi)
  assert.deepEqual(links.filter(l => l.rel?.toLowerCase() === 'canonical').map(l => l.href), [BASE + r.path], r.path + ' canonical')
  const meta = tags(head, /<meta\b[^>]*>/gi)
  const want = metadata(r)
  assert.deepEqual(Object.keys(want).sort(), [...expectedKeys].sort())
  for (const key of expectedKeys) {
    const field = key.startsWith('og:') ? 'property' : 'name'
    const found = meta.filter(m => [m.name?.toLowerCase(), m.property?.toLowerCase()].includes(key))
    assert.equal(found.length, 1, r.path + ' count ' + key)
    assert.equal(found[0][field], key)
    assert.equal(found[0].content, esc(want[key]), r.path + ' ' + key)
  }
  assert.equal(want['og:url'], BASE + r.path)
  for (const k of ['og:image', 'twitter:image']) assert.equal(want[k], BASE + r.image)
  assert.equal(want['twitter:card'], 'summary_large_image')
  assert.equal(want['og:image:width'], '1200')
  assert.equal(want['og:image:height'], '630')
  assert.equal(want.robots, r.indexable ? 'index,follow' : 'noindex,follow')
  for (const name of ['tab.svg','tab.ico','apple.png']) {
    const rel = name === 'apple.png' ? 'apple-touch-icon' : 'icon'
    assert.equal(links.filter(l => l.href === '/tiltshield-stacked-' + name && l.rel === rel).length, 1)
  }
  if (local) {
    const refs = [...html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+\.(?:js|css))["']/g)].map(m => m[1]).sort()
    assert(refs.some(u => u.endsWith('.js')) && refs.some(u => u.endsWith('.css')), 'Missing Vite bundles')
    appAssets ??= refs
    assert.deepEqual(refs, appAssets, r.path + ' Vite asset mismatch')
  }
}
async function get(path, type) {
  const res = await fetch(new URL(path, target.origin), {redirect:'manual', signal:AbortSignal.timeout(15000)})
  assert.equal(res.status, 200, path + ' HTTP status')
  assert.equal(res.headers.get('content-type')?.split(';')[0].trim().toLowerCase(), type, path + ' MIME')
  return Buffer.from(await res.arrayBuffer())
}
for (const r of routes) {
  const paths = r.path === '/' ? ['/'] : [r.path, r.path + '/']
  for (const p of paths) {
    if (p === '/') continue
    const rules = config.rewrites.filter(rule => rule.source === p)
    assert.equal(rules.length, 1, p + ' rewrite count')
    assert(config.rewrites.indexOf(rules[0]) < fallback)
    assert.equal(rules[0].destination, '/' + r.html)
  }
  checkHead(await readFile('dist/' + r.html, 'utf8'), r, true)
  const bytes = await readFile('dist' + r.image)
  assert(bytes.length > 0 && bytes.length < 1_000_000, r.image + ' size')
  const sum = digest(bytes)
  assert.equal(sum, digest(await readFile('public' + r.image)), 'Built asset changed')
  if (r.path === '/') assert.equal(sum, expectedHome, 'Approved homepage card changed')
  assert(!files.has(sum), r.image + ' repeated file')
  files.add(sum)
  const image = sharp(bytes, {failOn:'warning'})
  const info = await image.metadata()
  assert.deepEqual([info.width,info.height,info.format,info.space],[1200,630,mime(r).split('/')[1],'srgb'])
  const rawSum = digest(await image.removeAlpha().raw().toBuffer())
  assert(!pixels.has(rawSum), r.image + ' repeated pixels')
  pixels.add(rawSum)
  if (target) {
    for (const p of paths) checkHead((await get(p,'text/html')).toString('utf8'),r,false)
    assert.equal(digest(await get(r.image,mime(r))),sum,r.image + ' HTTP bytes')
  }
  console.log('OK', r.path, r.image, bytes.length, sum.slice(0,12))
}
console.log('Verified', files.size, 'distinct previews.', target ? 'Checked raw HTTP including slash variants.' : 'Local dist only.')
