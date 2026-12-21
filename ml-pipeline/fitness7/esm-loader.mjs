// Lets Node import the frontend's src/utils files as-is: they use Vite-style
// extensionless specifiers ('./constants'), which plain Node ESM rejects.
import { register } from 'node:module'

register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context)
  } catch (err) {
    if (specifier.startsWith('.') && !/\\.[cm]?js$/.test(specifier)) {
      return next(specifier + '.js', context)
    }
    throw err
  }
}
`), import.meta.url)
