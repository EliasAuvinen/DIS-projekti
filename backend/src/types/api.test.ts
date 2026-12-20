/** The frontend keeps a copy of api.ts; this test fails if someone edits one side only. */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const backendFile = new URL('./api.ts', import.meta.url);
const frontendFile = new URL('../../../frontend/src/api/types.ts', import.meta.url);

describe('shared API types', () => {
  it.skipIf(!existsSync(frontendFile))('frontend/src/api/types.ts is identical (run `npm run sync-types` in frontend/)', () => {
    expect(readFileSync(frontendFile, 'utf8')).toBe(readFileSync(backendFile, 'utf8'));
  });

  it('api.ts has no imports, so the frontend copy compiles on its own', () => {
    expect(readFileSync(backendFile, 'utf8')).not.toMatch(/^import /m);
  });
});
