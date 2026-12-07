import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// server/src/lib or server/dist/lib -> repo root is three levels up
export const repoRoot = path.resolve(here, '../../..');
export const seedPath = (name: string): string => path.join(repoRoot, 'seed', name);
