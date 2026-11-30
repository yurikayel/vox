import globals from "globals";

/** @type {import('eslint').Linter.Config[]} */
export default [
  {
    ignores: ["client/js/mock.js", "docs/**", "node_modules/**"],
  },
  {
    files: ["client/js/**/*.js", "client/sw.js", "client/aviso/**/*.js", "client/embed/**/*.js", "client/boot-frame-guard.js", "workers/**/*.js", "scripts/**/*.mjs", "tools/**/*.mjs", "tools/media-bench/**/*.js"],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: "module",
      globals: {
        ...globals.browser,
        ...globals.node,
        self: "readonly",
        caches: "readonly",
        clients: "readonly",
        indexedDB: "readonly",
        IDBKeyRange: "readonly",
        crypto: "readonly",
        RTCPeerConnection: "readonly",
        RTCDataChannel: "readonly",
        BroadcastChannel: "readonly",
        navigator: "readonly",
        location: "readonly",
        document: "readonly",
        window: "readonly",
        fetch: "readonly",
        URL: "readonly",
        URLSearchParams: "readonly",
        TextEncoder: "readonly",
        TextDecoder: "readonly",
        structuredClone: "readonly",
        btoa: "readonly",
        atob: "readonly",
        Blob: "readonly",
        FileReader: "readonly",
        FormData: "readonly",
        AbortController: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        requestAnimationFrame: "readonly",
        CustomEvent: "readonly",
        Event: "readonly",
        HTMLElement: "readonly",
        MutationObserver: "readonly",
        Notification: "readonly",
        ServiceWorkerRegistration: "readonly",
      },
    },
    rules: {
      // Limites do docs/HARDENING.md. No client/ são ERRO e quebram o CI (o código já está limpo).
      complexity: ["error", 15],
      "max-depth": ["error", 4],
      "max-lines-per-function": ["error", { max: 30, skipComments: true, skipBlankLines: true }],
      // Dívida zerada em 09/11 (17 funções viraram objeto de opções; 1 parâmetro morto removido): promovida a erro.
      "max-params": ["error", 5],
      // Perfil v3.2: arquivo de produção > 350 linhas (sem comentários e brancas) é aviso legado.
      "max-lines": ["warn", { max: 350, skipComments: true, skipBlankLines: true }],
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      // Nome sem import quebra só quando o caminho roda (escapeHtml, brcode e listing em screens-community, 2026-11-16).
      "no-undef": "error",
      // Código não nasce de texto: a catraca por símbolo isenta elemento literal de array de uma linha (SHELL_ASSETS), e
      // `new Function(LISTA.join(";"))` ou `eval` esconderiam código ali. Sem uso hoje (confirmado pelo lint).
      "no-eval": "error",
      "no-new-func": "error",
      "no-implied-eval": "error",
    },
  },
  {
    // client/vendor (código de terceiros, fora das regras de tamanho): só as 3 regras de eval, para código não nascer de texto.
    files: ["client/vendor/**/*.js"],
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: { ...globals.browser, ...globals.node } },
    rules: { "no-eval": "error", "no-new-func": "error", "no-implied-eval": "error" },
  },
  {
    // Testes: até 45 linhas por caso de teste (o callback de test/it), como aviso legado.
    files: ["tests/**/*.js"],
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: { ...globals.node, ...globals.browser } },
    rules: {
      "max-lines-per-function": ["warn", { max: 45, skipComments: true, skipBlankLines: true }],
      "max-depth": ["warn", 4],
      complexity: ["warn", 15],
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // scripts/ e tools/: mesmos limites como aviso até a dívida medida em 09/11 ser paga.
    files: ["scripts/**/*.mjs", "tools/**/*.mjs", "tools/media-bench/**/*.js"],
    rules: {
      complexity: ["warn", 15],
      "max-depth": ["warn", 4],
      "max-lines-per-function": ["warn", { max: 30, skipComments: true, skipBlankLines: true }],
      "max-params": ["warn", 5],
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
];
