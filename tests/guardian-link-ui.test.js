/** @file Telas do vínculo parental e do acolhimento (MVP-26, E3): textos honestos, canal de ajuda e alvos de toque. */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { renderMinorLinkHtml, renderGuardianApproveHtml, renderHelpPageHtml, renderTeenNoticeHtml } from "../client/js/render/guardian-link.js";
import { OFFICIAL_CHANNELS_PT } from "../client/js/report.js";

const NOW = 1_800_000_000_000;

test("aviso ao adolescente: como denunciar, como desvincular, links oficiais e honestidade", () => {
  const html = renderTeenNoticeHtml();
  for (const t of [/denunci/i, /desvincul/i, /não confere/i, /não lê/i, /safernet/i, /100/]) assert.match(html, t);
  for (const c of OFFICIAL_CHANNELS_PT) assert.ok(html.includes(c.href), c.href);
  assert.doesNotMatch(html, /verificad|aprovad[oa] pela Vox/i);
});

test("passo do menor: pedir vínculo, sair do vínculo e ajuda sempre visíveis; não manda aviso ao responsável", () => {
  for (const state of ["sem_responsavel", "pendente", "vinculado", "expirado", "revogado"]) {
    const html = renderMinorLinkHtml({ state, now: NOW, link: state === "vinculado" ? { expiresAt: NOW + 10 * 86400000 } : null });
    assert.match(html, /href="#\/ajuda-urgente"/, state);
    assert.doesNotMatch(html, /notific|avisar o respons|avisaremos/i, state);
  }
  assert.match(renderMinorLinkHtml({ state: "vinculado", now: NOW, link: { expiresAt: NOW + 10 * 86400000 } }), /data-guardian-action="leave"/);
  assert.match(renderMinorLinkHtml({ state: "vinculado", now: NOW, link: { expiresAt: NOW + 10 * 86400000 } }), /termina em 10 dias/);
  assert.match(renderMinorLinkHtml({ state: "sem_responsavel", now: NOW }), /data-guardian-action="request"/);
});

test("passo do responsável diz o que o vínculo não é e exige confirmação presencial", () => {
  const html = renderGuardianApproveHtml({ minorShortId: "vx_abc" });
  assert.match(html, /presencial|junto|com esta pessoa agora/i);
  assert.match(html, /não lê/i);
  assert.match(html, /encerrar a qualquer momento sem aviso/i);
  assert.match(html, /type="checkbox"/);
});

test("Preciso de ajuda: canais oficiais, Sair rápido e nenhuma rede nem rastro", () => {
  const html = renderHelpPageHtml();
  for (const c of OFFICIAL_CHANNELS_PT) assert.ok(html.includes(c.href), c.href);
  for (const n of ["188", "180", "100"]) assert.ok(html.includes(n), n);
  assert.match(html, /data-guardian-action="quick-exit"/);
  assert.doesNotMatch(html, /<script|<img[^>]+src="http|fetch\(/i);
});

test("alvos de toque: botões e links da tela usam a classe de 44px e são alcançáveis por teclado", () => {
  for (const html of [renderMinorLinkHtml({ state: "sem_responsavel", now: NOW }), renderHelpPageHtml(), renderGuardianApproveHtml({ minorShortId: "vx_abc" })]) {
    const ctrls = html.match(/<(button|a)\b[^>]*>/g) || [];
    assert.ok(ctrls.length > 0);
    for (const c of ctrls) {
      assert.match(c, /class="[^"]*\bguardian-touch\b/, c);
      assert.doesNotMatch(c, /tabindex="-1"/, c);
    }
  }
});

test("pacto com menores ligados: escolha 18+, 13-17 e menos de 13; menos de 13 não habilita a entrada", async () => {
  const { renderAdultCheckHtml, bindAdultCheck, selectedTier } = await import("../client/js/age-gate.js");
  const html = renderAdultCheckHtml(true);
  for (const id of ["pact-age-18", "pact-age-minor", "pact-age-under"]) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /menos de 13/i);
  const els = { "pact-age-under": { checked: true, addEventListener() {} } };
  const doc = { getElementById: (id) => els[id] || null };
  const btn = { setAttribute() {} };
  bindAdultCheck(doc, [btn]);
  assert.equal(selectedTier(doc), null);
  assert.equal(btn.disabled, true);
});

