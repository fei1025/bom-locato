using Microsoft.Win32;
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("PCBLink 扫码助手")]
[assembly: AssemblyVersion("0.8.0.0")]

public static class Installation
{
    const string Name = "PCBLinkScan";
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string Scheme = @"Software\Classes\pcblink-scan";
    const string CommandKey = @"shell\open\command";
    const string Label = "URL:PCBLink Scan";
    public const string MutexName = @"Local\PCBLinkScan-05";
    public static readonly string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Name);
    public static readonly string Installed = Path.Combine(Root, "PCBLinkHelper.exe");
    public static readonly string Secret = Path.Combine(Root, "pair.dat");
    // Never pass the URI (or any user-controlled argument) to the helper.
    static readonly string Command = "\"" + Installed + "\" --wake";

    static void RemoveLegacyStartup()
    {
        using (var run = Registry.CurrentUser.OpenSubKey(RunKey, true))
            if (run != null && String.Equals(run.GetValue(Name) as string, "\"" + Installed + "\" --tray", StringComparison.OrdinalIgnoreCase))
                run.DeleteValue(Name, false);
    }
    static bool OwnProtocol()
    {
        using (var key = Registry.CurrentUser.OpenSubKey(Scheme))
        {
            if (key == null || (string)key.GetValue("") != Label) return false;
            using (var cmd = key.OpenSubKey(CommandKey))
                return cmd != null && String.Equals(cmd.GetValue("") as string, Command, StringComparison.OrdinalIgnoreCase);
        }
    }
    static void Register()
    {
        using (var existing = Registry.ClassesRoot.OpenSubKey("pcblink-scan"))
            if (existing != null && !OwnProtocol())
                throw new InvalidOperationException("pcblink-scan 协议已被其他应用占用，未修改。");
        using (var root = Registry.CurrentUser.CreateSubKey(Scheme))
        {
            root.SetValue("", Label);
            using (var cmd = root.CreateSubKey(CommandKey)) cmd.SetValue("", Command);
            root.SetValue("URL Protocol", "");
        }
    }
    public static string Key()
    {
        if (File.Exists(Secret)) return Encoding.ASCII.GetString(ProtectedData.Unprotect(File.ReadAllBytes(Secret), null, DataProtectionScope.CurrentUser));
        string key = Server.RandomId();
        File.WriteAllBytes(Secret, ProtectedData.Protect(Encoding.ASCII.GetBytes(key), null, DataProtectionScope.CurrentUser));
        return key;
    }
    public static void Apply(string installer, bool uninstall)
    {
        using (var mutex = new Mutex(false, MutexName))
        {
            if (!mutex.WaitOne(0)) throw new Exception("请先停止共享，或从托盘退出旧版助手后再重试。");
            try
            {
                if (uninstall)
                {
                    if (OwnProtocol()) Registry.CurrentUser.DeleteSubKeyTree(Scheme, false);
                    RemoveLegacyStartup();
                    File.Delete(Installed);
                    File.Delete(Secret);
                    if (Directory.Exists(Root) && Directory.GetFileSystemEntries(Root).Length == 0)
                        Directory.Delete(Root);
                    return;
                }
                bool exists = File.Exists(Installed), paired = File.Exists(Secret), registered = OwnProtocol();
                Directory.CreateDirectory(Root);
                var tmp = Path.Combine(Root, Path.GetRandomFileName());
                var backup = tmp + ".bak";
                bool replaced = false;
                try
                {
                    File.Copy(installer, tmp);
                    Register();
                    Key();
                    if (exists) File.Replace(tmp, Installed, backup);
                    else File.Move(tmp, Installed);
                    replaced = true;
                    RemoveLegacyStartup();
                }
                catch
                {
                    if (replaced && exists) File.Replace(backup, Installed, null);
                    else if (replaced) File.Delete(Installed);
                    if (!paired) File.Delete(Secret);
                    if (!registered && OwnProtocol()) Registry.CurrentUser.DeleteSubKeyTree(Scheme, false);
                    throw;
                }
                finally { File.Delete(tmp); }
                File.Delete(backup);
            }
            finally { mutex.ReleaseMutex(); }
        }
    }
}

static class Program
{
    const string Title = "PCBLink 扫码助手";
    const int Port = 49785;
    static void Wake()
    {
        using (var mutex = new Mutex(false, Installation.MutexName))
        {
            // A fast second click may arrive while the previous stop reply is draining.
            if (!mutex.WaitOne(800)) return;
            try
            {
                using (var service = new Server(Installation.Key(), Port, true))
                using (var menu = new ContextMenuStrip())
                using (var timer = new System.Windows.Forms.Timer { Interval = 100 })
                using (var tray = new NotifyIcon { Icon = SystemIcons.Application, Text = Title + " · 按需运行", ContextMenuStrip = menu, Visible = true })
                {
                    menu.Items.Add("停止共享并退出", null, (s, e) => Application.ExitThread());
                    timer.Tick += (s, e) => { if (service.Finished) Application.ExitThread(); };
                    timer.Start();
                    Application.Run();
                    tray.Visible = false;
                }
            }
            finally { mutex.ReleaseMutex(); }
        }
    }
    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--test" && Console.IsInputRedirected)
        {
            string key = Server.RandomId();
            using (var server = new Server(key, Port))
            {
                Console.WriteLine(key);
                Console.ReadLine();
            }
            return 0;
        }
        Application.EnableVisualStyles();
        bool wake = args.Length == 1 && args[0] == "--wake";
        try
        {
            bool installed = String.Equals(Application.ExecutablePath, Installation.Installed, StringComparison.OrdinalIgnoreCase);
            if (wake && installed) Wake();
            else if (args.Length != 0) return 1;
            else if (!installed && Enrollment.Run(Application.ExecutablePath)) return 0;
            else MessageBox.Show("请在嘉立创 EDA 的 PCBLink 扫码菜单中选择「安装或修复助手」。\n如需卸载，请在该面板中选择「卸载助手」。", Title);
            return 0;
        }
        catch (Exception e) {
            if (!wake) MessageBox.Show("操作失败。\n" + e.Message, Title);
            return 1;
        }
    }
}
