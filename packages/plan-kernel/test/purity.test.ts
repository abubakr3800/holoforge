import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** Architecture rule 2: the kernel imports nothing from three.js, the browser or the web app. */
const ALLOWED = new Set(['clipper2-js', 'earcut']);
const root = fileURLToPath(new URL('../src', import.meta.url));
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
});

describe('plan-kernel purity', () => {
  it('only relative imports and the polygon clipper', () => {
    const bad: string[] = [];
    for (const file of files(root)) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/(?:from|import\()\s*['"]([^'"]+)['"]/g)) {
        if (!m[1].startsWith('.') && !ALLOWED.has(m[1])) bad.push(`${file}: ${m[1]}`);
      }
      if (/\b(window|document|navigator|THREE)\b/.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g, ''))) bad.push(`${file}: uses a browser global`);
    }
    expect(bad).toEqual([]);
  });
});