test("quadro do código cabe no QR do Vox (até 321 bytes) e volta igual", async () => {
  const { encodeCode, decodeCode, toFrames, frameUrl, collectFrame } = await import("../client/js/age-link-code.js");
  const { encodeVoxUrl, decodeQrModules } = await import("../client/js/qr-url.js");
  const link = { type: "guardian_age_link", sig: "s".repeat(86), pubKey: { x: "x".repeat(43), y: "y".repeat(43) }, nonce: "n".repeat(32), minorRouteId: `vx_${"a".repeat(40)}`, guardianRouteId: `vx_${"b".repeat(40)}`, author: `vx_${"b".repeat(40)}`, issuedAt: NOW, expiresAt: NOW, version: 1, sigv: 2, ts: NOW };
  const frames = toFrames(encodeCode(link));
  const parts = new Map();
  let res = null;
  for (const f of [...frames].reverse()) {
    const url = frameUrl("https://vox.example.org", f);
    assert.equal(decodeQrModules(encodeVoxUrl(url).modules), url);
    res = collectFrame(parts, url);
  }
  assert.equal(res.done, true);
  assert.deepEqual(decodeCode(res.code), link);
  assert.equal(decodeCode("não é código!"), null);
});

test("revisão psicológica: ajuda não promete sumir do histórico e Sair rápido vem antes do texto", () => {
  const html = renderHelpPageHtml();
  assert.doesNotMatch(html, /não guarda registro/i);
  assert.match(html, /histórico do navegador/i);
  assert.ok(html.indexOf('data-guardian-action="quick-exit"') < html.indexOf("<p>"));
});

test("revisão psicológica: aviso nomeia coerção e usa texto acolhedor", () => {
  const html = renderTeenNoticeHtml();
  assert.match(html, /Ninguém pode obrigar você a ficar vinculado/);
  assert.match(html, /Não é culpa sua/);
  assert.doesNotMatch(html, /chave própria|se responsabilizar|faixa/i);
});

test("revisão psicológica: sair do vínculo fica longe de renovar, sem cor de alerta, e o vencimento é calmo", () => {
  const html = renderMinorLinkHtml({ state: "vinculado", now: NOW, link: { expiresAt: NOW + 2 * 86400000 }, expiry: { daysLeft: 2, level: "urgente" } });
  const leave = html.indexOf('data-guardian-action="leave"');
  assert.ok(leave > html.indexOf('data-guardian-action="request"') && leave > html.indexOf("ajuda-urgente"));
  assert.doesNotMatch(html, /btn-danger|alert|guardian-expiry--urgente/);
  assert.match(html, /Se não renovar, você continua lendo/);
  assert.match(html, /Ninguém pode obrigar você/);
  assert.match(html, /<h2[^>]*>Seu responsável</);
  assert.match(renderMinorLinkHtml({ state: "sem_responsavel", now: NOW }), /Preciso de ajuda/);
});

test("consentimento do responsável vem em itens curtos", () => {
  const html = renderGuardianApproveHtml({ minorShortId: "vx_abc" });
  assert.ok((html.match(/<li>/g) || []).length >= 5);
});

test("textos usam 'A Vox' (feminino) e erro de leitura tem ícone, cor e role=alert", async () => {
  const { readFileSync } = await import("node:fs");
  const all = [renderTeenNoticeHtml(), renderHelpPageHtml(), renderGuardianApproveHtml({ minorShortId: "vx_abc" })].join("");
  assert.doesNotMatch(all, /O Vox/);
  assert.match(all, /A Vox não (confere|envia)/);
  const src = readFileSync(new URL("../client/js/app/screens-guardian-link.js", import.meta.url), "utf8");
  assert.match(src, /role="alert" class="guardian-error"><span aria-hidden="true">/);
  assert.doesNotMatch(src, /<p role="alert">/);
});
