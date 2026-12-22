import { afterEach, describe, expect, it, vi } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { adminTools } from '../catalog-admin.js';
import { detailTools } from '../catalog-detail.js';
import { catalogReads } from '../catalog-reads.js';
import { PlytixClient } from '../client.js';
import { familyTools } from '../family-levels.js';
import { toolAnnotations } from '../tool-annotations.js';
import { registerAssetTools } from '../tools/assets.js';
import { registerAttributeTools } from '../tools/attributes.js';
import { registerCategoryTools } from '../tools/categories.js';
import { registerFamilyTools } from '../tools/families.js';
import { registerIdentifierTools } from '../tools/identifier.js';
import { registerProductAttributeTools } from '../tools/product-attributes.js';
import { registerProductTools } from '../tools/products.js';
import { registerRelationshipTools } from '../tools/relationships.js';
import { registerVariantTools } from '../tools/variants.js';

const SWITCHES = [
  'PLYTIX_READ_ONLY',
  'PLYTIX_ALLOW_DELETE',
  'PLYTIX_ALLOW_CATALOG_DELETE',
  'PLYTIX_ALLOW_BULK',
];
const BULK = ['products_batch_update', 'products_batch_update_manifest', 'products_bulk_update'];

type Handler = (args: Record<string, unknown>) => Promise<{ isError?: boolean }>;
type Registered = { description: string; inputSchema: Record<string, unknown>; handler: Handler };

/** Register everything src/index.ts registers, with only the given switches set. */
function register(on: string[] = [], client = {} as PlytixClient): Map<string, Registered> {
  for (const name of SWITCHES) vi.stubEnv(name, on.includes(name) ? '1' : '');
  const tools = new Map<string, Registered>();
  const server = {
    registerTool: (name: string, def: Omit<Registered, 'handler'>, handler: Handler) =>
      tools.set(name, { ...def, handler }),
  } as unknown as McpServer;
  for (const tool of [...familyTools, ...catalogReads, ...adminTools, ...detailTools]) {
    tool.register(server, client);
  }
  registerProductTools(server, client);
  registerFamilyTools(server, client);
  registerAttributeTools(server, client);
  registerAssetTools(server, client);
  registerCategoryTools(server, client);
  registerVariantTools(server, client);
  registerProductAttributeTools(server, client);
  registerRelationshipTools(server, client);
  registerIdentifierTools(server);
  return tools;
}

const deletes = (tools: Map<string, Registered>) =>
  [...tools.keys()].filter((name) => name.endsWith('_delete')).sort();
const bulk = (tools: Map<string, Registered>) => BULK.filter((name) => tools.has(name));

afterEach(() => vi.unstubAllEnvs());

describe('fork tool policy', () => {
  it('registers no delete or unvalidated bulk tools by default', () => {
    const tools = register();
    expect(deletes(tools)).toEqual([]);
    expect(bulk(tools)).toEqual([]);
    expect(tools.has('products_set_attribute')).toBe(true);
  });

  it('PLYTIX_ALLOW_DELETE enables product deletes only', () => {
    expect(deletes(register(['PLYTIX_ALLOW_DELETE']))).toEqual(['products_delete']);
  });

  it('PLYTIX_ALLOW_CATALOG_DELETE enables the other deletes, not products_delete', () => {
    const names = deletes(register(['PLYTIX_ALLOW_CATALOG_DELETE']));
    expect(names).toEqual(expect.arrayContaining(['attributes_delete', 'categories_delete', 'families_delete']));
    expect(names).not.toContain('products_delete');
  });

  it('PLYTIX_ALLOW_BULK enables the unvalidated bulk writers', () => {
    expect(bulk(register(['PLYTIX_ALLOW_BULK']))).toEqual(BULK);
  });

  it('PLYTIX_READ_ONLY leaves only read tools, whatever else is set', () => {
    const names = [...register(SWITCHES).keys()];
    expect(names).toContain('products_search');
    expect(names.filter((name) => !toolAnnotations(name).readOnlyHint)).toEqual([]);
  });
});

describe('fork tool changes', () => {
  it('products_update changes the SKU and does not accept attributes', async () => {
    const updateProduct = vi.fn(async () => ({ data: [{ id: 'p1', sku: 'NEW' }] }));
    const tool = register([], { updateProduct } as unknown as PlytixClient).get('products_update')!;
    expect(Object.keys(tool.inputSchema).sort()).toEqual(['label', 'product_id', 'sku', 'status']);

    await tool.handler({ product_id: 'p1', sku: 'NEW' });
    expect(updateProduct).toHaveBeenCalledWith('p1', { sku: 'NEW' });

    updateProduct.mockClear();
    const refused = await tool.handler({ product_id: 'p1', attributes: { colour: 'red' } });
    expect(refused.isError).toBe(true);
    expect(updateProduct).not.toHaveBeenCalled();
  });

  it.each([
    ['products_delete', 'WARNING'],
    ['products_assign_family', 'WARNING'],
    ['families_unlink_attribute', 'WARNING'],
    ['variants_resync', 'WARNING'],
    ['assets_update', 'NOTE'],
  ])('%s keeps its warning', (name, marker) => {
    expect(register(['PLYTIX_ALLOW_DELETE']).get(name)!.description).toContain(marker);
  });
});
