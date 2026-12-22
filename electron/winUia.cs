// Amor's Windows helper: reads and drives other apps through UI Automation.
// Started by winDesktop.ts inside Windows PowerShell 5.1, which every Windows
// 10 and 11 has. One JSON request per line in, one JSON answer per line out.
// Compiled by the C# compiler that ships with Windows: keep to C# 5.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Automation;

public static class AmorUia {
  const int MaxNodes = 400, MaxVisited = 4000, SnapshotMs = 5000;

  static int ownPid;
  static readonly Dictionary<int, string> apps = new Dictionary<int, string>();
  static Dictionary<string, AutomationElement> refs = new Dictionary<string, AutomationElement>();

  public static void Run(int amorPid) {
    ownPid = amorPid;
    // UI Automation clients belong on a thread of their own that isn't a UI thread.
    var t = new Thread(Loop);
    t.SetApartmentState(ApartmentState.MTA);
    t.Start();
    t.Join();
  }

  static void Loop() {
    // Real pixels everywhere, whatever the scaling of each screen.
    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
    var utf8 = new UTF8Encoding(false);
    var input = new StreamReader(Console.OpenStandardInput(), utf8);
    var output = new StreamWriter(Console.OpenStandardOutput(), utf8);
    output.AutoFlush = true;
    var json = new JavaScriptSerializer();
    json.MaxJsonLength = int.MaxValue;
    output.WriteLine("{\"ready\":true}");
    string line;
    while ((line = input.ReadLine()) != null) {
      object id = null;
      var answer = new Dictionary<string, object>();
      try {
        var req = json.Deserialize<Dictionary<string, object>>(line);
        id = req["id"];
        answer["result"] = Handle(req);
      } catch (Exception e) {
        answer["error"] = e.Message;
      }
      answer["id"] = id;
      output.WriteLine(json.Serialize(answer));
    }
  }

  static string S(Dictionary<string, object> r, string k) {
    object v;
    return r.TryGetValue(k, out v) && v != null ? Convert.ToString(v) : "";
  }

  static int I(Dictionary<string, object> r, string k) {
    object v;
    return r.TryGetValue(k, out v) && v != null ? (int)Math.Round(Convert.ToDouble(v)) : 0;
  }

  static object Handle(Dictionary<string, object> r) {
    switch (S(r, "op")) {
      case "at": return Describe(FromPoint(I(r, "x"), I(r, "y")));
      case "focused": return Describe(AutomationElement.FocusedElement);
      case "window": return ActiveWindow();
      case "windows": return Windows();
      case "focus": return Focus(S(r, "app"), S(r, "window"));
      case "snapshot": return Snapshot();
      case "press": return Press(Ref(r));
      case "set": return SetValue(Ref(r), S(r, "text"));
      case "click": Click(I(r, "x"), I(r, "y")); return true;
      case "scroll": Scroll(I(r, "x"), I(r, "y"), I(r, "delta")); return true;
      case "scrollRef": {
        var c = Center(Ref(r));
        Scroll(c[0], c[1], I(r, "delta"));
        return true;
      }
      case "keys": Keys(S(r, "keys")); return true;
      case "text": Text(S(r, "text")); return true;
      default: throw new Exception("Unknown request.");
    }
  }

  // ——— Reading ———

  static AutomationElement FromPoint(int x, int y) {
    return AutomationElement.FromPoint(new System.Windows.Point(x, y));
  }

  static string AppOf(int pid) {
    string name;
    if (apps.TryGetValue(pid, out name)) return name;
    name = "";
    IntPtr h = OpenProcess(0x1000, false, pid);
    if (h != IntPtr.Zero) {
      try {
        var path = new StringBuilder(1024);
        int size = path.Capacity;
        if (QueryFullProcessImageName(h, 0, path, ref size)) {
          var file = path.ToString();
          try { name = (FileVersionInfo.GetVersionInfo(file).FileDescription ?? "").Trim(); } catch (IOException) { }
          if (name == "") name = Path.GetFileNameWithoutExtension(file);
        }
      } finally { CloseHandle(h); }
    }
    if (name == "") {
      try { name = Process.GetProcessById(pid).ProcessName; } catch (ArgumentException) { }
    }
    apps[pid] = name;
    return name;
  }

