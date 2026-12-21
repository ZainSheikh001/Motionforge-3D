// Lets Node import the frontend's src files as-is: they use Vite-style extensionless
// specifiers ('./constants'), which plain Node ESM rejects, and React components are .jsx
// (transformed with sucrase — already a dev dependency — for the component tests).
import { register } from 'node:module'

register('data:text/javascript,' + encodeURIComponent(`
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
const require = createRequire(${JSON.stringify(import.meta.url)})

export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context)
  } catch (err) {
    if (specifier.startsWith('.') && !/\\.[cm]?jsx?$/.test(specifier)) {
      try { return await next(specifier + '.js', context) } catch { return next(specifier + '.jsx', context) }
    }
    throw err
  }
}

export async function load(url, context, next) {
  if (!url.endsWith('.jsx')) return next(url, context)
  const { transform } = require('sucrase')
  const src = await readFile(new URL(url), 'utf8')
  const { code } = transform(src, { transforms: ['jsx'], jsxRuntime: 'automatic', production: true, filePath: url })
  return { format: 'module', source: code, shortCircuit: true }
}
`), import.meta.url)
