/**
 * Lets a Node script import the app's TypeScript modules as they are.
 *
 * Node strips the types by itself, but the app's modules import each other
 * without an extension ("./freeplay"), which only a bundler resolves. This
 * hook retries such an import with ".ts". Import this file first, then load
 * the app module with a dynamic `await import(...)`.
 *
 * Only needed for modules that import others: text.ts and lyrics.ts are
 * import-free and the build imports them directly.
 */
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (e) {
      const relative = specifier.startsWith('./') || specifier.startsWith('../')
      if (e?.code !== 'ERR_MODULE_NOT_FOUND' || !relative) throw e
      return nextResolve(specifier + '.ts', context)
    }
  },
})
