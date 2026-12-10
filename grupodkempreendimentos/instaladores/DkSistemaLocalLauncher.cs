using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;

/**
 * Serve a programação instalada neste PC e encaminha /api/* ao servidor de dados.
 * HTML/JS/CSS = disco local | Banco = 192.168.1.107:3000
 * Ao abrir / ao ligar ao servidor: atualiza sozinho para a versão do almoxarifado.
 */
class DkSistemaLocalLauncher {
  const int PreferPort = 17845;
  const string DataServerDefault = "http://192.168.1.107:3000";
  static readonly string BaseDir = Path.Combine(
    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
    "GrupoDK", "SistemaRedeInterna");
  static readonly string PortalDir = Path.Combine(BaseDir, "portal");
  static readonly string ConfigPath = Path.Combine(BaseDir, "config.json");

  static HttpListener listener;
  static string dataServer;
  static string localOrigin;
  static volatile bool running = true;

  [STAThread]
  static void Main(string[] args) {
    Application.EnableVisualStyles();
    bool createdNew;
    using (var mutex = new Mutex(true, @"Local\DKSistemaRedeInternaLauncher", out createdNew)) {
      try {
        if (!Directory.Exists(PortalDir) || !File.Exists(Path.Combine(PortalDir, "app-local.html"))) {
          MessageBox.Show(
            "Programação do Sistema DK não encontrada neste PC.\n\nExecute o instalador novamente (precisa da rede do almoxarifado).",
            "DK Sistema", MessageBoxButtons.OK, MessageBoxIcon.Warning);
          return;
        }

        dataServer = ReadDataServer().TrimEnd('/');
        /* Sempre que o APP é acionado e liga ao servidor: atualiza para a versão nova. */
        try { SyncPortalFromServer(true); } catch { }

        /* Já está a correr (ícone na bandeja): sincroniza e reabre — não disputa a porta. */
        if (!createdNew) {
          OpenExistingInstance();
          return;
        }
        var port = PreferPort;
        listener = new HttpListener();
        Exception last = null;
        for (var i = 0; i < 40; i++) {
          try {
            port = PreferPort + i;
            listener = new HttpListener();
            listener.Prefixes.Clear();
            listener.Prefixes.Add("http://127.0.0.1:" + port + "/");
            listener.Start();
            last = null;
            break;
          } catch (Exception ex) {
            last = ex;
            try { listener.Close(); } catch { }
            listener = null;
          }
        }
        if (last != null || listener == null || !listener.IsListening) {
          /* Portas presas: tenta abrir a cópia que já está na bandeja. */
          if (OpenExistingInstance()) return;
          MessageBox.Show(
            "Não foi possível abrir a porta local.\n\n" +
            "1) Clique com o botão direito no ícone DK junto ao relógio → Sair\n" +
            "2) Abra o app de novo\n\n" +
            (last != null ? last.Message : ""),
            "DK Sistema",
            MessageBoxButtons.OK, MessageBoxIcon.Error);
          return;
        }

        localOrigin = "http://127.0.0.1:" + port;
        WriteRuntimeConfig(port);
        OpenBrowser(localOrigin);

        ThreadPool.QueueUserWorkItem(_ => AcceptLoop());
        Application.Run(new HiddenContext());
      } catch (Exception ex) {
        MessageBox.Show("Falha ao iniciar o app local:\n" + ex.Message, "DK Sistema",
          MessageBoxButtons.OK, MessageBoxIcon.Error);
      } finally {
        running = false;
        try { if (listener != null && listener.IsListening) listener.Stop(); } catch { }
        try { if (listener != null) listener.Close(); } catch { }
      }
    }
  }

  static bool OpenExistingInstance() {
    try {
      var origin = ReadLocalOriginFromConfig();
      if (string.IsNullOrEmpty(origin)) {
        for (var p = PreferPort; p < PreferPort + 40; p++) {
          if (ProbeLocal(p)) {
            origin = "http://127.0.0.1:" + p;
            break;
          }
        }
      }
      if (string.IsNullOrEmpty(origin)) return false;
      OpenBrowser(origin);
      return true;
    } catch {
      return false;
    }
  }

