// Lets plain `node` run this workspace's TypeScript sources in production,
// so the runtime needs neither tsx nor esbuild's native binary.
//
// Node (>= 22.18 / 24) strips TypeScript types on its own, but it resolves
// imports the ESM way: a relative specifier must name the exact file. The
// sources are written for `moduleResolution: "bundler"` and import
// `./foo` / `./dir` without an extension, so this hook maps such a
// specifier to `./foo.ts`, `./foo.tsx`, `./dir/index.ts` or
// `./dir/index.tsx`, and `./foo.js` to `./foo.ts`, when that file exists.
// Everything else goes to Node's own resolver untouched.
//
// Usage: node --import <this file> src/main.ts
//
// The code it runs must be erasable TypeScript (no enums, namespaces or
// constructor parameter properties) and must mark type-only imports with
// `type`; the runtime packages' tsconfigs enforce both with
// `erasableSyntaxOnly` and `verbatimModuleSyntax`.
import { registerHooks } from 'node:module';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CANDIDATE_SUFFIXES = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

/** @param {URL} url */
function isFile(url) {
  try {
    return statSync(fileURLToPath(url)).isFile();
  } catch {
    return false;
  }
}

/** @param {URL} base @returns {URL | null} */
function findTypeScriptFile(base) {
  if (isFile(base)) {
    return null;
  }
  for (const suffix of CANDIDATE_SUFFIXES) {
    const candidate = new URL(base.href + suffix);
    if (isFile(candidate)) {
      return candidate;
    }
  }
  if (base.pathname.endsWith('.js')) {
    const candidate = new URL(`${base.href.slice(0, -'.js'.length)}.ts`);
    if (isFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    const relative = specifier.startsWith('./') || specifier.startsWith('../') || specifier.startsWith('/');
    if (relative && context.parentURL?.startsWith('file:')) {
      const found = findTypeScriptFile(new URL(specifier, context.parentURL));
      if (found) {
        return nextResolve(found.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
