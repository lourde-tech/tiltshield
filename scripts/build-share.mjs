import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { BASE, routes, metadata, esc } from './share-contract.mjs'

// Exactly one build slot in the authored template. Never re-parse a modified page.
const template = await readFile('dist/index.html', 'utf8')
const slot = /<title\s+data-tiltshield-share=(?:"v1"|'v1'|v1)\s*>[^<]*<\/title>/gi
assert.equal([...template.matchAll(slot)].length, 1, 'Run Vite first and check the single title slot')
for (const r of routes) {
  const head = [
    '<title>' + esc(r.title) + '</title>',
    '<link rel="canonical" href="' + esc(BASE + r.path) + '" />',
    ...Object.entries(metadata(r)).map(([name, value]) =>
      '<meta ' + (name.startsWith('og:') ? 'property' : 'name') +
      '="' + name + '" content="' + esc(value) + '" />')
  ].join('\n    ')
  await writeFile('dist/' + r.html, template.replace(slot, () => head))
}
console.log('Wrote ' + routes.length + ' static route documents from one Vite build.')