  /// The same role names as on the Mac, so what is learned reads the same.
  static string RoleOf(ControlType t) {
    if (t == ControlType.Button) return "AXButton";
    if (t == ControlType.Hyperlink) return "AXLink";
    if (t == ControlType.Edit || t == ControlType.Spinner) return "AXTextField";
    if (t == ControlType.Document) return "AXWebArea";
    if (t == ControlType.ListItem || t == ControlType.DataItem || t == ControlType.TreeItem) return "AXRow";
    if (t == ControlType.MenuItem) return "AXMenuItem";
    if (t == ControlType.TabItem) return "AXTab";
    if (t == ControlType.CheckBox) return "AXCheckBox";
    if (t == ControlType.RadioButton) return "AXRadioButton";
    if (t == ControlType.ComboBox) return "AXComboBox";
    if (t == ControlType.SplitButton) return "AXMenuButton";
    if (t == ControlType.Text) return "AXStaticText";
    if (t == ControlType.Image) return "AXImage";
    if (t == ControlType.Window) return "AXWindow";
    if (t == ControlType.Group || t == ControlType.Pane || t == ControlType.Custom) return "AXGroup";
    return "AX" + t.ProgrammaticName.Replace("ControlType.", "");
  }

  static bool IsInner(string role) {
    return role == "AXStaticText" || role == "AXImage" || role == "AXGroup";
  }

  static bool IsControl(string role) {
    switch (role) {
      case "AXButton": case "AXLink": case "AXTextField": case "AXRow": case "AXMenuItem": case "AXTab":
      case "AXCheckBox": case "AXRadioButton": case "AXComboBox": case "AXMenuButton": return true;
      default: return false;
    }
  }

  static string NameOf(AutomationElement el) {
    var c = el.Current;
    if (!string.IsNullOrWhiteSpace(c.Name)) return c.Name.Trim();
    try {
      var by = c.LabeledBy;
      if (by != null && !string.IsNullOrWhiteSpace(by.Current.Name)) return by.Current.Name.Trim();
    } catch (ElementNotAvailableException) { }
    if (!string.IsNullOrWhiteSpace(c.HelpText)) return c.HelpText.Trim();
    // Generated ids are numbers; ids written by a person say what the field is.
    int n;
    return !string.IsNullOrWhiteSpace(c.AutomationId) && !int.TryParse(c.AutomationId, out n) ? c.AutomationId.Trim() : null;
  }

  static string UrlOf(AutomationElement document) {
    object p;
    if (!document.TryGetCurrentPattern(ValuePattern.Pattern, out p)) return null;
    var v = ((ValuePattern)p).Current.Value;
    return v != null && v.IndexOf("://", StringComparison.Ordinal) > 0 ? v : null;
  }

  static object Describe(AutomationElement start) {
    if (start == null) return null;
    int pid = start.Current.ProcessId;
    if (pid == ownPid) return null;
    var walk = TreeWalker.ControlViewWalker;
    var control = start;
    var role = RoleOf(start.Current.ControlType);
    string inner = null;
    if (IsInner(role)) {
      inner = NameOf(start);
      var up = walk.GetParent(start);
      for (int n = 0; up != null && n < 5; n++, up = walk.GetParent(up)) {
        var r = RoleOf(up.Current.ControlType);
        if (IsControl(r)) { control = up; role = r; break; }
      }
    }
    string url = null, window = null;
    var root = AutomationElement.RootElement;
    var el = control;
    for (int n = 0; el != null && n < 80 && !Automation.Compare(el, root); n++, el = walk.GetParent(el)) {
      var t = el.Current.ControlType;
      if (t == ControlType.Document) url = UrlOf(el) ?? url;
      // The last one below the desktop is the app's own window.
      if (t == ControlType.Window || t == ControlType.Pane) window = string.IsNullOrEmpty(el.Current.Name) ? window : el.Current.Name;
    }
    var o = new Dictionary<string, object>();
    o["app"] = AppOf(pid);
    o["window"] = window;
    o["url"] = url;
    o["role"] = role;
    o["label"] = NameOf(control) ?? inner;
    o["secure"] = control.Current.IsPassword;
    return o;
  }

  static string TitleOf(IntPtr h) {
    var s = new StringBuilder(1024);
    GetWindowText(h, s, s.Capacity);
    return s.ToString();
  }

