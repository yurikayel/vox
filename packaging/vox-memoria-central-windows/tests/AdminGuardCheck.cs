// Rotas de administração do nó (VaultOwnerGuard.cs): token exigido e CORS sem "*". Roda em test-genesis-guard.ps1.
using System; using Vox.VoxMemoria;
class A {
  static int fails = 0;
  static void Eq(object a, object b, string m) { if (!Equals(a, b)) { fails++; Console.WriteLine("FAIL " + m + ": " + a + " != " + b); } else Console.WriteLine("ok   " + m); }
  static NodeRequestHeaders H(string line) { var h = new NodeRequestHeaders(); if (line != null) h.Read(line); return h; }
  static int Main() {
    string[] getAdmin = { "/memory/logs", "/api/logs", "/memory/vaults", "/api/vaults", "/memory/telemetry", "/api/telemetry", "/memory/checkpoint" };
    foreach (string p in getAdmin) { Eq(NodeRequestGuard.IsAdminRoute("GET", p), true, "GET admin " + p); Eq(NodeRequestGuard.IsAdminRoute("HEAD", p), true, "HEAD admin " + p); }
    foreach (string p in new[] { "/memory/pause", "/memory/resume", "/memory/checkpoint" }) Eq(NodeRequestGuard.IsAdminRoute("POST", p), true, "POST admin " + p);
    foreach (string p in new[] { "/health", "/memory/status", "/memory/state", "/memory/vault/x", "/memory/ingest", "/memory/sync", "/vox/mirror" }) {
      Eq(NodeRequestGuard.IsAdminRoute("GET", p) || NodeRequestGuard.IsAdminRoute("POST", p), false, "rota publica " + p);
    }
    Eq(NodeRequestGuard.IsAdminRoute("POST", "/memory/pause/"), true, "barra final nao escapa");
    Eq(NodeRequestGuard.TokenValid(H(null), "abc"), false, "sem token");
    Eq(NodeRequestGuard.TokenValid(H("X-Vox-Node-Token: errado"), "abc"), false, "token errado");
    Eq(NodeRequestGuard.TokenValid(H("X-Vox-Node-Token: abc"), "abc"), true, "X-Vox-Node-Token");
    Eq(NodeRequestGuard.TokenValid(H("X-Vox-Control-Token: abc"), "abc"), true, "X-Vox-Control-Token");
    Eq(NodeRequestGuard.TokenValid(H("Authorization: Bearer abc"), "abc"), true, "Bearer");
    Eq(NodeRequestGuard.TokenValid(H("X-Vox-Node-Token: abc"), ""), false, "esperado vazio nunca vale");
    Eq(NodeRequestGuard.TokenValid(H("X-Vox-Node-Token: "), ""), false, "vazio contra vazio");
    Eq(NodeRequestGuard.CorsAllowOrigin("*"), null, "curinga recusado");
    Eq(NodeRequestGuard.CorsAllowOrigin("https://evil.example"), null, "origem alheia sem CORS");
    Eq(NodeRequestGuard.CorsAllowOrigin(""), null, "sem Origin sem CORS");
    Eq(NodeRequestGuard.CorsAllowOrigin("https://vox-9df.pages.dev"), "https://vox-9df.pages.dev", "origem do app ecoada");
    Eq(NodeRequestGuard.CorsAllowOrigin("http://127.0.0.1:3921"), "http://127.0.0.1:3921", "loopback ecoado");
    string csp = NodeRequestGuard.DashboardCsp("<html><script>alert(1)</script><script src=\"x.js\"></script></html>");
    string hash = Convert.ToBase64String(System.Security.Cryptography.SHA256.Create().ComputeHash(System.Text.Encoding.UTF8.GetBytes("alert(1)")));
    Eq(csp.Contains("script-src 'sha256-" + hash + "';"), true, "CSP: hash do script inline, sem unsafe-inline");
    Eq(csp.Contains("script-src 'unsafe-inline'"), false, "CSP: script sem unsafe-inline");
    Eq(csp.Contains("default-src 'none'") && csp.Contains("frame-ancestors 'self'") && csp.Contains("base-uri 'none'"), true, "CSP: base restritiva");
    Eq(NodeRequestGuard.DashboardCsp("<p>sem script</p>").Contains("script-src;"), true, "CSP: sem script, nenhum script");
    Eq(NodeRequestGuard.ApiCsp, "default-src 'none'; frame-ancestors 'none'", "CSP da API");
    Console.WriteLine(fails == 0 ? "ALL OK" : fails + " FAILED");
    return fails;
  }
}
