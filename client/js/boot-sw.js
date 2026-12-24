/** @file Registra o Service Worker e percebe a versão nova; o aviso mora em `update-notice.js`. Ver `client/DEV.md` §5.3. */
"use strict";

if ("serviceWorker" in navigator) {
  const TEXT_BLOCKED = "Há uma versão nova da Vox. Atualize para abrir esta parte.";
  // Falha de `import()`.
  const LOAD_FAILURE = /dynamically imported module|importing a module script|requested module|importing binding name|import not found/i;
  const typed = new Map();
  const keepers = new Map();
  let controlled = Boolean(navigator.serviceWorker.controller);
  let notice = null;
  let loading = null;

  const load = () => (loading ??= import("./update-notice.js").then((m) => m.createUpdateNotice({ typed, keepers })).then((n) => (notice = n), () => (loading = null)));

  // Se o aviso não vier.
  function askPlainly() {
    if (window.confirm("Há uma versão nova da Vox. Atualizar agora? O que ainda não foi enviado ou salvo se perde.")) window.location.reload();
  }

  function withNotice(run, otherwise) {
    if (notice) run(notice);
    else load().then((n) => (n ? run(n) : otherwise?.()));
  }

  const update = {
    ready: false,
    blocked: false,
    request: () => withNotice((n) => n.request(), askPlainly),
    showBlocked() {
      update.blocked = true;
      withNotice((n) => n.show(TEXT_BLOCKED), askPlainly);
    },
    explain(error) {
      if (!update.ready || !LOAD_FAILURE.test(String(error?.message ?? error ?? ""))) return "";
      update.showBlocked();
      return TEXT_BLOCKED;
    },
    keepsDraft: (key, find) => keepers.set(key, find),
  };
  window.voxUpdate = update;

  // A primeira instalação também troca o controlador: não é versão nova.
  navigator.serviceWorker.addEventListener?.("controllerchange", () => {
    if (controlled) {
      update.ready = true;
      withNotice((n) => n.show());
    }
    controlled = true;
  });
  window.addEventListener("unhandledrejection", (event) => update.explain(event.reason));
  window.addEventListener("hashchange", () => typed.clear());
  window.addEventListener("input", ({ target }) => {
    if (target?.id || target?.name) typed.set(target.id || target.name, target.value);
  }, true);

  // Antes da troca, o aviso ainda vem da versão desta aba.
  function watch(registration) {
    const prepare = () => { if (controlled) load(); };
    registration?.addEventListener?.("updatefound", prepare);
    if (registration?.installing) prepare();
  }
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").then(watch).catch((err) => {
      console.warn("[vox boot-sw] service worker não registrou:", err);
    });
  });
}