  static bool ProbeLocal(int port) {
    try {
      var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/dk-versao.json");
      req.Method = "GET";
      req.Timeout = 800;
      req.ReadWriteTimeout = 800;
      using (var res = (HttpWebResponse)req.GetResponse()) {
        return (int)res.StatusCode >= 200 && (int)res.StatusCode < 500;
      }
    } catch (WebException we) {
      var res = we.Response as HttpWebResponse;
      return res != null;
    } catch {
      return false;
    }
  }

  static string ReadLocalOriginFromConfig() {
    try {
      if (!File.Exists(ConfigPath)) return "";
      var txt = File.ReadAllText(ConfigPath, Encoding.UTF8);
      var key = "\"serverUrl\"";
      var i = txt.IndexOf(key, StringComparison.OrdinalIgnoreCase);
      if (i < 0) return "";
      var colon = txt.IndexOf(':', i);
      var q1 = txt.IndexOf('"', colon + 1);
      var q2 = txt.IndexOf('"', q1 + 1);
      if (q1 < 0 || q2 < 0) return "";
      var v = txt.Substring(q1 + 1, q2 - q1 - 1).Trim();
      if (string.IsNullOrEmpty(v)) return "";
      // serverUrl pode ser URL completa do app-local — extrair origem
      try {
        var u = new Uri(v);
        return u.GetLeftPart(UriPartial.Authority).TrimEnd('/');
      } catch {
        return "";
      }
    } catch {
      return "";
    }
  }

  static void OpenBrowser(string origin) {
    var url = origin.TrimEnd('/') + "/app-local.html?dkModo=local&nocache=" + DateTime.UtcNow.Ticks;
    var browser = FindBrowser("msedge.exe");
    if (string.IsNullOrEmpty(browser)) browser = FindBrowser("chrome.exe");
    if (!string.IsNullOrEmpty(browser)) {
      Process.Start(new ProcessStartInfo {
        FileName = browser,
        Arguments = "--app=\"" + url + "\" --new-window",
        UseShellExecute = true
      });
    } else {
      Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
    }
  }

  class HiddenContext : ApplicationContext {
    public HiddenContext() {
      // processo fica vivo enquanto o launcher corre (serve ficheiros + proxy)
      var notify = new NotifyIcon {
        Icon = System.Drawing.SystemIcons.Application,
        Visible = true,
        Text = "DK Sistema (rede interna) — programação local"
      };
      var menu = new ContextMenuStrip();
      menu.Items.Add("Abrir Sistema DK", null, (s, e) => {
        try { SyncPortalFromServer(false); } catch { }
        try {
          Process.Start(new ProcessStartInfo {
            FileName = localOrigin + "/app-local.html?dkModo=local&nocache=" + DateTime.UtcNow.Ticks,
            UseShellExecute = true
          });
        } catch { }
      });
      menu.Items.Add("Atualizar agora do servidor", null, (s, e) => {
        try {
          SyncPortalFromServer(true);
          MessageBox.Show(
            "Programação atualizada a partir do servidor.\nAbra o Sistema DK de novo para ver a versão nova.",
            "DK Sistema", MessageBoxButtons.OK, MessageBoxIcon.Information);
        } catch (Exception ex) {
          MessageBox.Show("Não foi possível atualizar:\n" + ex.Message, "DK Sistema",
            MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
      });
      menu.Items.Add("Sair", null, (s, e) => {
        notify.Visible = false;
        running = false;
        try { listener.Stop(); } catch { }
        Application.Exit();
      });
      notify.ContextMenuStrip = menu;
      notify.DoubleClick += (s, e) => {
        try { SyncPortalFromServer(false); } catch { }
        try {
          Process.Start(new ProcessStartInfo {
            FileName = localOrigin + "/app-local.html?dkModo=local&nocache=" + DateTime.UtcNow.Ticks,
            UseShellExecute = true
          });
        } catch { }
      };
    }
  }

  static void AcceptLoop() {
    while (running) {
      try {
        var ctx = listener.GetContext();
        ThreadPool.QueueUserWorkItem(_ => Handle(ctx));
      } catch {
        if (!running) break;
      }
    }
  }

  static void Handle(HttpListenerContext ctx) {
    try {
      var req = ctx.Request;
      var path = req.Url.AbsolutePath;
      if (string.IsNullOrEmpty(path) || path == "/") path = "/app-local.html";

      if (path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)) {
        ProxyApi(ctx);
        return;
      }

      ServeStatic(ctx, path);
    } catch {
      try { ctx.Response.StatusCode = 500; ctx.Response.Close(); } catch { }
    }
  }

