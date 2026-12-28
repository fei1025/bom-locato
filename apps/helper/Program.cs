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
[assembly: AssemblyVersion("0.5.0.0")]
// Shared by the interactive installer and the opt-in Windows integration test.
public static class Installation
{
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string Name = "PCBLinkScan";
    public static readonly string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Name);
    public static readonly string Installed = Path.Combine(Root, "PCBLinkHelper.exe");
    public static readonly string Secret = Path.Combine(Root, "pair.dat");
    public static void AutoStart(bool enable)
    {
        using (var run = Registry.CurrentUser.CreateSubKey(RunKey))
        {
            var previous = run.GetValue(Name) as string;
            if (previous != null && !IsAuto()) throw new InvalidOperationException("启动项已指向其他程序，未修改。");
            if (enable) run.SetValue(Name, "\"" + Installed + "\" --tray");
            else run.DeleteValue(Name, false);
        }
    }
    public static bool IsAuto()
    {
        using (var run = Registry.CurrentUser.OpenSubKey(RunKey)) return run != null && String.Equals(run.GetValue(Name) as string, "\"" + Installed + "\" --tray", StringComparison.OrdinalIgnoreCase);
    }

    public static void Apply(string installer, bool uninstall)
    {
        using (var mutex = new Mutex(false, @"Local\PCBLinkScan-05"))
        {
            if (!mutex.WaitOne(0)) throw new Exception("助手已运行，请先从托盘退出助手再重试。");
            try
            {
                if (uninstall)
                {
                    if (IsAuto()) AutoStart(false);
                    File.Delete(Installed);
                    File.Delete(Secret);
                    if (Directory.Exists(Root) && Directory.GetFileSystemEntries(Root).Length == 0)
                        Directory.Delete(Root);
                    return;
                }
                bool exists = File.Exists(Installed);
                Directory.CreateDirectory(Root);
                var tmp = Path.Combine(Root, Path.GetRandomFileName());
                try
                {
                    File.Copy(installer, tmp);
                    if (exists) File.Replace(tmp, Installed, null);
                    else
                    {
                        File.Move(tmp, Installed);
                        try { AutoStart(true); }
                        catch { File.Delete(Installed); throw; }
                    }
                }
                finally { if (File.Exists(tmp)) File.Delete(tmp); }
            }
            finally { mutex.ReleaseMutex(); }
        }
    }
}

static class Program
{
    const string Title = "PCBLink 扫码助手";
    const int Port = 49785;
    static void Setup()
    {
        bool exists = File.Exists(Installation.Installed);
        var result = MessageBox.Show("为当前 Windows 用户安装到\n" + Installation.Root +
            "\n\n首次安装后立即启动并在登录时自动运行。升级保留原设置。可在托盘关闭自启。\n仅在 EDA 内点击生成后共享，不修改防火墙。\n\n" +
            (exists ? "请先退出托盘助手。是 = 更新或修复，否 = 卸载，取消 = 返回。" : "是否安装？"), Title,
            exists ? MessageBoxButtons.YesNoCancel : MessageBoxButtons.OKCancel, MessageBoxIcon.Information);
        if (result == DialogResult.Cancel) return;

        bool remove = result == DialogResult.No;
        if (remove && MessageBox.Show("卸载助手并删除本机配对信息和启动项？EDA 扩展需在扩展管理器中移除。", Title, MessageBoxButtons.OKCancel) != DialogResult.OK) return;
        Installation.Apply(Application.ExecutablePath, remove);
        if (remove) { MessageBox.Show("助手已卸载。", Title); return; }
        Process.Start(new ProcessStartInfo(Installation.Installed, "--pair") { UseShellExecute = false, WorkingDirectory = Installation.Root });
    }
    static string Key()
    {
        if (File.Exists(Installation.Secret)) return Encoding.ASCII.GetString(ProtectedData.Unprotect(File.ReadAllBytes(Installation.Secret), null, DataProtectionScope.CurrentUser));
        var k = Server.RandomId();
        File.WriteAllBytes(Installation.Secret, ProtectedData.Protect(Encoding.ASCII.GetBytes(k), null, DataProtectionScope.CurrentUser));
        return k;
    }
    static void Pair(string key)
    {
        using (var dialog = new Form { Text = Title, ClientSize = new Size(440, 152), MaximizeBox = false, MinimizeBox = false, StartPosition = FormStartPosition.CenterScreen, FormBorderStyle = FormBorderStyle.FixedDialog })
        {
            var hint = new Label { Text = "回到 EDA，在 PCBLink 面板粘贴配对密钥。\n仅在本机配对一次，请勿发送给他人。", Left = 18, Top = 16, Width = 405, Height = 38 };
            var field = new TextBox { Text = key, Left = 18, Top = 60, Width = 400, ReadOnly = true, Font = new Font("Consolas", 13) };
            var copy = new Button { Text = "复制配对密钥", Left = 288, Top = 103, Width = 130, Height = 32 };
            copy.Click += (s, e) => { try { Clipboard.SetText(key); copy.Text = "已复制"; } catch { field.SelectAll(); field.Focus(); } };
            dialog.Controls.AddRange(new Control[] { hint, field, copy }); dialog.ShowDialog();
        }
    }
    static void Run(bool pair)
    {
        using (var mutex = new Mutex(false, @"Local\PCBLinkScan-05"))
        {
            if (!mutex.WaitOne(0)) return;
            var key = Key();
            using (var service = new Server(key, Port))
            using (var menu = new ContextMenuStrip())
            using (var tray = new NotifyIcon { Icon = SystemIcons.Application, Text = Title + " · 右键管理", ContextMenuStrip = menu, Visible = true })
            {
                menu.Items.Add("显示配对密钥", null, (s, e) => Pair(key));
                menu.Items.Add("停止局域网共享", null, (s, e) => service.Stop());
                var auto = new ToolStripMenuItem("登录时启动") { Checked = Installation.IsAuto() };
                auto.Click += (s, e) =>
                {
                    try { Installation.AutoStart(!auto.Checked); auto.Checked = Installation.IsAuto(); }
                    catch (Exception error) { MessageBox.Show(error.Message, Title); }
                };
                menu.Items.Add(auto);
                menu.Items.Add("如何卸载", null, (s, e) => MessageBox.Show("退出助手，重新运行从扩展导出的安装程序，选择「否」卸载。", Title));
                menu.Items.Add("退出助手", null, (s, e) => Application.Exit());
                tray.DoubleClick += (s, e) => Pair(key);
                if (pair) Pair(key);
                Application.Run();
                tray.Visible = false;
            }
        }
    }
    [STAThread]
    static int Main(string[] args)
    {
        // An isolated, non-installing test run lives only as long as its stdin.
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
        try
        {
            if (!String.Equals(Application.ExecutablePath, Installation.Installed, StringComparison.OrdinalIgnoreCase)) Setup();
            else Run(args.Length == 1 && args[0] == "--pair");
            return 0;
        }
        catch (Exception e) { MessageBox.Show("操作失败。请确认端口 49785 可用。\n" + e.Message, Title); return 1; }
    }
}
