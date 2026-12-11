import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const cache = new Map();
// Load the small, pure server module graph without requiring the Next runtime.
export async function tsUrl(url) {
  if (cache.has(url.href)) return cache.get(url.href);
  let output = ts.transpileModule(await readFile(url, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const imports = [...output.matchAll(/from ['"]([^'"]+)['"]/g)];
  for (const match of imports) {
    const specifier = match[1];
    if (!specifier.startsWith('.') && !specifier.startsWith('@/')) continue;
    const target = specifier.startsWith('@/') ? new URL('../src/' + specifier.slice(2) + '.ts', import.meta.url) : new URL(specifier + '.ts', url);
    output = output.replace(match[0], 'from ' + JSON.stringify(await tsUrl(target)));
  }
  const data = `data:text/javascript;base64,${Buffer.from(output).toString('base64')}`;
  cache.set(url.href, data);
  return data;
}