  static void ProxyApi(HttpListenerContext ctx) {
    var req = ctx.Request;
    var target = dataServer + req.Url.PathAndQuery;
    var outReq = (HttpWebRequest)WebRequest.Create(target);
    outReq.Method = req.HttpMethod;
    outReq.Timeout = 120000;
    outReq.ReadWriteTimeout = 120000;
    outReq.ContentType = req.ContentType;
    outReq.UserAgent = req.UserAgent ?? "DK-Local-Launcher";
    outReq.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;

    foreach (string key in req.Headers.AllKeys) {
      if (key == null) continue;
      var lk = key.ToLowerInvariant();
      if (lk == "host" || lk == "content-length" || lk == "connection" || lk == "content-type") continue;
      try { outReq.Headers[key] = req.Headers[key]; } catch { }
    }

    if (req.HasEntityBody) {
      using (var input = req.InputStream)
      using (var output = outReq.GetRequestStream()) {
        input.CopyTo(output);
      }
    }

    HttpWebResponse outRes = null;
    try {
      outRes = (HttpWebResponse)outReq.GetResponse();
    } catch (WebException we) {
      outRes = we.Response as HttpWebResponse;
      if (outRes == null) {
        ctx.Response.StatusCode = 502;
        var err = Encoding.UTF8.GetBytes("{\"ok\":false,\"reason\":\"proxy_servidor_indisponivel\"}");
        ctx.Response.ContentType = "application/json; charset=utf-8";
        ctx.Response.OutputStream.Write(err, 0, err.Length);
        ctx.Response.Close();
        return;
      }
    }

    using (outRes) {
      ctx.Response.StatusCode = (int)outRes.StatusCode;
      ctx.Response.ContentType = outRes.ContentType;
      foreach (string key in outRes.Headers.AllKeys) {
        if (key == null) continue;
        var lk = key.ToLowerInvariant();
        if (lk == "content-length" || lk == "transfer-encoding" || lk == "connection") continue;
        try { ctx.Response.Headers[key] = outRes.Headers[key]; } catch { }
      }
      using (var src = outRes.GetResponseStream())
      using (var dst = ctx.Response.OutputStream) {
        if (src != null) src.CopyTo(dst);
      }
      ctx.Response.Close();
    }
  }

  static string FetchText(string url) {
    var req = (HttpWebRequest)WebRequest.Create(url);
    req.Method = "GET";
    req.Timeout = 20000;
    req.ReadWriteTimeout = 20000;
    req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
    req.Headers["Cache-Control"] = "no-cache";
    using (var res = (HttpWebResponse)req.GetResponse()) {
      if ((int)res.StatusCode < 200 || (int)res.StatusCode >= 300) return "";
      using (var src = res.GetResponseStream())
      using (var sr = new StreamReader(src ?? Stream.Null, Encoding.UTF8)) {
        return sr.ReadToEnd();
      }
    }
  }

