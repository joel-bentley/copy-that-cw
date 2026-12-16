import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// src/core must stay pure: everything browser- or React-specific goes through the Device port.
const coreDir = import.meta.dirname;
const sources = readdirSync(coreDir, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));

describe('core purity', () => {
  it.each(sources)('%s imports nothing from React or the browser adapter', (file) => {
    const text = readFileSync(join(coreDir, file), 'utf8');
    const imports = [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    for (const spec of imports) {
      expect(spec).not.toMatch(/^react|\/browser\/|\/ui\//);
    }
    expect(text).not.toMatch(/\b(window|document|navigator|localStorage|AudioContext)\b\s*[.(]/);
  });
});
