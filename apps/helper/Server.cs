using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

// Two listeners with disjoint handlers. No files, subprocesses or EDA commands on either.
sealed class Server : IDisposable
{
    readonly byte[] key;
    readonly object gate = new object();
    readonly Dictionary<string, DateTime> challenges = new Dictionary<string, DateTime>();
    readonly TcpListener control;
    readonly Timer watchdog;
    readonly string template;
    readonly SemaphoreSlim slots = new SemaphoreSlim(20);
    TcpListener lan;
    byte[] page;
    string route, owner;
    DateTime expires;
    readonly bool onDemand;
    bool closed;
    public volatile bool Finished;
    static readonly Encoding UTF8 = new UTF8Encoding(false, true);
    static readonly Regex Nonce = new Regex("^[0-9a-f]{32}$");
    public static string Hex(byte[] bytes) { return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant(); }
    public static string RandomId()
    {
        var bytes = new byte[16];
        using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(bytes);
        return Hex(bytes);
    }
    string Mac(string s)
    {
        using (var h = new HMACSHA256(key)) return Hex(h.ComputeHash(UTF8.GetBytes(s)));
    }
    static bool Equal(string a, string b)
    {
        if (a.Length != b.Length) return false;
        int diff = 0;
        for (int i = 0; i < a.Length; i++) diff |= a[i] ^ b[i];
        return diff == 0;
    }
    public Server(string secret, int port, bool onDemand = false)
    {
        this.onDemand = onDemand;
        expires = DateTime.UtcNow.AddSeconds(30);
        key = UTF8.GetBytes(secret);
        using (var r = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("viewer.html")))
            template = r.ReadToEnd();
        control = Start(IPAddress.Loopback, port, true);
        watchdog = new Timer(_ => {
            lock (gate)
            {
                if (DateTime.UtcNow < expires || (lan == null && !onDemand)) return;
                Stop();
                if (onDemand) { closed = true; Finished = true; }
            }
        }, null, 1000, 1000);
    }
    public int Port { get { return ((IPEndPoint)control.LocalEndpoint).Port; } }
    void Stop()
    {
        lock (gate)
        {
            if (lan != null) lan.Stop();
            lan = null; page = null; route = null; owner = null;
        }
    }
    public void Dispose()
    {
        lock (gate) { closed = true; watchdog.Dispose(); control.Stop(); Stop(); }
    }
    static IEnumerable<string> Addresses()
    {
        return NetworkInterface.GetAllNetworkInterfaces()
          .Where(n => n.OperationalStatus == OperationalStatus.Up)
          .OrderBy(n => Regex.IsMatch(n.Name + " " + n.Description, "virtual|wsl|vethernet|vmware|vpn|docker", RegexOptions.IgnoreCase))
          .SelectMany(n => n.GetIPProperties().UnicastAddresses)
          .Where(u => u.Address.AddressFamily == AddressFamily.InterNetwork)
          .Select(u => u.Address.ToString())
          .Where(ip => Regex.IsMatch(ip, @"^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)")).Distinct();
    }
    TcpListener Start(IPAddress address, int port, bool admin)
    {
        var listener = new TcpListener(address, port);
        listener.ExclusiveAddressUse = true;
        listener.Start(24);
        Task.Run(() => Accept(listener, admin));
        return listener;
    }
    async Task Accept(TcpListener listener, bool admin)
    {
        while (true)
        {
            TcpClient c;
            try { c = await listener.AcceptTcpClientAsync().ConfigureAwait(false); }
            catch (ObjectDisposedException) { return; }
            catch (InvalidOperationException) { return; }
            catch (SocketException) { return; }
            if (!slots.Wait(0)) { c.Close(); continue; }
            Handle(c, listener, admin);
        }
    }
    void Handle(TcpClient c, TcpListener listener, bool admin)
    {
        Task.Run(() =>
        {
            bool finish = false;
            try
            {
                using (c) using (var timeout = new Timer(_ => c.Close(), null, 30000, Timeout.Infinite))
                {
                    c.ReceiveTimeout = 6000; c.SendTimeout = 10000;
                    using (var stream = c.GetStream())
                    {
                        var s = new BufferedStream(stream, 16384);
                        var head = new StringBuilder();
                        int ch;
                        while ((ch = s.ReadByte()) >= 0)
                        {
                            head.Append((char)ch);
                            int n = head.Length;
                            if (n > 16384) return;
                            if (n >= 4 && head[n - 1] == '\n' && head[n - 2] == '\r' && head[n - 3] == '\n' && head[n - 4] == '\r') break;
                        }
                        if (ch < 0) return;
                        var lines = head.ToString().Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
                        var req = lines[0].Split(' ');
                        if (req.Length != 3 || req[2] != "HTTP/1.1") return;
                        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                        foreach (string line in lines.Skip(1))
                        {
                            int k = line.IndexOf(':'); if (k <= 0) return;
                            headers.Add(line.Substring(0, k), line.Substring(k + 1).Trim());
                        }
                        if ((!admin && headers.ContainsKey("Transfer-Encoding")) || headers["Host"] != c.Client.LocalEndPoint.ToString()) return;
                        byte[] result = null;
                        if (admin)
                        {
                            if (req[0] == "OPTIONS") result = new byte[0];
                            else result = Control(s, req, headers, out finish);
                        }
                        else if (req[0] == "GET" || req[0] == "HEAD")
                        {
                            lock (gate) if (listener == lan && req[1] == route && DateTime.UtcNow < expires) result = page;
                        }
                        bool ok = result != null;
                        if (!ok) result = new byte[0];
                        string response = "HTTP/1.1 " + (ok ? "200 OK" : "404 Not Found") + "\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n" +
                            (admin ? "Content-Type: application/json; charset=utf-8\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\n" :
                            "Content-Type: text/html; charset=utf-8\r\nContent-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\n") +
                            "Content-Length: " + result.Length + "\r\n\r\n";
                        byte[] h = Encoding.ASCII.GetBytes(response);
                        stream.Write(h, 0, h.Length);
                        if (req[0] != "HEAD") stream.Write(result, 0, result.Length);
                    }
                }
            }
            catch (Exception) { /* invalid or interrupted request: close this connection only */ }
            finally {
                slots.Release();
                // The panel must receive the stop reply before the host exits.
                if (finish) Finished = true;
            }
        });
    }
    static byte[] Json(object obj) { return UTF8.GetBytes(new JavaScriptSerializer().Serialize(obj)); }
    // The desktop EDA proxy streams string bodies in HTTP/1.1 chunks.
    static byte[] Body(Stream stream, Dictionary<string, string> headers, int max)
    {
        string transfer;
        bool chunks = headers.TryGetValue("Transfer-Encoding", out transfer);
        if (chunks && (headers.ContainsKey("Content-Length") || !String.Equals(transfer, "chunked", StringComparison.OrdinalIgnoreCase))) return null;
        using (var buffer = new MemoryStream())
        {
            byte[] block = new byte[16384];
            for (int i = 0; i < 8192; i++)
            {
                int size;
                if (chunks)
                {
                    string digits = "";
                    int ch;
                    while ((ch = stream.ReadByte()) != '\r')
                    {
                        if (ch < 0 || digits.Length >= 8 || !Uri.IsHexDigit((char)ch)) return null;
                        digits += (char)ch;
                    }
                    if (stream.ReadByte() != '\n' || digits.Length == 0) return null;
                    size = Convert.ToInt32(digits, 16);
                }
                else if (!int.TryParse(headers["Content-Length"], out size)) return null;
                if (size < 0 || size > max - buffer.Length) return null;
                for (int left = size; left > 0;)
                {
                    int n = stream.Read(block, 0, Math.Min(left, block.Length));
                    if (n == 0) return null;
                    buffer.Write(block, 0, n); left -= n;
                }
                if (chunks && (stream.ReadByte() != '\r' || stream.ReadByte() != '\n')) return null;
                if (!chunks || size == 0) return buffer.ToArray();
            }
        }
        return null;
    }
    byte[] Control(Stream stream, string[] req, Dictionary<string, string> headers, out bool finish)
    {
        finish = false;
        var p = req[1].Split('/');
        if (p.Length < 4 || p[0] != "" || p[1] != "v1" || !Nonce.IsMatch(p[3])) return null;
        string nonce = p[3], action = p[2];
        if (req[0] == "GET" && action == "hello" && p.Length == 4)
        {
            string challenge = RandomId();
            lock (gate)
            {
                if (closed) return null;
                var now = DateTime.UtcNow;
                foreach (var id in challenges.Where(v => v.Value <= now).Select(v => v.Key).ToArray()) challenges.Remove(id);
                if (challenges.Count >= 128) return null;
                challenges.Add(challenge, now.AddSeconds(25));
            }
            return Json(new { challenge = challenge, proof = Mac("pcblink-05:" + nonce + ":" + challenge), version = "0.8.0" });
        }
        if (req[0] != "POST" || p.Length != 8 || !Nonce.IsMatch(p[4])) return null;
        int port;
        if (!int.TryParse(p[6], out port) || port < 0 || port > 65535 || !Regex.IsMatch(p[5], @"^[0-9.]{1,15}$")) return null;
        DateTime deadline;
        lock (gate)
        {
            if (!challenges.TryGetValue(nonce, out deadline)) return null;
            challenges.Remove(nonce);
        }
        byte[] payload = Body(stream, headers, action == "publish" ? 32 * 1024 * 1024 : 4);
        if (payload == null) return null;
        string hash;
        using (var sha = SHA256.Create()) hash = Hex(sha.ComputeHash(payload));
        if (!Equal(Mac(string.Join("/", p, 2, 5) + ":" + hash), p[7]) || DateTime.UtcNow >= deadline) return null;
        string token = p[4], ip = p[5];
        var ips = Addresses().ToArray();
        lock (gate)
        {
            if (closed) return null;
            if (action == "verify" || action == "stop")
            {
                // A stale panel cannot stop a newer share. Pairing never returns a link.
                if (action == "stop" && owner == token) Stop();
                if (onDemand && owner == null)
                {
                    closed = finish = true;
                    expires = DateTime.UtcNow.AddSeconds(3);
                }
                return Json(new { ips = ips, url = "" });
            }
            else if (action == "publish" || action == "network")
            {
                if (action == "network" && owner != token) return Json(new { error = "此面板的共享已结束" });
                if (!ips.Contains(ip)) return Json(new { error = "请选择有效的局域网地址" });
                byte[] next = page;
                if (action == "publish")
                {
                    string data = UTF8.GetString(payload);
                    if (!data.StartsWith("{") || !data.EndsWith("}") || data.Contains("<")) return null;
                    next = UTF8.GetBytes(template.Replace("@@BOARD_JSON@@", data));
                }
                string nextRoute = "/board/" + RandomId() + "/";
                if (lan == null || lan.LocalEndpoint.ToString() != ip + ":" + port)
                {
                    TcpListener fresh;
                    try { fresh = Start(IPAddress.Parse(ip), port, false); }
                    catch (SocketException) { return Json(new { error = "无法监听该网卡或端口，请换端口或留空自动分配" }); }
                    if (lan != null) lan.Stop();
                    lan = fresh;
                }
                page = next; route = nextRoute; owner = token;
            }
            else if (action != "state") return null;
            if (owner == token || owner == null) expires = DateTime.UtcNow.AddSeconds(75);
            string link = owner == token ? "http://" + lan.LocalEndpoint + route : "";
            return Json(new { ips = ips, url = link });
        }
    }
}
