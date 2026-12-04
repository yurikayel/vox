/**
 * @file Guarda de classe do painel do Vox Memoria (dashboard.html): nada que vem do estado do nó entra no HTML
 * sem escape, URL de imagem passa por validação de esquema e não há handler inline (a CSP não permite).
 */
import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../packaging/vox-memoria-central-windows/dashboard.html', import.meta.url), 'utf8');

function loadSafeImageUrl() {
  const start = html.indexOf('function safeImageUrl');
  const end = html.indexOf('document.addEventListener(\'error\'', start);
  assert.ok(start > 0 && end > start, 'safeImageUrl precisa existir no painel');
  const ctx = vm.createContext({ URL });
  vm.runInContext(`${html.slice(start, end)}; this.fn = safeImageUrl;`, ctx);
  return ctx.fn;
}

test('safeImageUrl recusa o ataque do atributo e esquemas perigosos', () => {
  const safe = loadSafeImageUrl();
  for (const bad of [
    'https://x" onerror=alert(1) x="',
    "https://x' onerror=alert(1)",
    'https://x/a b',
    'javascript:alert(1)',
    'http://exemplo.com/a.png',
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'data:image/png;base64,AAAA" onerror="x',
    'data:text/html;base64,PHNjcmlwdD4=',
    '', null, undefined, 42, {},
  ]) {
    assert.equal(safe(bad), '', `deveria recusar ${String(bad)}`);
  }
  assert.equal(safe('https://exemplo.com/a.png'), 'https://exemplo.com/a.png');
  assert.equal(safe('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
});

test('todo src dinâmico e toda data passam por esc()', () => {
  for (const m of html.matchAll(/src="\$\{([^}]*)\}"/g)) {
    assert.match(m[1], /^esc\(/, `src sem esc(): ${m[0]}`);
  }
  for (const line of html.split(String.fromCharCode(10)).filter((l) => !l.includes('textContent'))) {
    assert.doesNotMatch(line, /\$\{formatDate\(/, `formatDate no HTML precisa de esc(): ${line.trim()}`);
    assert.doesNotMatch(line, /\$\{formatRelTime\(/, `formatRelTime no HTML precisa de esc(): ${line.trim()}`);
  }
  assert.doesNotMatch(html, /src="\$\{[pb]\./, 'campo do estado direto no src');
});

test('todo .href dinâmico vem de safeHttpsUrl ou de createObjectURL', () => {
  const allowed = {
    tunUrl: /const tunUrl = safeHttpsUrl\(/,
    invUrl: /const invUrl = safeHttpsUrl\(state\.inviteUrl\) \|\|/,
    url: /const url = URL\.createObjectURL\(/,
  };
  const hrefs = [...html.matchAll(/\.href\s*=\s*([A-Za-z_$][\w$]*)\s*;/g)];
  assert.ok(hrefs.length >= 3, 'esperava ao menos 3 atribuições a .href');
  for (const [, rhs] of hrefs) {
    assert.ok(allowed[rhs], `.href = ${rhs}: origem não permitida`);
    assert.match(html, allowed[rhs], `${rhs} precisa vir de uma fonte validada`);
  }
  assert.doesNotMatch(html, /\.href\s*=\s*[^A-Za-z_$\s]/, '.href com literal ou expressão direta');
  const fn = html.slice(html.indexOf('function safeHttpsUrl'), html.indexOf('function safeImageUrl'));
  const ctx = vm.createContext({ URL });
  vm.runInContext(`${fn}; this.fn = safeHttpsUrl;`, ctx);
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'http://x.com', 'https://x" onclick=1', '', null, 7]) {
    assert.equal(ctx.fn(bad), '', `deveria recusar ${String(bad)}`);
  }
  assert.equal(ctx.fn('https://abc.trycloudflare.com'), 'https://abc.trycloudflare.com/');
});

test('sem handler inline (a CSP bloqueia) e sem recurso externo de script', () => {
  assert.doesNotMatch(html, /\son(error|load|click|mouseover)\s*=/i);
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.equal((html.match(/<script/g) || []).length, 1, 'um único bloco inline, coberto pelo hash da CSP');
});

test('a CSP do painel é a mesma nos dois nós (golden compartilhado com C# e Rust)', () => {
  const golden = readFileSync(new URL('../packaging/vox-memoria-central-windows/tests/dashboard-csp.golden.txt', import.meta.url), 'utf8').trim();
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const hash = createHash('sha256').update(script, 'utf8').digest('base64');
  assert.ok(golden.includes(`script-src 'sha256-${hash}';`), 'golden desatualizado: refaça o hash do bloco inline');
  assert.doesNotMatch(golden, /unsafe-inline'[^;]*;[^;]*script|script-src[^;]*unsafe/);
  assert.match(golden, /connect-src 'self' https:\/\/\*\.trycloudflare\.com http:\/\/127\.0\.0\.1:\* http:\/\/localhost:\*;/);
});
