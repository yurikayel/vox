/**
 * @file O que o aviso de versão nova conta como perda: texto gravado no aparelho (conferido na hora), anexo, gravação de voz e os
 * rascunhos registrados em `voxUpdate.keepsDraft`. O aviso em si: `aviso-versao-nova.test.js`.
 */
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { campo, elemento, pagina } from "./helpers/pagina-aviso.mjs";

/** Marca do compositor: onde conferir o texto gravado. */
const MARCA = JSON.stringify(["rascunhos:ana", "c:", "text"]);
/** O aparelho com esse texto guardado no lugar da marca. */
const comTexto = (text) => ({ "rascunhos:ana": JSON.stringify({ "c:": { text, comm: "" } }) });

test("texto já gravado no aparelho não pede confirmação; o que não coube e o que está anexado pedem", async () => {
  const post = campo({ value: "meu post", dataset: { draftAt: MARCA } });
  const p = pagina({ campos: [post], guardado: comTexto("meu post") });
  await p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1, "o texto volta sozinho");
  post.value = "meu post, mais longo";
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1, "a gravação falhou ou espera: pergunta");
  assert.match(p.texto(), /você perde o que escreveu ou anexou nesta tela\./);

  const previa = Object.assign(elemento("div"), { matches: () => true, querySelector: () => null, closest: () => null });
  const comFoto = pagina({ guardado: comTexto("meu post"), campos: [campo({ value: "meu post", dataset: { draftAt: MARCA } })], aPerder: previa, sinal: "#inline-topic-preview-wrap:not([hidden])" });
  await comFoto.troca();
  comFoto.toca("Atualizar");
  assert.equal(comFoto.estado.recargas, 0, "foto, voz e vídeo não ficam guardados");
  assert.match(comFoto.texto(), /você perde o que anexou ou gravou nesta tela\./, "sem dizer que o texto se perde");
});

test("outra aba gravou por cima ou apagou o rascunho: o campo marcado volta a pedir confirmação", async () => {
  const guardado = comTexto("texto da aba A");
  const p = pagina({ campos: [campo({ value: "texto da aba A", dataset: { draftAt: MARCA } })], guardado });
  await p.troca();
  for (const agora of [comTexto("texto da aba B")["rascunhos:ana"], "{}", null, "não é JSON"]) {
    guardado["rascunhos:ana"] = agora;
    p.toca("Atualizar");
    assert.equal(p.estado.recargas, 0, String(agora));
    p.toca("Continuar escrevendo");
  }
  guardado["rascunhos:ana"] = comTexto("texto da aba A")["rascunhos:ana"];
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1, "igual ao guardado, volta sozinho");
});

test("gravação de voz em andamento pede confirmação e devolve o foco ao campo do post", async () => {
  const texto = campo({});
  const mic = Object.assign(elemento("button"), { matches: () => true, querySelector: () => null, closest: () => ({ querySelector: () => texto }) });
  const p = pagina({ aPerder: mic, sinal: '#btn-inline-mic[aria-pressed="true"]' });
  await p.troca();
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 0);
  assert.match(p.texto(), /você perde o que anexou ou gravou nesta tela\./);
  p.toca("Continuar escrevendo");
  assert.deepEqual([texto.focos, mic.focos], [1, 0]);
});

test("keepsDraft com vários rascunhos: o já gravado sai, o repetido conta uma vez e a volta é a de quem tem endereço", async () => {
  const p = pagina({ guardado: comTexto("gravado") });
  const post = { what: "o post que estava escrevendo" };
  p.janela.voxUpdate.keepsDraft("post", () => [
    { what: "nunca aparece", href: "#/x", stored: MARCA, text: "gravado" },
    { what: "um post de outra conta deste aparelho", stored: MARCA, text: "só na aba" },
    { ...post, href: "#/b" }, { ...post, href: "#/c" },
  ]);
  await p.troca();
  p.toca("Atualizar");
  assert.match(p.texto(), /você perde um post de outra conta deste aparelho e o post que estava escrevendo\. /);
  p.toca("Continuar escrevendo");
  assert.equal(p.janela.location.hash, "#/b");
  p.janela.voxUpdate.keepsDraft("post", () => [{ what: "um post de outra conta deste aparelho" }]);
  p.toca("Atualizar");
  p.toca("Continuar escrevendo");
  assert.equal(p.janela.location.hash, "#/b", "sem endereço, fica onde está");
});

test("keepsDraft: vale antes de o aviso existir, aceita quem devolve null e a mesma chave troca a anterior", async () => {
  const p = pagina();
  const { keepsDraft } = p.janela.voxUpdate;
  assert.equal(p.estado.cargas, 0, "o arquivo do aviso ainda não veio");
  keepsDraft("nota", () => ({ what: "uma nota velha", href: "#/a" }));
  keepsDraft("nota", () => ({ what: "a nota que estava escrevendo", href: "#/b" }));
  keepsDraft("comentário", () => null);
  await p.troca();
  p.toca("Atualizar");
  assert.equal(p.texto(), "Ao atualizar, você perde a nota que estava escrevendo. Isso ainda não foi enviado nem salvo.");
  p.toca("Continuar escrevendo");
  assert.equal(p.janela.location.hash, "#/b");
  keepsDraft("nota", () => null);
  p.toca("Atualizar");
  assert.equal(p.estado.recargas, 1, "registro feito com o aviso aberto também vale, e só null não pergunta");
});
