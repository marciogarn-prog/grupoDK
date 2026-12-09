using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

class DkSistemaLocalSetup {
  const string ServerUrl = "http://192.168.1.107:3000/?dkModo=local#locadora/empresa";
  const string AppName = "DK Sistema (Rede Interna)";

  [STAThread]
  static void Main() {
    try {
      Application.EnableVisualStyles();
      var baseDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "GrupoDK", "SistemaRedeInterna");
      Directory.CreateDirectory(baseDir);

      File.WriteAllText(
        Path.Combine(baseDir, "config.json"),
        "{\n  \"serverUrl\": \"" + ServerUrl.Replace("\"", "") + "\",\n  \"modo\": \"local\",\n  \"instaladoEm\": \"" +
        DateTime.Now.ToString("o") + "\"\n}\n",
        Encoding.UTF8);

      var iconSrc = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "icon-grupodk.ico");
      var iconDst = Path.Combine(baseDir, "dk-sistema.ico");
      if (File.Exists(iconSrc)) File.Copy(iconSrc, iconDst, true);
      if (!File.Exists(iconDst)) {
        try {
          using (var wc = new System.Net.WebClient()) {
            wc.DownloadFile("http://192.168.1.107:3000/instaladores/icon-grupodk.ico", iconDst);
          }
        } catch {
          /* sem ícone custom — o atalho ainda abre o sistema */
        }
      }

      var edge = FindBrowser("msedge.exe");
      var chrome = FindBrowser("chrome.exe");
      var browser = !string.IsNullOrEmpty(edge) ? edge : chrome;

      // Launcher .cmd de reserva
      var cmdPath = Path.Combine(baseDir, "Abrir-DK-Sistema.cmd");
      var cmd = new StringBuilder();
      cmd.AppendLine("@echo off");
      if (!string.IsNullOrEmpty(browser)) {
        cmd.AppendLine("start \"\" \"" + browser + "\" --app=\"" + ServerUrl + "\" --new-window");
      } else {
        cmd.AppendLine("start \"\" \"" + ServerUrl + "\"");
      }
      File.WriteAllText(cmdPath, cmd.ToString(), Encoding.ASCII);

      var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
      var desktop2 = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Desktop");
      var publicDesktop = Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory);
      var startMenuPrograms = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), "Programs", "Grupo DK");
      Directory.CreateDirectory(startMenuPrograms);

      string[] lnkPaths = {
        Path.Combine(desktop, AppName + ".lnk"),
        Path.Combine(desktop2, AppName + ".lnk"),
        Path.Combine(publicDesktop, AppName + ".lnk"),
        Path.Combine(startMenuPrograms, AppName + ".lnk"),
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), AppName + ".lnk"),
      };

      foreach (var lnk in lnkPaths) {
        try {
          if (string.IsNullOrEmpty(lnk)) continue;
          var dir = Path.GetDirectoryName(lnk);
          if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
          if (!string.IsNullOrEmpty(browser)) {
            CreateBrowserShortcut(lnk, browser, ServerUrl, baseDir, iconDst, AppName);
          } else {
            CreateShortcut(lnk, cmdPath, baseDir, iconDst, AppName);
          }
        } catch {
          /* tenta o próximo destino */
        }
      }

      TryPinToStart(Path.Combine(startMenuPrograms, AppName + ".lnk"));

      var createdDesktop = File.Exists(Path.Combine(desktop, AppName + ".lnk"))
        || File.Exists(Path.Combine(desktop2, AppName + ".lnk"))
        || File.Exists(Path.Combine(publicDesktop, AppName + ".lnk"));

      MessageBox.Show(
        "Instalação concluída.\n\n" +
        (createdDesktop ? "Ícone criado na Área de Trabalho.\n" : "Aviso: não foi possível criar o ícone na Área de Trabalho automaticamente.\n") +
        "Também no Menu Iniciar → Grupo DK.\n\n" +
        "Para fixar na barra de tarefas: botão direito no ícone → Fixar na barra de tarefas.\n\n" +
        "Abre direto a Área da equipa (sem a página inicial do site).\n" +
        ServerUrl,
        "DK Sistema — Rede Interna",
        MessageBoxButtons.OK,
        MessageBoxIcon.Information);

      if (!string.IsNullOrEmpty(browser)) {
        Process.Start(new ProcessStartInfo {
          FileName = browser,
          Arguments = "--app=\"" + ServerUrl + "\" --new-window",
          UseShellExecute = true
        });
      } else {
        Process.Start(new ProcessStartInfo {
          FileName = cmdPath,
          UseShellExecute = true
        });
      }
    } catch (Exception ex) {
      MessageBox.Show("Falha na instalação:\n" + ex.Message, "DK Sistema",
        MessageBoxButtons.OK, MessageBoxIcon.Error);
    }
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

  static void CreateBrowserShortcut(string lnkPath, string browserExe, string url, string workDir, string iconPath, string description) {
    var shellType = Type.GetTypeFromProgID("WScript.Shell");
    dynamic shell = Activator.CreateInstance(shellType);
    dynamic shortcut = shell.CreateShortcut(lnkPath);
    shortcut.TargetPath = browserExe;
    shortcut.Arguments = "--app=\"" + url + "\" --new-window";
    shortcut.WorkingDirectory = workDir;
    shortcut.WindowStyle = 1;
    shortcut.Description = description;
    if (!string.IsNullOrEmpty(iconPath) && File.Exists(iconPath)) {
      shortcut.IconLocation = iconPath;
    }
    shortcut.Save();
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

  static void TryPinToStart(string lnkPath) {
    try {
      if (!File.Exists(lnkPath)) return;
      var ps = Path.Combine(Path.GetTempPath(), "dk-pin-start.ps1");
      File.WriteAllText(ps,
        "$p = '" + lnkPath.Replace("'", "''") + "';" +
        "$s = (New-Object -ComObject Shell.Application).Namespace((Split-Path $p));" +
        "$i = $s.ParseName((Split-Path $p -Leaf));" +
        "if ($i) { $i.InvokeVerb('pintohome') }",
        Encoding.UTF8);
      var pinProc = Process.Start(new ProcessStartInfo {
        FileName = "powershell.exe",
        Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + ps + "\"",
        UseShellExecute = false,
        CreateNoWindow = true
      });
      if (pinProc != null) pinProc.WaitForExit(8000);
    } catch {
      /* opcional */
    }
  }
}
