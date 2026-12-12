using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Text;
using System.Windows.Forms;

/**
 * Instala a programação completa do Sistema DK neste PC (offline).
 * O atalho abre o launcher local; /api vai ao servidor de dados (banco).
 */
class DkSistemaLocalSetup {
  const string DataServer = "http://192.168.1.107:3000";
  const string PackageUrl = DataServer + "/instaladores/dk-portal-offline.zip";
  const string LauncherUrl = DataServer + "/instaladores/DK-Sistema-Local-Launcher.exe";
  const string AppName = "SISTEMA DK";
  const string AppNameAlt = "DK Sistema (Rede Interna)";
  const string AppVersao = "2.7";

  static readonly string BaseDir = Path.Combine(
    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
    "GrupoDK", "SistemaRedeInterna");
  static readonly string PortalDir = Path.Combine(BaseDir, "portal");
  static readonly string LauncherPath = Path.Combine(BaseDir, "DK-Sistema-Local-Launcher.exe");

  [STAThread]
  static void Main() {
    try {
      Application.EnableVisualStyles();
      Directory.CreateDirectory(BaseDir);
      Directory.CreateDirectory(PortalDir);

      using (var progress = new Form()) {
        progress.Text = "DK Sistema — a instalar programação offline";
        progress.Width = 480;
        progress.Height = 140;
        progress.StartPosition = FormStartPosition.CenterScreen;
        progress.FormBorderStyle = FormBorderStyle.FixedDialog;
        progress.MaximizeBox = false;
        progress.MinimizeBox = false;
        var label = new Label {
          Left = 16, Top = 24, Width = 430, Height = 60,
          Text = "A descarregar a programação do Sistema DK do almoxarifado...\nIsto pode demorar 1–2 minutos."
        };
        progress.Controls.Add(label);
        progress.Show();
        Application.DoEvents();

        // 1) pacote da programação
        label.Text = "1/3 — A descarregar dk-portal-offline.zip...";
        Application.DoEvents();
        var zipPath = Path.Combine(BaseDir, "dk-portal-offline.zip");
        DownloadFile(PackageUrl, zipPath);

        label.Text = "2/3 — A extrair programação neste PC...";
        Application.DoEvents();
        ExtractZipOverwrite(zipPath, PortalDir);
        try { File.Delete(zipPath); } catch { }

        // 2) launcher
        label.Text = "3/3 — A instalar o launcher local...";
        Application.DoEvents();
        var localLauncher = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "DK-Sistema-Local-Launcher.exe");
        if (File.Exists(localLauncher)) {
          File.Copy(localLauncher, LauncherPath, true);
        } else {
          DownloadFile(LauncherUrl, LauncherPath);
        }

        var iconSrc = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "icon-grupodk.ico");
        var iconDst = Path.Combine(BaseDir, "dk-sistema.ico");
        if (File.Exists(iconSrc)) File.Copy(iconSrc, iconDst, true);
        if (!File.Exists(iconDst)) {
          try { DownloadFile(DataServer + "/instaladores/icon-grupodk.ico", iconDst); } catch { }
        }

        File.WriteAllText(
          Path.Combine(BaseDir, "config.json"),
          "{\n" +
          "  \"dataServerUrl\": \"" + DataServer + "\",\n" +
          "  \"modo\": \"local-codigo-offline\",\n" +
          "  \"portalDir\": \"" + PortalDir.Replace("\\", "\\\\") + "\",\n" +
          "  \"instaladoEm\": \"" + DateTime.Now.ToString("o") + "\"\n" +
          "}\n",
          Encoding.UTF8);

        CreateShortcuts(iconDst);
        progress.Close();
      }

      var appLocal = Path.Combine(PortalDir, "app-local.html");
      if (!File.Exists(appLocal) || !File.Exists(LauncherPath)) {
        throw new Exception("Instalação incompleta: faltam ficheiros do portal ou do launcher.");
      }

