import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Fingerprint of a folder of sprites: changes when any file is added, removed, renamed or repainted.
 * vite.config.ts puts it in every sprite address (?v=...), so neither the browser nor the service
 * worker can answer with a copy from before a deploy.
 */
export function spritesVersion(dir: string): string {
  const hash = createHash('sha256');
  for (const file of readdirSync(dir).sort()) hash.update(file).update('\0').update(readFileSync(join(dir, file)));
  return hash.digest('hex').slice(0, 10);
}
