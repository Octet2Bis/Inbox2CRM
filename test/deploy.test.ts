import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) => readFileSync(root + path, 'utf8');
const compose = read('deploy/vm/compose.yml');
const install = read('deploy/vm/install-n8n.sh');

test('n8n and its runners carry the same version', () => {
  const n8n = compose.match(/image: docker\.io\/n8nio\/n8n:(\S+)/)?.[1];
  const runners = compose.match(/image: docker\.io\/n8nio\/runners:(\S+)/)?.[1];
  assert.ok(n8n, 'n8n image with an exact tag');
  assert.match(n8n, /^\d+\.\d+\.\d+$/, 'an exact version, not latest');
  assert.equal(runners, n8n);
});

test('the editor is published on the VM loopback only', () => {
  const published = [...compose.matchAll(/^\s+- "([^"]*:\d+:\d+)"$/gm)].map((m) => m[1]);
  assert.deepEqual(published, ['127.0.0.1:5678:5678']);
});

test('both keys are required from .env, never written in the file', () => {
  for (const key of ['N8N_ENCRYPTION_KEY', 'N8N_RUNNERS_AUTH_TOKEN']) {
    const lines = compose.split('\n').filter((l) => l.trim().startsWith(`${key}:`));
    assert.ok(lines.length > 0, key);
    for (const line of lines) assert.match(line, new RegExp(`\\$\\{${key}:\\?`), line.trim());
  }
});

test('the install script names the data volume the way Compose does', () => {
  const project = compose.match(/^name: (\S+)$/m)?.[1];
  const volume = compose.match(/^volumes:\n {2}(\S+):$/m)?.[1];
  assert.match(install, new RegExp(`^VOLUME=${project}_${volume}\\b`, 'm'));
});

test('the install script parses', { skip: spawnSync('bash', ['--version']).error !== undefined }, () => {
  const result = spawnSync('bash', ['-n', root + 'deploy/vm/install-n8n.sh'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('deploy files are plain ASCII and hold no address other than loopback or any', () => {
  // Windows PowerShell 5.1 reads a file without BOM as ANSI: ASCII keeps every message intact.
  const files = readdirSync(root + 'deploy/vm').map((f) => `deploy/vm/${f}`).concat('docs/deploy.md');
  for (const file of files) {
    const text = read(file);
    if (file.startsWith('deploy/')) assert.doesNotMatch(text, /[^\x00-\x7f]/, `${file} is ASCII`);
    const addresses = [...text.matchAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g)].map((m) => m[0]);
    for (const address of addresses) assert.ok(['127.0.0.1', '0.0.0.0'].includes(address), `${file}: ${address}`);
  }
});

test('shell and Compose files keep Unix line ends on a Windows checkout', () => {
  const attributes = read('.gitattributes');
  assert.match(attributes, /^\*\.sh text eol=lf$/m);
  assert.match(attributes, /^\*\.yml text eol=lf$/m);
});

/** The lines of one service in compose.yml, up to the next service or top-level key. */
const service = (name: string) => compose.match(new RegExp(`^ {2}${name}:\\n((?: {4}.*\\n|\\n)*)`, 'm'))?.[1] ?? '';

test('the engine runs an exact Node version, with its code read-only', () => {
  const engine = service('engine');
  const tag = engine.match(/image: docker\.io\/library\/node:(\S+)/)?.[1];
  assert.match(tag ?? '', /^\d+\.\d+\.\d+-alpine$/, 'an exact Node version');
  assert.ok(Number(tag!.split('.')[0]) >= 22, 'Node 22.18 or later reads .ts files');
  assert.match(engine, /- \.\/engine:\/app:ro$/m);
  assert.match(engine, /read_only: true/);
});

test('only n8n reaches the engine, and the engine reaches nothing outside', () => {
  assert.doesNotMatch(service('engine'), /ports:/, 'no port published');
  assert.match(compose, /^networks:\n {2}engine:\n {4}internal: true$/m);
  assert.match(service('engine'), /networks:\n {6}- engine\n/);
  assert.match(service('n8n'), /networks:\n {6}- default\n {6}- engine\n/);
  assert.doesNotMatch(service('runners'), /- engine/, 'Code nodes run in the runners and cannot call the engine');
});

test('every workflow sent to n8n has a fixed id and calls the engine by its service name', () => {
  assert.match(service('n8n'), /- \.\/workflows:\/workflows:ro$/m);
  const files = readdirSync(root + 'deploy/n8n').filter((f) => f.endsWith('.json'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const flow = JSON.parse(read(`deploy/n8n/${file}`));
    assert.match(flow.id, /^[A-Za-z0-9]{16}$/, `${file}: id`);
    const text = JSON.stringify(flow.nodes);
    assert.match(text, /http:\/\/engine:8080\/route/, `${file}: engine URL`);
    for (const [from, to] of Object.entries(flow.connections as Record<string, { main: Array<Array<{ node: string }>> }>)) {
      assert.ok(flow.nodes.some((n: { name: string }) => n.name === from), `${file}: ${from}`);
      for (const link of to.main.flat()) assert.ok(flow.nodes.some((n: { name: string }) => n.name === link.node), `${file}: ${link.node}`);
    }
  }
});

test('the Telegram poller takes its token from .env and reaches n8n only', () => {
  const poller = service('telegram');
  assert.match(poller, /TELEGRAM_BOT_TOKEN: \$\{TELEGRAM_BOT_TOKEN:-\}/, 'optional: the poller waits idle without it');
  assert.doesNotMatch(poller, /ports:|- engine/);
  assert.match(poller, /FORWARD_URL: http:\/\/n8n:5678\/webhook\/inbound/);
});

test('only workflows listed in publish.txt are switched on, and they exist', () => {
  const ids = read('deploy/n8n/publish.txt').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const flows = readdirSync(root + 'deploy/n8n').filter((f) => f.endsWith('.json')).map((f) => JSON.parse(read(`deploy/n8n/${f}`)));
  for (const id of ids) assert.ok(flows.some((f) => f.id === id), `${id} listed but missing`);
  const inbox = flows.find((f) => f.id === 'LrReadInbox00001');
  assert.ok(inbox && !ids.includes(inbox.id), 'the mailbox workflow stays off until the operator says so');
});
