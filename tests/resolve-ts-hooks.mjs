import fs from 'node:fs';
import module from 'node:module';
import { fileURLToPath } from 'node:url';

/**
 * Permite que `node --test` resuelva imports TypeScript ESM estándar con extensión `.js`
 * (requeridos por Node ESM y Vercel Functions) hacia sus archivos fuente `.ts`,
 * además de imports sin extensión o `.json` propios de Vite en `src/`.
 */
module.registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (specifier.startsWith('./') || specifier.startsWith('../')) {
        if (specifier.endsWith('.js')) {
          return nextResolve(specifier.slice(0, -3) + '.ts', context);
        }
        if (!/\.(ts|tsx|mjs|cjs|json)$/i.test(specifier)) {
          return nextResolve(specifier + '.ts', context);
        }
      }
      throw err;
    }
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.json') && !context.importAttributes?.type) {
      const raw = fs.readFileSync(fileURLToPath(url), 'utf8');
      return {
        format: 'module',
        source: `export default ${raw};`,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});
