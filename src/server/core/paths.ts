import path from 'node:path';
import fs from 'node:fs';
import type { Env } from './env.js';

export class PathGuardError extends Error {
  readonly code = 'PATH_OUTSIDE_SCOPE';
}

/**
 * Canonicalises a user-supplied path and guarantees it is inside one of the
 * configured allowed roots. Resolves symlinks to prevent escapes (SEC-006).
 */
export function resolveWithinRoots(env: Env, inputPath: string, opts: { mustExist?: boolean } = {}): string {
  if (inputPath.includes('\0')) throw new PathGuardError('NUL byte in path');
  const candidate = path.isAbsolute(inputPath) ? inputPath : path.resolve(env.allowedRoots[0] ?? env.dataDir, inputPath);
  // Resolve symlinks of the deepest existing ancestor, then re-append the remainder.
  let existing = candidate;
  const remainder: string[] = [];
  while (!fs.existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    remainder.unshift(path.basename(existing));
    existing = parent;
  }
  let canonical: string;
  try {
    canonical = path.resolve(fs.realpathSync(existing), ...remainder);
  } catch {
    canonical = path.resolve(candidate);
  }
  const inside = env.allowedRoots.some((root) => {
    const realRoot = fs.existsSync(root) ? fs.realpathSync(root) : path.resolve(root);
    return canonical === realRoot || canonical.startsWith(realRoot + path.sep);
  });
  if (!inside) throw new PathGuardError(`Path outside allowed scope: ${canonical}`);
  if (opts.mustExist && !fs.existsSync(canonical)) throw new Error(`Path does not exist: ${canonical}`);
  return canonical;
}

export function isWithinRoots(env: Env, p: string): boolean {
  try {
    resolveWithinRoots(env, p);
    return true;
  } catch {
    return false;
  }
}