  static object ActiveWindow() {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return null;
    int pid;
    GetWindowThreadProcessId(h, out pid);
    if (pid == ownPid) return null;
    RECT b;
    // Without the invisible border that GetWindowRect adds.
    if (DwmGetWindowAttribute(h, 9, out b, 16) != 0 && !GetWindowRect(h, out b)) return null;
    string url = null;
    try {
      var walk = TreeWalker.ControlViewWalker;
      var el = AutomationElement.FocusedElement;
      for (int n = 0; el != null && n < 80; n++, el = walk.GetParent(el))
        if (el.Current.ControlType == ControlType.Document) url = UrlOf(el) ?? url;
      if (url == null) {
        var doc = AutomationElement.FromHandle(h).FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document));
        if (doc != null) url = UrlOf(doc);
      }
    } catch (ElementNotAvailableException) { }
    var o = new Dictionary<string, object>();
    o["app"] = AppOf(pid);
    o["window"] = TitleOf(h);
    o["url"] = url;
    o["bounds"] = Rect(b.Left, b.Top, b.Right - b.Left, b.Bottom - b.Top);
    return o;
  }

  static object Rect(double x, double y, double w, double h) {
    var o = new Dictionary<string, object>();
    o["x"] = x; o["y"] = y; o["width"] = w; o["height"] = h;
    return o;
  }

  static List<KeyValuePair<IntPtr, string[]>> OpenWindows() {
    var list = new List<KeyValuePair<IntPtr, string[]>>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      var title = TitleOf(h);
      int pid, cloaked;
      GetWindowThreadProcessId(h, out pid);
      if (title == "" || pid == ownPid) return true;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      list.Add(new KeyValuePair<IntPtr, string[]>(h, new[] { AppOf(pid), title }));
      return true;
    }, IntPtr.Zero);
    return list;
  }

  static object Windows() {
    var front = GetForegroundWindow();
    var list = new List<object>();
    foreach (var w in OpenWindows()) {
      var o = new Dictionary<string, object>();
      o["id"] = w.Key.ToInt64().ToString();
      o["app"] = w.Value[0];
      o["title"] = w.Value[1];
      o["focused"] = w.Key == front;
      list.Add(o);
    }
    return list;
  }

  static bool Has(string text, string part) {
    return part != "" && text.IndexOf(part, StringComparison.OrdinalIgnoreCase) >= 0;
  }

  static object Focus(string app, string window) {
    IntPtr target = IntPtr.Zero;
    var open = OpenWindows();
    foreach (var w in open)
      if ((app == "" || Has(w.Value[0], app)) && (window == "" || Has(w.Value[1], window))) { target = w.Key; break; }
    if (target == IntPtr.Zero)
      foreach (var w in open)
        if (Has(w.Value[0], app) || Has(w.Value[1], app) || Has(w.Value[1], window)) { target = w.Key; break; }
    if (target == IntPtr.Zero) throw new Exception("No open window matches “" + (app != "" ? app : window) + "”. Ask the person to open it.");
    if (IsIconic(target)) ShowWindow(target, 9);
    for (int n = 0; n < 5 && GetForegroundWindow() != target; n++) {
      // Windows only lets the app that had the last input change the front window.
      Send(Key(0x12, 0), Key(0x12, 2));
      SetForegroundWindow(target);
      Thread.Sleep(60);
    }
    if (GetForegroundWindow() != target) throw new Exception("Windows did not let Amor bring that window to the front.");
    return true;
  }

  // ——— Snapshot ———

  static object Snapshot() {
    refs = new Dictionary<string, AutomationElement>();
    var o = new Dictionary<string, object>();
    o["app"] = null; o["window"] = null; o["focused"] = null;
    o["tree"] = new List<object>();
    IntPtr h = GetForegroundWindow();
    int pid;
    GetWindowThreadProcessId(h, out pid);
    if (h == IntPtr.Zero || pid == ownPid) return o;
    o["app"] = AppOf(pid);
    o["window"] = TitleOf(h);
    try { o["focused"] = NameOf(AutomationElement.FocusedElement); } catch (ElementNotAvailableException) { }
    int visited = 0;
    o["tree"] = Nodes(AutomationElement.FromHandle(h), 0, Stopwatch.StartNew(), ref visited);
    return o;
  }

  /// A container without a name is left out and its children take its place, so
  /// deep web pages fit.
  static List<object> Nodes(AutomationElement el, int depth, Stopwatch clock, ref int visited) {
    var result = new List<object>();
    if (refs.Count >= MaxNodes || visited++ >= MaxVisited || depth > 60 || clock.ElapsedMilliseconds > SnapshotMs) return result;
    Dictionary<string, object> node = null;
    try {
      var c = el.Current;
      var role = RoleOf(c.ControlType);
      var name = NameOf(el) ?? "";
      bool plain = role == "AXGroup" && string.IsNullOrWhiteSpace(c.Name);
      if (!plain && !(role == "AXStaticText" && name == "")) {
        var id = "e" + (refs.Count + 1);
        refs[id] = el;
        node = new Dictionary<string, object>();
        node["ref"] = id;
        node["role"] = role.Substring(2);
        node["name"] = name;
        node["enabled"] = c.IsEnabled;
        var b = c.BoundingRectangle;
        if (!b.IsEmpty && !double.IsInfinity(b.X)) node["bounds"] = Rect(b.X, b.Y, b.Width, b.Height);
        object p;
        if (c.IsPassword) node["value"] = "•••";
        else if (role != "AXWebArea" && el.TryGetCurrentPattern(ValuePattern.Pattern, out p)) {
          var v = ((ValuePattern)p).Current.Value;
          if (!string.IsNullOrEmpty(v)) node["value"] = v.Length > 200 ? v.Substring(0, 200) : v;
        } else if (el.TryGetCurrentPattern(TogglePattern.Pattern, out p)) {
          node["value"] = ((TogglePattern)p).Current.ToggleState.ToString();
        }
      }
      var children = new List<object>();
      for (var k = TreeWalker.ControlViewWalker.GetFirstChild(el); k != null; k = TreeWalker.ControlViewWalker.GetNextSibling(k)) {
        children.AddRange(Nodes(k, depth + 1, clock, ref visited));
        if (refs.Count >= MaxNodes || clock.ElapsedMilliseconds > SnapshotMs) break;
      }
      if (node == null) return children;
      if (children.Count > 0) node["children"] = children;
    } catch (ElementNotAvailableException) {
      // It went away while we were looking.
    }
    if (node != null) result.Add(node);
    return result;
  }

  // ——— Acting ———

  static AutomationElement Ref(Dictionary<string, object> r) {
    AutomationElement el;
    if (!refs.TryGetValue(S(r, "ref"), out el)) throw new Exception("Unknown element ref. Take a fresh snapshot.");
    return el;
  }

  static int[] Center(AutomationElement el) {
    var b = el.Current.BoundingRectangle;
    if (b.IsEmpty || double.IsInfinity(b.X)) throw new Exception("That element is not on screen.");
    return new[] { (int)(b.X + b.Width / 2), (int)(b.Y + b.Height / 2) };
  }

  static void ScrollTo(AutomationElement el) {
    object p;
    if (el.Current.IsOffscreen && el.TryGetCurrentPattern(ScrollItemPattern.Pattern, out p)) {
      ((ScrollItemPattern)p).ScrollIntoView();
      Thread.Sleep(80);
    }
  }

  static object Press(AutomationElement el) {
    if (!el.Current.IsEnabled) throw new Exception("That control is disabled.");
    ScrollTo(el);
    object p;
    Action act = null;
    if (el.TryGetCurrentPattern(InvokePattern.Pattern, out p)) { var x = (InvokePattern)p; act = delegate { x.Invoke(); }; }
    else if (el.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p)) { var x = (SelectionItemPattern)p; act = delegate { x.Select(); }; }
    else if (el.TryGetCurrentPattern(TogglePattern.Pattern, out p)) { var x = (TogglePattern)p; act = delegate { x.Toggle(); }; }
    else if (el.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out p)) {
      var x = (ExpandCollapsePattern)p;
      act = delegate { if (x.Current.ExpandCollapseState == ExpandCollapseState.Expanded) x.Collapse(); else x.Expand(); };
    }
    if (act != null) {
      // Pressing a button that opens a dialog may not return until it closes.
      var t = Task.Run(act);
      try { t.Wait(2000); return true; } catch (AggregateException) { }
    }
    var c = Center(el);
    Click(c[0], c[1]);
    return true;
  }

  static object SetValue(AutomationElement el, string text) {
    ScrollTo(el);
    object p;
    if (el.TryGetCurrentPattern(ValuePattern.Pattern, out p) && !((ValuePattern)p).Current.IsReadOnly) {
      try {
        ((ValuePattern)p).SetValue(text);
        if (el.Current.IsPassword || ((ValuePattern)p).Current.Value == text) return true;
      } catch (InvalidOperationException) { } catch (COMException) { }
    }
    try { el.SetFocus(); } catch (InvalidOperationException) { var c = Center(el); Click(c[0], c[1]); }
    Thread.Sleep(60);
    Keys("ctrl+a");
    Text(text);
    return true;
  }

  static INPUT Key(ushort vk, uint flags) {
    var i = new INPUT();
    i.type = 1;
    i.u.ki.wVk = vk;
    i.u.ki.dwFlags = flags;
    return i;
  }

  static INPUT Mouse(uint flags, int data) {
    var i = new INPUT();
    i.type = 0;
    i.u.mi.dwFlags = flags;
    i.u.mi.mouseData = data;
    return i;
  }

  static void Send(params INPUT[] input) {
    if (SendInput((uint)input.Length, input, Marshal.SizeOf(typeof(INPUT))) != input.Length)
      throw new Exception("Windows blocked the input. The app may be running as administrator.");
  }

  static void Click(int x, int y) {
    SetCursorPos(x, y);
    Thread.Sleep(20);
    Send(Mouse(0x0002, 0), Mouse(0x0004, 0));
  }

  static void Scroll(int x, int y, int delta) {
    SetCursorPos(x, y);
    Send(Mouse(0x0800, Math.Max(-2400, Math.Min(2400, -delta * 3))));
  }

  static void Text(string text) {
    foreach (var ch in text.Replace("\r\n", "\n")) {
      if (ch == '\n') { Send(Key(0x0D, 0), Key(0x0D, 2)); continue; }
      var down = Key(0, 4);
      down.u.ki.wScan = ch;
      var up = Key(0, 6);
      up.u.ki.wScan = ch;
      Send(down, up);
    }
  }

  static readonly Dictionary<string, ushort> named = new Dictionary<string, ushort> {
    { "enter", 0x0D }, { "return", 0x0D }, { "tab", 0x09 }, { "escape", 0x1B }, { "esc", 0x1B }, { "space", 0x20 },
    { "backspace", 0x08 }, { "delete", 0x2E }, { "left", 0x25 }, { "up", 0x26 }, { "right", 0x27 }, { "down", 0x28 },
    { "home", 0x24 }, { "end", 0x23 }, { "pageup", 0x21 }, { "pagedown", 0x22 },
    // Mac names keep working: Command is Ctrl here.
    { "ctrl", 0x11 }, { "control", 0x11 }, { "cmd", 0x11 }, { "command", 0x11 },
    { "shift", 0x10 }, { "alt", 0x12 }, { "option", 0x12 }, { "meta", 0x5B }, { "win", 0x5B },
  };

  static void Keys(string chord) {
    var keys = new List<ushort>();
    foreach (var part in chord.Split('+')) {
      var k = part.Trim().ToLowerInvariant();
      ushort vk;
      if (k == "") continue;
      if (named.TryGetValue(k, out vk)) keys.Add(vk);
      else if (k.Length == 1) {
        short s = VkKeyScan(k[0]);
        if (s == -1) throw new Exception("Unknown key “" + part + "”.");
        keys.Add((ushort)(s & 0xFF));
      } else if (k.Length <= 3 && k[0] == 'f' && ushort.TryParse(k.Substring(1), out vk) && vk >= 1 && vk <= 12) keys.Add((ushort)(0x6F + vk));
      else throw new Exception("Unknown key “" + part + "”.");
    }
    var input = new List<INPUT>();
    foreach (var k in keys) input.Add(Key(k, 0));
    for (int i = keys.Count - 1; i >= 0; i--) input.Add(Key(keys[i], 2));
    if (input.Count > 0) Send(input.ToArray());
  }

  // ——— Windows ———

  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy, mouseData; public uint dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  delegate bool EnumProc(IntPtr h, IntPtr l);

  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int max);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] input, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern short VkKeyScan(char ch);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT r, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int v, int size);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder s, ref int size);
}
