// Install the actual distributables outside the workspace so that hoisted dependencies cannot hide missing files.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const temporary = mkdtempSync(join(tmpdir(), 'agent-sdk-consumer-'));
const output = process.argv[2] ? resolve(process.argv[2]) : join(temporary, 'packages');
const consumer = join(temporary, 'app');
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');

function node(cwd, ...args) {
  execFileSync(process.execPath, args, { cwd, stdio: 'inherit' });
}

function archive(folder) {
  const { name, version } = JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8'));
  return join(output, name.slice(1).replace('/', '-') + '-' + version + '.tgz');
}

function install(...packages) {
  node(consumer, process.env.npm_execpath, 'install', '--prefer-offline', '--ignore-scripts', '--no-fund', '--no-audit', ...packages);
}

try {
  mkdirSync(consumer);
  mkdirSync(output, { recursive: true });
  node(root, process.env.npm_execpath, 'pack', '--workspaces', '--include-workspace-root', '--pack-destination', output, '--silent');
  writeFileSync(join(consumer, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }));
  for (const [source, target] of [
    ['examples/ticket-plugin.ts', 'ticket-plugin.ts'],
    ['test/consumer/ui.ts', 'ui.ts'],
    ['test/consumer/ui-browser.mjs', 'ui-browser.mjs'],
    ['test/consumer/installed.mjs', 'installed.mjs'],
    ['test/consumer/host.ts', 'host.ts'],
    ['test/consumer/api-model.ts', 'api-model.ts'],
  ]) copyFileSync(join(root, source), join(consumer, target));
  const compiler = ['--strict', '--skipLibCheck', '--target', 'ES2023', '--module', 'NodeNext', '--outDir', 'build'];
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

  install(archive('packages/chat-client'));
  node(consumer, tsc, ...compiler, 'ui.ts');
  node(consumer, 'build/ui.js');
  node(consumer, 'installed.mjs', 'client');
  if (process.env.JJOKJI_TEST_CHROME) {
    node(consumer, 'ui-browser.mjs', createRequire(import.meta.url).resolve('playwright-core'));
  }
  if (process.env.JJOKJI_TEST_WEBKIT) {
    node(consumer, 'ui-browser.mjs', createRequire(import.meta.url).resolve('playwright-core'), 'webkit');
  }
  install(archive('packages/chat-core'), 'zod@' + manifest.dependencies.zod);
  node(consumer, tsc, ...compiler, 'ticket-plugin.ts');
  node(consumer, 'installed.mjs', 'core');
  install('@openai/agents-openai@' + manifest.dependencies['@openai/agents-openai'], 'openai@' + manifest.dependencies.openai);
  node(consumer, tsc, ...compiler, 'api-model.ts');
  node(consumer, 'build/api-model.js');
  install(archive('.'), '@types/node@' + manifest.devDependencies['@types/node']);
  node(consumer, tsc, ...compiler, 'host.ts');
  node(consumer, 'installed.mjs', 'host');
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
