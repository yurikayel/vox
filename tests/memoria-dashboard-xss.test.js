/**
 * @file Guarda de classe do painel do Vox Memoria (dashboard.html): nada que vem do estado do nó entra no HTML
 * sem escape, URL de imagem passa por validação de esquema e não há handler inline (a CSP não permite).
 */
import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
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

test('sem handler inline (a CSP bloqueia) e sem recurso externo de script', () => {
  assert.doesNotMatch(html, /\son(error|load|click|mouseover)\s*=/i);
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.equal((html.match(/<script/g) || []).length, 1, 'um único bloco inline, coberto pelo hash da CSP');
});
