/**
 * @file Guarda de classe do Vox Memoria: os dois servidores (C# e Rust) mantêm o mesmo contrato de
 * administração (token nas rotas de admin) e nunca devolvem CORS curinga.
 */
import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const csharp = read('packaging/vox-memoria-central-windows/src/VoxMemoriaCentral.cs');
const guardCs = read('packaging/vox-memoria-central-windows/src/VaultOwnerGuard.cs');
const rust = read('rust/vox-node/src/memoria.rs');

const ADMIN_PATHS = ['/memory/logs', '/api/logs', '/memory/vaults', '/memory/telemetry', '/api/telemetry', '/memory/checkpoint'];

test('nenhum servidor responde Access-Control-Allow-Origin: *', () => {
  for (const [nome, src] of [['C#', csharp], ['Rust', rust]]) {
    assert.doesNotMatch(src, /Access-Control-Allow-Origin:\s*\*/, `${nome} não pode usar CORS curinga`);
  }
});

test('Allow-Private-Network só sai dentro do ramo de origem permitida (C#)', () => {
  const at = guardCs.indexOf('Access-Control-Allow-Private-Network');
  const gate = guardCs.lastIndexOf('if (allowOrigin != null)', at);
  assert.ok(at > 0 && gate > 0 && at - gate < 800, 'cabeçalho de rede privada precisa estar sob allowOrigin');
});

test('rotas de admin exigem token nos dois servidores', () => {
  for (const p of ADMIN_PATHS) {
    assert.ok(guardCs.includes(`"${p}"`), `C# precisa listar ${p} como admin`);
  }
  for (const p of ADMIN_PATHS.filter((x) => x !== '/memory/checkpoint')) {
    assert.ok(rust.includes(`"${p}"`), `Rust precisa listar ${p}`);
  }
  assert.match(guardCs, /FixedTimeEquals\(presented, expected\)/);
  assert.match(guardCs, /return 401;[\s\S]*return TokenValid\(headers, expected\) \? 0 : 403;/, 'C# devolve 401 sem token e 403 com token errado, como o Rust');
  assert.match(csharp, /AdminStatus\(method, path, headers, controlToken\)/);
  assert.match(rust, /is_admin_get_route\(clean_path\)/);
});

test('os dois servidores aceitam os mesmos cabeçalhos de token', () => {
  assert.match(guardCs, /x-vox-node-token/);
  assert.match(guardCs, /x-vox-control-token/);
  assert.match(rust, /"x-vox-node-token"/);
  assert.match(rust, /"x-vox-control-token"/);
});
