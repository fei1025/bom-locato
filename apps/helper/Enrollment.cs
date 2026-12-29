using System;
using System.Drawing;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

// One interactive request from the local EDA panel. No network enrollment endpoint.
// Only the panel holds the ephemeral private key. Bind mode and public key to the
// filename so changing the request after launch cannot redirect the reply.
static class Enrollment
{
    static readonly Regex Package = new Regex(@"\APCBLink-(setup|share|remove)-([a-f0-9]{64})\.exe\z");
    static bool Confirm(string mode, DateTime deadline)
    {
        bool remove = mode == "remove", share = mode == "share";
        string action = remove ? "卸载" : (File.Exists(Installation.Installed) ? "更新或修复" : "安装");
        string message = remove
          ? "删除本机助手、配对信息和 PCBLink 启动协议。\n扩展保留在 EDA 中。"
          : "仅在你刚刚从 EDA 发起操作时确认。\n将为当前 Windows 用户" + action + "助手，注册启动协议并授权此次配对。\n" +
            (share ? "配对后，EDA 将在局域网共享当前 PCB 的装配页。" : "本次仅配置助手，不会共享工程。") +
            "\n不随系统启动，不修改防火墙。\n\n安装位置：" + Installation.Root;
        using (var form = new Form { Text = "PCBLink · " + action + "扫码助手", ClientSize = new Size(510, 240),
            FormBorderStyle = FormBorderStyle.FixedDialog, StartPosition = FormStartPosition.CenterScreen,
            MaximizeBox = false, MinimizeBox = false, AutoScaleMode = AutoScaleMode.Dpi })
        using (var timer = new Timer { Interval = 500 })
        {
            var info = new Label { Text = message, Left = 22, Top = 20, Width = 466, Height = 160,
                Font = SystemFonts.MessageBoxFont, UseMnemonic = false };
            var ok = new Button { Text = remove ? "确认卸载" : (share ? "确认并共享" : "确认并配对"),
                Left = 340, Top = 184, Width = 146, Height = 36, DialogResult = DialogResult.OK };
            var cancel = new Button { Text = "取消", Left = 230, Top = 184, Width = 96, Height = 36, DialogResult = DialogResult.Cancel };
            form.Controls.AddRange(new Control[] { info, cancel, ok });
            form.CancelButton = cancel;
            timer.Tick += (s,e) => { if (DateTime.UtcNow >= deadline) form.Close(); };
            timer.Start();
            return form.ShowDialog() == DialogResult.OK && DateTime.UtcNow < deadline;
        }
    }

    // Use the platform's RSA-OAEP implementation. Never put pair.dat, a plaintext
    // credential or the panel private key in the EDA documents directory.
    static string ProcessRequest(string installer, string mode, string fingerprint, string request)
    {
        var file = new FileInfo(request);
        var now = DateTime.UtcNow;
        if (!file.Exists || file.Length != 344 || file.LastWriteTimeUtc > now.AddSeconds(5) ||
            file.LastWriteTimeUtc < now.AddSeconds(-120)) return "expired";
        DateTime deadline = file.LastWriteTimeUtc.AddSeconds(120);
        string text = File.ReadAllText(request, Encoding.ASCII);
        using (var hash = SHA256.Create())
            if (Server.Hex(hash.ComputeHash(Encoding.ASCII.GetBytes(mode + ":" + text))) != fingerprint) return "invalid";
        byte[] modulus = Convert.FromBase64String(text);
        if (modulus.Length != 256) return "invalid";
        using (var rsa = new RSACng())
        {
            rsa.ImportParameters(new RSAParameters { Modulus = modulus, Exponent = new byte[] { 1, 0, 1 } });
            if (!Confirm(mode, deadline)) return "cancel";
            if (!File.Exists(request) || !File.Exists(installer)) return "expired";
            Installation.Apply(installer, mode == "remove");
            if (mode == "remove") return "removed";
            byte[] data = Encoding.ASCII.GetBytes(Installation.Key());
            return Convert.ToBase64String(rsa.Encrypt(data, RSAEncryptionPadding.OaepSHA256));
        }
    }

    public static bool Run(string path)
    {
        var match = Package.Match(Path.GetFileName(path));
        if (!match.Success) return false;
        string request = path + ".pub", reply = path + ".reply";
        if (!File.Exists(request) || File.Exists(reply)) return true;
        string result;
        try { result = ProcessRequest(path, match.Groups[1].Value, match.Groups[2].Value, request); }
        catch (Exception e) { result = "error:" + e.Message; }
        if (File.Exists(request))
        {
            using (var stream = new FileStream(reply, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                byte[] buffer = Encoding.UTF8.GetBytes(result);
                stream.Write(buffer, 0, buffer.Length);
            }
        }
        return true;
    }
}