  static string ExtractVersao(string json) {
    if (string.IsNullOrEmpty(json)) return "";
    var key = "\"versao\"";
    var i = json.IndexOf(key, StringComparison.OrdinalIgnoreCase);
    if (i < 0) return json.Trim();
    var colon = json.IndexOf(':', i);
    var q1 = json.IndexOf('"', colon + 1);
    var q2 = json.IndexOf('"', q1 + 1);
    if (q1 < 0 || q2 < 0) return json.Trim();
    return json.Substring(q1 + 1, q2 - q1 - 1).Trim();
  }

  static void DownloadBytesToFile(string url, string dest) {
    var req = (HttpWebRequest)WebRequest.Create(url);
    req.Method = "GET";
    req.Timeout = 180000;
    req.ReadWriteTimeout = 180000;
    req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
    req.Headers["Cache-Control"] = "no-cache";
    using (var res = (HttpWebResponse)req.GetResponse()) {
      if ((int)res.StatusCode < 200 || (int)res.StatusCode >= 300) {
        throw new Exception("HTTP " + (int)res.StatusCode + " em " + url);
      }
      using (var src = res.GetResponseStream())
      using (var ms = new MemoryStream()) {
        if (src == null) throw new Exception("Resposta vazia: " + url);
        src.CopyTo(ms);
        var bytes = ms.ToArray();
        if (bytes.Length < 32) throw new Exception("Ficheiro demasiado pequeno: " + url);
        var tmp = dest + ".tmp";
        File.WriteAllBytes(tmp, bytes);
        if (File.Exists(dest)) File.Delete(dest);
        File.Move(tmp, dest);
      }
    }
  }

  static void ExtractZipOverwrite(string zipPath, string destDir) {
    Directory.CreateDirectory(destDir);
    using (var zip = ZipFile.OpenRead(zipPath)) {
      foreach (var entry in zip.Entries) {
        if (string.IsNullOrEmpty(entry.Name) && entry.FullName.EndsWith("/")) continue;
        var rel = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
        var outPath = Path.GetFullPath(Path.Combine(destDir, rel));
        if (!outPath.StartsWith(Path.GetFullPath(destDir), StringComparison.OrdinalIgnoreCase)) continue;
        var dir = Path.GetDirectoryName(outPath);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        if (string.IsNullOrEmpty(entry.Name)) continue;
        entry.ExtractToFile(outPath, true);
      }
    }
  }

  static void SyncCriticalFiles() {
    string[] files = {
      "app-local.html",
      "index.html",
      "app.js",
      "portal-locadora-ui.js",
      "portal-supabase-sync.js",
      "portal-financeiro-ceo.js",
      "portal-manutencao-rapida.js",
      "portal-manutencao-cliente.js",
      "portal-lancamento-multa.js",
      "portal-pagamento-store.js",
      "dk-modo-local.js",
      "dk-versao-local.js",
      "dk-versao.json",
      "dk-oficial-cadastro-guard.js",
      "dk-portal-api-auth.js",
      "dk-offline-operacao.js",
      "styles.css",
      "home-unit-nav.js"
    };
    foreach (var name in files) {
      try {
        DownloadBytesToFile(dataServer + "/" + name + "?nocache=" + DateTime.UtcNow.Ticks,
          Path.Combine(PortalDir, name));
      } catch {
        /* mantém cópia local se o servidor falhar neste ficheiro */
      }
    }
  }

  static void TryUpdateFromZip() {
    var zipPath = Path.Combine(BaseDir, "dk-portal-offline.zip");
    DownloadBytesToFile(
      dataServer + "/instaladores/dk-portal-offline.zip?nocache=" + DateTime.UtcNow.Ticks,
      zipPath);
    ExtractZipOverwrite(zipPath, PortalDir);
  }

