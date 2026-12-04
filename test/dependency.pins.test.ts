import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type PackageJson = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const readJson = (relPath: string): PackageJson =>
  JSON.parse(readFileSync(new URL(relPath, import.meta.url), 'utf8')) as PackageJson;

const pkg = readJson('../package.json');
const deps = { ...pkg.dependencies, ...pkg.devDependencies };

describe('dependency pins', () => {
  it('pins every @x402/* package to one exact version', () => {
    const versions = Object.entries(deps)
      .filter(([name]) => name.startsWith('@x402/'))
      .map(([, version]) => version);
    expect(versions.length).toBeGreaterThan(0);
    expect(new Set(versions).size).toBe(1);
    expect(versions[0]).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('pins @hiero-ledger/sdk to the exact version @x402/hedera depends on', () => {
    const x402Hedera = readJson('../node_modules/@x402/hedera/package.json');
    expect(deps['@hiero-ledger/sdk']).toBe(x402Hedera.dependencies?.['@hiero-ledger/sdk']);
  });
});
