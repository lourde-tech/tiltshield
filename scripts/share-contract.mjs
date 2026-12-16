// Run from the repository root. The JSON manifest also feeds the typed React helpers.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
export const BASE = 'https://www.tiltshieldusa.com'
export const routes = JSON.parse(readFileSync('src/share-routes.json', 'utf8'))
const standalone = ['/', '/distributors', '/privacy-policy', '/terms-of-use']
const sections = ['/product', '/how-it-works', '/benefits', '/industries', '/contact']
const required = [...standalone, ...sections]
assert.deepEqual(routes.map(r => r.path).sort(), required.sort(), 'Unexpected or missing public route')
for (const k of ['path', 'html', 'title', 'description', 'image', 'imageAlt']) {
  assert(routes.every(r => typeof r[k] === 'string' && r[k].trim()), 'Empty field ' + k)
  assert.equal(new Set(routes.map(r => r[k])).size, routes.length, 'Repeated field ' + k)
}
for (const r of routes) {
  const slug = r.path.slice(1)
  assert.equal(r.html, (slug || 'index') + '.html')
  assert.equal(r.sectionId, sections.includes(r.path) ? slug : undefined)
  assert.equal(r.indexable, standalone.includes(r.path))
  if (!slug) assert.equal(r.image, '/tiltshield-stacked-og.png')
  else assert.match(r.image, /^\/og\/tiltshield-[a-z0-9-]+-v[1-9]\d*\.(?:jpg|png)$/)
}
export const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
export const mime = r => r.image.endsWith('.png') ? 'image/png' : 'image/jpeg'
export function metadata(r) {
  const image = BASE + r.image
  return {
    description: r.description,
    robots: r.indexable ? 'index,follow' : 'noindex,follow',
    'og:title': r.title,
    'og:description': r.description,
    'og:url': BASE + r.path,
    'og:type': 'website',
    'og:site_name': 'TiltShield',
    'og:image': image,
    'og:image:type': mime(r),
    'og:image:width': '1200',
    'og:image:height': '630',
    'og:image:alt': r.imageAlt,
    'twitter:card': 'summary_large_image',
    'twitter:title': r.title,
    'twitter:description': r.description,
    'twitter:image': image,
    'twitter:image:alt': r.imageAlt
  }
}
