// Generate runtime notices from the installed, lockfile-matched packages.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import process from 'node:process'
import { URL, fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('.', import.meta.url))
const read = path => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n').trim()
const { packages } = JSON.parse(read('package-lock.json'))
const sections = [
  'Catppuccin Startpage\n\n' + read('CATPPUCCIN-STARTPAGE-LICENSE'),
  'Link icons\n\n' + read('src/assets/link-icons/LICENSE'),
]
for (const [path, spec] of Object.entries(packages)) {
  if (!path || spec.dev) continue
  if (!path.startsWith('node_modules/') || path.split('/').includes('..')) throw new Error('Unexpected package path')
  const pkg = JSON.parse(read(join(path, 'package.json')))
  if (pkg.version !== spec.version) throw new Error('Run npm ci before generating notices')
  const names = readdirSync(join(root, path)).filter(n => /^(licen[cs]e|notice|copying)([.-].+)?$/i.test(n)).sort()
  // The npm tarball omits https://github.com/lddubeau/saxes/blob/v6.0.0/LICENSE
  if (!names.length && pkg.name === 'saxes' && pkg.version === '6.0.0') {
    sections.push('saxes 6.0.0\n\n' + read('src/assets/saxes/LICENSE'))
    continue
  }
  if (!names.length) throw new Error('Missing license for ' + pkg.name)
  sections.push([pkg.name + ' ' + pkg.version, ...names.map(n => read(join(path, n)))].join('\n\n'))
}
const output = sections.join('\n\n' + '='.repeat(72) + '\n\n').replace(/[ \t]+$/gm, '') + '\n'
const target = 'public/licenses/third-party.txt'
if (process.argv.includes('--check')) {
  if (read(target) !== output.trim()) throw new Error('Run node third-party.mjs and review updated notices')
} else {
  writeFileSync(join(root, target), output)
}
