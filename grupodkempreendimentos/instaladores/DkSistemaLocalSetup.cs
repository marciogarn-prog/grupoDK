using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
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

      var launcherPath = Path.Combine(baseDir, "Abrir-DK-Sistema.cmd");
      var launcher =
        "@echo off\r\n" +
        "set URL=" + ServerUrl + "\r\n" +
        "where msedge >nul 2>&1 && start \"\" msedge --app=\"%URL%\" && exit /b 0\r\n" +
        "where chrome >nul 2>&1 && start \"\" chrome --app=\"%URL%\" && exit /b 0\r\n" +
        "start \"\" \"%URL%\"\r\n";
      File.WriteAllText(launcherPath, launcher, Encoding.ASCII);

      var iconSrc = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "icon-grupodk.ico");
      var iconDst = Path.Combine(baseDir, "dk-sistema.ico");
      if (File.Exists(iconSrc)) {
        File.Copy(iconSrc, iconDst, true);
      }

      var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
      var startMenu = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.StartMenu), "Programs", "Grupo DK");
      Directory.CreateDirectory(startMenu);

      CreateShortcut(Path.Combine(desktop, AppName + ".lnk"), launcherPath, baseDir, iconDst, AppName);
      CreateShortcut(Path.Combine(startMenu, AppName + ".lnk"), launcherPath, baseDir, iconDst, AppName);

      MessageBox.Show(
        "Instalação concluída.\n\n" +
        "Atalhos criados na Área de Trabalho e no Menu Iniciar.\n" +
        "O sistema abrirá no servidor interno:\n" + ServerUrl + "\n\n" +
        "Use este atalho somente dentro da rede da DK.",
        "DK Sistema — Rede Interna",
        MessageBoxButtons.OK,
        MessageBoxIcon.Information);

      Process.Start(new ProcessStartInfo {
        FileName = launcherPath,
        UseShellExecute = true
      });
    } catch (Exception ex) {
      MessageBox.Show("Falha na instalação:\n" + ex.Message, "DK Sistema",
        MessageBoxButtons.OK, MessageBoxIcon.Error);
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
