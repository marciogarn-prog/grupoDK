using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

class DkSistemaLocalSetup {
  const string ServerUrl = "http://192.168.1.107:3000/?dkModo=local";
  const string AppName = "DK Sistema (Rede Interna)";

  [STAThread]
  static void Main() {
    try {
      Application.EnableVisualStyles();
      var baseDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "GrupoDK", "SistemaRedeInterna");
      Directory.CreateDirectory(baseDir);

      var configPath = Path.Combine(baseDir, "config.json");
      File.WriteAllText(configPath,
        "{\n  \"serverUrl\": \"" + ServerUrl.Replace("\"", "") + "\",\n  \"modo\": \"local\",\n  \"instaladoEm\": \"" +
        DateTime.Now.ToString("o") + "\"\n}\n", Encoding.UTF8);

      var iconSrc = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "icon-grupodk.ico");
      var iconDst = Path.Combine(baseDir, "dk-sistema.ico");
      if (File.Exists(iconSrc)) {
        File.Copy(iconSrc, iconDst, true);
      }

      // Launcher VBS: janela sem CMD preto + ícone DK
      var vbsPath = Path.Combine(baseDir, "Abrir-DK-Sistema.vbs");
      var edge = FindBrowser("msedge.exe");
      var chrome = FindBrowser("chrome.exe");
      var browser = !string.IsNullOrEmpty(edge) ? edge : chrome;
      var vbs = new StringBuilder();
      vbs.AppendLine("On Error Resume Next");
      if (!string.IsNullOrEmpty(browser)) {
        vbs.AppendLine("CreateObject(\"WScript.Shell\").Run \"\"\"" + browser.Replace("\"", "") +
          "\"\" --app=" + ServerUrl + " --new-window\", 1, False");
      } else {
        vbs.AppendLine("CreateObject(\"WScript.Shell\").Run \"" + ServerUrl + "\", 1, False");
      }
      File.WriteAllText(vbsPath, vbs.ToString(), Encoding.ASCII);

      var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
      var startMenuPrograms = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), "Programs", "Grupo DK");
      Directory.CreateDirectory(startMenuPrograms);
      var startMenuRoot = Environment.GetFolderPath(Environment.SpecialFolder.StartMenu);

      var desktopLnk = Path.Combine(desktop, AppName + ".lnk");
      var startLnk = Path.Combine(startMenuPrograms, AppName + ".lnk");
      var startRootLnk = Path.Combine(startMenuRoot, AppName + ".lnk");

      CreateShortcut(desktopLnk, vbsPath, baseDir, iconDst, AppName);
      CreateShortcut(startLnk, vbsPath, baseDir, iconDst, AppName);
      CreateShortcut(startRootLnk, vbsPath, baseDir, iconDst, AppName);

      // Tenta fixar no Menu Iniciar (Win10/11: o utilizador também pode clicar com o botão direito → Fixar)
      TryPinToStart(startLnk);

      MessageBox.Show(
        "Instalação concluída.\n\n" +
        "Atalhos:\n" +
        "• Área de Trabalho\n" +
        "• Menu Iniciar → Grupo DK\n\n" +
        "Se não aparecer na barra do Iniciar: abra o Menu Iniciar, procure\n" +
        "«DK Sistema», clique com o botão direito → Fixar no Início\n" +
        "(e opcionalmente Fixar na barra de tarefas).\n\n" +
        "Servidor: " + ServerUrl,
        "DK Sistema — Rede Interna",
        MessageBoxButtons.OK,
        MessageBoxIcon.Information);

      Process.Start(new ProcessStartInfo {
        FileName = "wscript.exe",
        Arguments = "\"" + vbsPath + "\"",
        UseShellExecute = true
      });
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
      var ps = Path.Combine(Path.GetTempPath(), "dk-pin-start.ps1");
      File.WriteAllText(ps,
        "$s = (New-Object -ComObject Shell.Application).Namespace((Split-Path '" + lnkPath.Replace("'", "''") + "'));" +
        "$i = $s.ParseName((Split-Path '" + lnkPath.Replace("'", "''") + "' -Leaf));" +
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