  static void TryStageLauncherUpdate() {
    try {
      var current = Path.Combine(BaseDir, "DK-Sistema-Local-Launcher.exe");
      var staged = Path.Combine(BaseDir, "DK-Sistema-Local-Launcher.exe.new");
      DownloadBytesToFile(
        dataServer + "/instaladores/DK-Sistema-Local-Launcher.exe?nocache=" + DateTime.UtcNow.Ticks,
        staged);
      if (!File.Exists(staged) || new FileInfo(staged).Length < 1024) return;
      /* Não substitui o EXE em execução — fica .new para a próxima abertura via setup/cmd. */
      var bat = Path.Combine(BaseDir, "aplicar-launcher-novo.cmd");
      File.WriteAllText(bat,
        "@echo off\r\n" +
        "timeout /t 2 /nobreak >nul\r\n" +
        "if exist \"" + staged + "\" (\r\n" +
        "  copy /Y \"" + staged + "\" \"" + current + "\" >nul\r\n" +
        "  del /F /Q \"" + staged + "\" >nul 2>&1\r\n" +
        ")\r\n",
        Encoding.ASCII);
    } catch {
      /* opcional */
    }
  }

  /**
   * forceFull=true: força pacote completo (abertura do ícone).
   * forceFull=false: só atualiza se a versão do servidor for diferente.
   */
  static void SyncPortalFromServer(bool forceFull) {
    Directory.CreateDirectory(PortalDir);
    Directory.CreateDirectory(BaseDir);

    string remoteJson = "";
    try {
      remoteJson = FetchText(dataServer + "/dk-versao.json?nocache=" + DateTime.UtcNow.Ticks);
    } catch {
      return; /* sem servidor = sem atualização; mantém o que já está no PC */
    }
    if (string.IsNullOrEmpty(remoteJson)) return;

    var remoteVer = ExtractVersao(remoteJson);
    var localVersaoPath = Path.Combine(PortalDir, "dk-versao.json");
    var localJson = File.Exists(localVersaoPath) ? File.ReadAllText(localVersaoPath, Encoding.UTF8) : "";
    var localVer = ExtractVersao(localJson);
    var needsFull =
      forceFull ||
      string.IsNullOrEmpty(localVer) ||
      !string.Equals(remoteVer, localVer, StringComparison.OrdinalIgnoreCase) ||
      !File.Exists(Path.Combine(PortalDir, "index.html")) ||
      !File.Exists(Path.Combine(PortalDir, "portal-supabase-sync.js"));

    if (needsFull) {
      try { TryUpdateFromZip(); } catch { /* cai nos ficheiros críticos */ }
    }
    SyncCriticalFiles();
    try {
      File.WriteAllText(localVersaoPath, remoteJson, Encoding.UTF8);
    } catch { }
    try { TryStageLauncherUpdate(); } catch { }
  }

  static void ServeStatic(HttpListenerContext ctx, string urlPath) {
    var rel = urlPath.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
    // bloqueia path traversal
    var full = Path.GetFullPath(Path.Combine(PortalDir, rel));
    if (!full.StartsWith(Path.GetFullPath(PortalDir), StringComparison.OrdinalIgnoreCase)) {
      ctx.Response.StatusCode = 403;
      ctx.Response.Close();
      return;
    }

    var extWanted = Path.GetExtension(full).ToLowerInvariant();
    /* HTML/JS/CSS/JSON: tenta o servidor primeiro (código/versão sempre actual). */
    if (extWanted == ".html" || extWanted == ".js" || extWanted == ".css" || extWanted == ".mjs" || extWanted == ".json") {
      try {
        var req = (HttpWebRequest)WebRequest.Create(dataServer + urlPath);
        req.Method = "GET";
        req.Timeout = 45000;
        req.ReadWriteTimeout = 45000;
        req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
        using (var res = (HttpWebResponse)req.GetResponse()) {
          if ((int)res.StatusCode >= 200 && (int)res.StatusCode < 300) {
            ctx.Response.StatusCode = (int)res.StatusCode;
            ctx.Response.ContentType = string.IsNullOrEmpty(res.ContentType) ? Mime(extWanted) : res.ContentType;
            ctx.Response.Headers["Cache-Control"] = "no-store";
            using (var src = res.GetResponseStream())
            using (var dst = ctx.Response.OutputStream) {
              if (src != null) src.CopyTo(dst);
            }
            ctx.Response.Close();
            return;
          }
        }
      } catch {
        /* cai no disco local */
      }
    }

    if (!File.Exists(full)) {
      // SPA fallback
      var index = Path.Combine(PortalDir, "index.html");
      if (File.Exists(index) && string.IsNullOrEmpty(Path.GetExtension(full))) {
        full = index;
      } else {
        ctx.Response.StatusCode = 404;
        var msg = Encoding.UTF8.GetBytes("Não encontrado: " + urlPath);
        ctx.Response.OutputStream.Write(msg, 0, msg.Length);
        ctx.Response.Close();
        return;
      }
    }

    var ext = Path.GetExtension(full).ToLowerInvariant();
    ctx.Response.ContentType = Mime(ext);
    ctx.Response.Headers["Cache-Control"] = "no-store";
    var bytes = File.ReadAllBytes(full);
    ctx.Response.ContentLength64 = bytes.Length;
    ctx.Response.OutputStream.Write(bytes, 0, bytes.Length);
    ctx.Response.Close();
  }

