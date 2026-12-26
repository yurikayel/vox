/** @file Registra o Service Worker e percebe a versão nova; o aviso mora em `update-notice.js`. Ver `client/DEV.md` §5.3. */
"use strict";

if ("serviceWorker" in navigator) {
  const TEXT_BLOCKED = "Há uma versão nova da Vox. Atualize para abrir esta parte.";
  // Falha de `import()`.
  const LOAD_FAILURE = /(imported|importing a|requested) module|importing binding|import not found/i;
  const typed = new Map();
  const keepers = new Map();
  let controlled = Boolean(navigator.serviceWorker.controller);
  let loading = null;

  const load = () => (loading ??= import("./update-notice.js").then((m) => m.createUpdateNotice({ typed, keepers })).catch(() => (loading = null)));

  // Sem o arquivo do aviso, a pergunta é do navegador.
  async function withNotice(run) {
    const notice = await load();
    if (notice) run(notice);
    else if (window.confirm("Há uma versão nova da Vox. Atualizar agora? O que não foi enviado ou salvo se perde.")) window.location.reload();
  }

  const update = {
    ready: false,
    blocked: false,
    request: () => withNotice((n) => n.request()),
    showBlocked() {
      update.blocked = true;
      withNotice((n) => n.show(TEXT_BLOCKED));
    },
    explain(error) {
      if (!update.ready || !LOAD_FAILURE.test(error?.message ?? error)) return "";
      update.showBlocked();
      return TEXT_BLOCKED;
    },
    keepsDraft: (key, find) => keepers.set(key, find),
  };
  window.voxUpdate = update;

  // A primeira instalação também troca o controlador: não é versão nova.
  navigator.serviceWorker.addEventListener?.("controllerchange", () => {
    update.ready = controlled;
    if (controlled) load().then((n) => n?.show());
    controlled = true;
  });
  window.addEventListener("unhandledrejection", (event) => update.explain(event.reason));
  window.addEventListener("hashchange", () => typed.clear());
  window.addEventListener("input", ({ target }) => typed.set(target.id || target.name, target.value), true);
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").then((registration) => {
      // Antes da troca, o aviso ainda vem da versão desta aba.
      const prepare = () => controlled && load();
      registration.addEventListener("updatefound", prepare);
      if (registration.installing) prepare();
    }).catch((err) => {
      console.warn("[vox boot-sw] service worker não registrou:", err);
    });
  });
}
