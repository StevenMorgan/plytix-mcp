/**
 * Fork policy: which tools the stdio server may register.
 *
 * Applied inside registerTool, so tools added upstream are covered without
 * per-file edits. Specific to StevenMorgan/plytix-mcp. The Worker builds its
 * own tool list and is NOT covered.
 *
 *  - PLYTIX_READ_ONLY=1             only tools annotated readOnlyHint; overrides the rest
 *  - PLYTIX_ALLOW_DELETE=1          registers products_delete
 *  - PLYTIX_ALLOW_CATALOG_DELETE=1  registers every other *_delete tool
 *  - PLYTIX_ALLOW_BULK=1            registers tools that write attributes without
 *                                   the validation products_set_attribute applies
 */
import { toolAnnotations } from './tool-annotations.js';

type Env = Record<string, string | undefined>;

const UNVALIDATED_BULK = new Set([
  'products_batch_update',
  'products_batch_update_manifest',
  'products_bulk_update',
]);

export function toolAllowed(name: string, env: Env = nodeEnv()): boolean {
  if (toolAnnotations(name).readOnlyHint) return true;
  if (env.PLYTIX_READ_ONLY === '1') return false;
  if (name === 'products_delete') return env.PLYTIX_ALLOW_DELETE === '1';
  if (name.endsWith('_delete')) return env.PLYTIX_ALLOW_CATALOG_DELETE === '1';
  if (UNVALIDATED_BULK.has(name)) return env.PLYTIX_ALLOW_BULK === '1';
  return true;
}

/** `process.env` without a Node type dependency, so the Worker build still type-checks. */
function nodeEnv(): Env {
  return (globalThis as { process?: { env?: Env } }).process?.env ?? {};
}