      MessageBox.Show(
        "Instalação concluída.\n\n" +
        "Neste PC ficou a PROGRAMAÇÃO do Sistema DK.\n" +
        "O BANCO DE DADOS continua no servidor " + DataServer.Replace("http://", "") + ".\n\n" +
        "Ícone na Área de Trabalho e Menu Iniciar → Grupo DK.\n" +
        "Sempre que abrir o app e ele ligar ao servidor, a versão nova atualiza sozinha.",
        "DK Sistema — Rede Interna",
        MessageBoxButtons.OK,
        MessageBoxIcon.Information);

      Process.Start(new ProcessStartInfo {
        FileName = LauncherPath,
        WorkingDirectory = BaseDir,
        UseShellExecute = true
      });
    } catch (Exception ex) {
      MessageBox.Show(
        "Falha na instalação:\n" + ex.Message +
        "\n\nConfirme que este PC está na rede do almoxarifado (192.168.1.107).",
        "DK Sistema",
        MessageBoxButtons.OK,
        MessageBoxIcon.Error);
    }
  }

  static void DownloadFile(string url, string dest) {
    ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
    using (var wc = new WebClient()) {
      wc.Headers.Add("Cache-Control", "no-cache");
      var tmp = dest + ".tmp";
      if (File.Exists(tmp)) File.Delete(tmp);
      wc.DownloadFile(url, tmp);
      if (File.Exists(dest)) File.Delete(dest);
      File.Move(tmp, dest);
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

  static void AddDesktopDir(System.Collections.Generic.List<string> dirs, string p) {
    if (string.IsNullOrEmpty(p)) return;
    try { p = Path.GetFullPath(p); } catch { return; }
    if (!Directory.Exists(p)) return;
    for (int i = 0; i < dirs.Count; i++) {
      if (string.Equals(dirs[i], p, StringComparison.OrdinalIgnoreCase)) return;
    }
    dirs.Add(p);
  }

  static void CreateShortcuts(string iconPath) {
    var dirs = new System.Collections.Generic.List<string>();
    AddDesktopDir(dirs, Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory));
    AddDesktopDir(dirs, Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory));
    AddDesktopDir(dirs, Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Desktop"));
    var od = Environment.GetEnvironmentVariable("OneDrive");
    if (!string.IsNullOrEmpty(od)) {
      AddDesktopDir(dirs, Path.Combine(od, "Desktop"));
      AddDesktopDir(dirs, Path.Combine(od, "Area de Trabalho"));
    }
    var pub = Environment.GetEnvironmentVariable("PUBLIC");
    if (!string.IsNullOrEmpty(pub)) {
      AddDesktopDir(dirs, Path.Combine(pub, "Desktop"));
      AddDesktopDir(dirs, Path.Combine(pub, "Area de Trabalho"));
    }
    if (dirs.Count == 0) {
      var fallback = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Desktop");
      Directory.CreateDirectory(fallback);
      AddDesktopDir(dirs, fallback);
    }

    var startMenuPrograms = Path.Combine(
      Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), "Programs", "Grupo DK");
    Directory.CreateDirectory(startMenuPrograms);
    dirs.Add(startMenuPrograms);

    string[] names = { AppName, AppNameAlt };
    for (int i = 0; i < dirs.Count; i++) {
      var d = dirs[i];
      for (int n = 0; n < names.Length; n++) {
        try {
          CreateShortcut(Path.Combine(d, names[n] + ".lnk"), LauncherPath, BaseDir, iconPath, "SISTEMA DK VERSAO " + AppVersao);
        } catch { }
      }
      try {
        var bat = Path.Combine(d, "SISTEMA DK.bat");
        File.WriteAllText(bat, "@echo off\r\nstart \"\" \"" + LauncherPath + "\"\r\n", Encoding.ASCII);
      } catch { }
    }
  }

  static void CreateShortcut(string lnkPath, string target, string workDir, string iconPath, string description) {
    var shellType = Type.GetTypeFromProgID("WScript.Shell");
    dynamic shell = Activator.CreateInstance(shellType);
    dynamic shortcut = shell.CreateShortcut(lnkPath);
    shortcut.TargetPath = target;
    shortcut.WorkingDirectory = workDir;
    shortcut.WindowStyle = 1;
    shortcut.Description = description;
    if (!string.IsNullOrEmpty(iconPath) && File.Exists(iconPath)) {
      shortcut.IconLocation = iconPath;
    }
    shortcut.Save();
  }
}