  static string Mime(string ext) {
    switch (ext) {
      case ".html": return "text/html; charset=utf-8";
      case ".js": return "application/javascript; charset=utf-8";
      case ".css": return "text/css; charset=utf-8";
      case ".json": return "application/json; charset=utf-8";
      case ".png": return "image/png";
      case ".jpg":
      case ".jpeg": return "image/jpeg";
      case ".svg": return "image/svg+xml";
      case ".ico": return "image/x-icon";
      case ".woff2": return "font/woff2";
      case ".webp": return "image/webp";
      default: return "application/octet-stream";
    }
  }

  static string ReadDataServer() {
    try {
      if (!File.Exists(ConfigPath)) return DataServerDefault;
      var txt = File.ReadAllText(ConfigPath, Encoding.UTF8);
      var key = "\"dataServerUrl\"";
      var i = txt.IndexOf(key, StringComparison.OrdinalIgnoreCase);
      if (i < 0) return DataServerDefault;
      var colon = txt.IndexOf(':', i);
      var q1 = txt.IndexOf('"', colon + 1);
      var q2 = txt.IndexOf('"', q1 + 1);
      if (q1 < 0 || q2 < 0) return DataServerDefault;
      var v = txt.Substring(q1 + 1, q2 - q1 - 1).Trim();
      return string.IsNullOrEmpty(v) ? DataServerDefault : v;
    } catch {
      return DataServerDefault;
    }
  }

  static void WriteRuntimeConfig(int port) {
    try {
      Directory.CreateDirectory(BaseDir);
      var json =
        "{\n" +
        "  \"serverUrl\": \"http://127.0.0.1:" + port + "/app-local.html?dkModo=local\",\n" +
        "  \"dataServerUrl\": \"" + dataServer.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\",\n" +
        "  \"modo\": \"local-codigo-offline\",\n" +
        "  \"portalDir\": \"" + PortalDir.Replace("\\", "\\\\") + "\",\n" +
        "  \"atualizadoEm\": \"" + DateTime.Now.ToString("o") + "\"\n" +
        "}\n";
      File.WriteAllText(ConfigPath, json, Encoding.UTF8);
    } catch { }
  }

  static string FindBrowser(string exeName) {
    var pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
    var pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
    var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    string[] candidates = {
      Path.Combine(pf, "Microsoft", "Edge", "Application", exeName),
      Path.Combine(pf86, "Microsoft", "Edge", "Application", exeName),
      Path.Combine(local, "Google", "Chrome", "Application", exeName),
      Path.Combine(pf, "Google", "Chrome", "Application", exeName),
      Path.Combine(pf86, "Google", "Chrome", "Application", exeName),
    };
    foreach (var c in candidates) {
      if (File.Exists(c)) return c;
    }
    return "";
  }
}
