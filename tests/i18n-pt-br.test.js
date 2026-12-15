import "../tests/setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as i18n from "../client/js/i18n-pt-br.js";

test("i18n-pt-br - microcopy de edição/apagar e malha", () => {
  assert.match(i18n.localMutateEditDeleteTooltip, /aparelhos online/i);
  assert.match(i18n.localMutateEditDeleteTooltip, /chegam a eles/i);
  assert.doesNotMatch(i18n.localMutateEditDeleteTooltip, /malha/i);
  assert.match(i18n.localMutateEditDeleteHint, /aparelhos online/i);
  assert.match(i18n.localMutateComposerHint, /aparelhos online/i);
  assert.doesNotMatch(i18n.localMutateEditDeleteTooltip, /só neste aparelho/i);
  assert.doesNotMatch(i18n.localMutateEditDeleteHint, /Local imediato/i);
  assert.match(i18n.localMutateEditDeleteHint, /efeito imediato aqui/i);
  assert.match(i18n.localMutateUpdatedToast, /malha|aparelhos online/i);
  assert.match(i18n.localMutateDeletedToast, /malha|aparelhos online/i);
});

test("i18n-pt-br - descoberta na malha (V-MESH)", () => {
  assert.match(i18n.meshDiscoverableLabel, /busca de outros aparelhos/i);
  assert.match(i18n.meshDiscoverableHint, /nome, foto|Se você quiser/i);
  assert.equal(i18n.peopleSectionMesh, "🔗🟢");
});

test("i18n-pt-br - microcopy feira (status e oferta)", () => {
  assert.match(i18n.listingMutateStatusTooltip, /malha|aparelhos online/i);
  assert.match(i18n.listingRetractLabel, /Retirar/i);
  assert.match(i18n.listingPublishedToast, /publicada/i);
  assert.match(i18n.listingStatusUpdatedToast, /Status/i);
  assert.match(i18n.listingRetractedToast, /retirada/i);
  assert.match(i18n.listingVerifiedBadgeTitle, /assinada|conferida neste aparelho/i);
});

test("i18n-pt-br - toda chave i18n.* usada no cliente existe e é texto", async () => {
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const { join, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "client", "js");
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith(".js") && name !== "i18n-pt-br.js") files.push(full);
    }
  };
  walk(root);
  const missing = [];
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    if (!/import \* as i18n from [^;]*i18n-pt-br\.js/.test(src)) continue;
    for (const m of src.matchAll(/\bi18n\.([A-Za-z_$][\w$]*)/g)) {
      if (typeof i18n[m[1]] !== "string" || !i18n[m[1]]) missing.push(`${file}: i18n.${m[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("i18n-pt-br - avisos de entrar/sair da comunidade e ação de mini-app", () => {
  assert.match(i18n.joinedToast, /comunidade/i);
  assert.match(i18n.leftToast, /saiu|saída/i);
  assert.match(i18n.frameActionRecordedToast, /registrada/i);
});
