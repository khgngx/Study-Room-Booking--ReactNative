/* eslint-disable @typescript-eslint/no-require-imports */
interface DirEntry {
  name: string;
  isDirectory(): boolean;
  isFile(): boolean;
}

interface FsModule {
  existsSync(target: string): boolean;
  readdirSync(dir: string, options: { withFileTypes: true }): DirEntry[];
  readFileSync(file: string, encoding: 'utf8'): string;
}

interface PathModule {
  sep: string;
  dirname(file: string): string;
  join(...parts: string[]): string;
  relative(from: string, to: string): string;
  resolve(...parts: string[]): string;
}

const fs = require('fs') as FsModule;
const path = require('path') as PathModule;

const SRC_ROOT = path.resolve(process.cwd(), 'src');
const FORBIDDEN_PACKAGES = [
  /^react($|\/)/,
  /^react-native($|\/)/,
  /^@react-native/,
  /^expo($|\/|-)/,
  /^@expo\//,
  /^zustand($|\/)/,
];

function collectProductionFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectProductionFiles(full));
    else if (entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) results.push(full);
  }
  return results;
}

function extractImports(content: string): string[] {
  const specs: string[] = [];
  const regex = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  for (const match of content.matchAll(regex)) {
    specs.push(match[1]);
  }
  return specs;
}

describe('Clean Architecture boundaries', () => {
  it.each(['domain', 'application'])('%s does not import React, Expo, Zustand, or outer layers', (layer) => {
    const files = collectProductionFiles(path.join(SRC_ROOT, layer));
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
      const relative = path.relative(SRC_ROOT, file);
      for (const spec of extractImports(fs.readFileSync(file, 'utf8'))) {
        if (FORBIDDEN_PACKAGES.some((pattern) => pattern.test(spec))) {
          violations.push(`${relative} imports forbidden package "${spec}"`);
        }
        if (spec.startsWith('.')) {
          const resolved = path.relative(SRC_ROOT, path.resolve(path.dirname(file), spec));
          const topDir = resolved.split(path.sep)[0];
          if (layer === 'domain' && topDir !== 'domain') {
            violations.push(`${relative} imports outside domain: "${spec}"`);
          }
          if (layer === 'application' && topDir !== 'domain' && topDir !== 'application') {
            violations.push(`${relative} imports outside domain/application: "${spec}"`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('Zustand stores do not import other stores or services directly', () => {
    const storeDirs = [path.join(SRC_ROOT, 'store'), path.join(SRC_ROOT, 'presentation', 'store')].filter((dir) =>
      fs.existsSync(dir),
    );
    const files = storeDirs.flatMap((dir) => collectProductionFiles(dir));
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
      const relative = path.relative(SRC_ROOT, file);
      for (const spec of extractImports(fs.readFileSync(file, 'utf8'))) {
        if (/\/use[A-Z]\w*Store$/.test(spec) || /^\.\/use[A-Z]\w*Store$/.test(spec)) {
          violations.push(`${relative} imports sibling store "${spec}"`);
        }
        if (/(^|\/)services(\/|$)/.test(spec)) {
          violations.push(`${relative} imports services directly: "${spec}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
