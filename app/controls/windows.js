const { spawn } = require("node:child_process");
const { win32: path } = require("node:path");
const { cleanName } = require("./map");

// Windows PowerShell ships with the .NET Framework UI Automation client. Keep
// it out of Electron's UI thread: a single provider call can block indefinitely.
// This entire command is constant. Only a PID, window token, point and (after
// verifying the response) a fixed acknowledgement ever travel over stdin.
const script = String.raw`
$ErrorActionPreference = 'Stop'
$writer = [IO.StreamWriter]::new([Console]::OpenStandardOutput(), [Text.UTF8Encoding]::new($false))
$writer.AutoFlush = $true
# Use the installed .NET Framework's WPF assemblies directly. A name-only
# Add-Type can spend the entire input deadline searching for a module.
$wpf = [IO.Path]::Combine([Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory(), 'WPF')
$references = foreach ($lib in 'WindowsBase', 'UIAutomationTypes', 'UIAutomationClient') {
  $file = [IO.Path]::Combine($wpf, $lib + '.dll')
  [void][Reflection.Assembly]::LoadFrom($file)
  $file
}
Import-Module -Name ([IO.Path]::Combine($PSHOME, 'Modules', 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Utility.psd1'))
Add-Type -ReferencedAssemblies $references -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Windows;
using System.Windows.Automation;

public sealed class ControlInfo {
  public string id, role, name;
  public string[] near;
  public bool? selected;
  public double x, y, width, height;

  public bool Same(ControlInfo other) {
    return other != null && selected == other.selected && id == other.id && role == other.role && name == other.name &&
      x == other.x && y == other.y && width == other.width && height == other.height;
  }
}

public sealed class BrowserTab {
  public string id, name;
  public bool selected;
  public int[] header, close;
}

public sealed class ActiveWindow {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr window, out int pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, int flags);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Pixel point);
  struct Pixel { public int x, y; }

  public string window;
  public List<ControlInfo> controls = new List<ControlInfo>();
  readonly IntPtr handle;
  readonly int owner, self;
  readonly AutomationElement root;
  readonly CacheRequest cache = new CacheRequest();
  readonly TreeWalker walker = TreeWalker.ControlViewWalker;
  readonly Stopwatch timer = Stopwatch.StartNew();
  int remaining = 512;
  // Longer only while one named switch or card is looked for.
  int limit = 600;
  public void Longer() { limit = 1600; remaining = 1500; }
  AutomationElement target;

  static string Identity(AutomationElement element, string prefix) {
    int[] id = element.GetRuntimeId();
    if (id == null || id.Length == 0) throw new InvalidOperationException();
    using (var sha = SHA256.Create()) {
      var bytes = Encoding.UTF8.GetBytes(prefix + ":" + String.Join(".", id));
      return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
    }
  }

  public ActiveWindow(int self) {
    this.self = self;
    // PER_MONITOR_AWARE_V2 keeps the native hit test in UIA physical pixels.
    if (SetThreadDpiAwarenessContext(new IntPtr(-4)) == IntPtr.Zero)
      throw new InvalidOperationException();
    handle = GetForegroundWindow();
    GetWindowThreadProcessId(handle, out owner);
    if (self <= 0 || owner == self || owner <= 0 || !Active()) throw new InvalidOperationException();
    root = AutomationElement.FromHandle(handle);
    if (root.Current.ProcessId == self || root.Current.IsPassword || root.Current.IsOffscreen)
      throw new InvalidOperationException();
    using (var app = Process.GetProcessById(owner))
      window = Identity(root, owner + ":" + app.StartTime.Ticks + ":" + handle);
    cache.Add(AutomationElement.ControlTypeProperty);
    cache.Add(AutomationElement.ProcessIdProperty);
    cache.Add(AutomationElement.IsPasswordProperty);
    cache.Add(AutomationElement.IsOffscreenProperty);
    cache.Add(AutomationElement.IsEnabledProperty);
    cache.Add(AutomationElement.BoundingRectangleProperty);
  }

  public bool Active() {
    int pid;
    return handle != IntPtr.Zero && GetForegroundWindow() == handle &&
      GetWindowThreadProcessId(handle, out pid) != 0 && pid == owner &&
      IsWindowVisible(handle) && IsWindowEnabled(handle) && !IsIconic(handle);
  }

  bool Allowed(AutomationElement element) {
    var info = element.Cached;
    var type = info.ControlType;
    if (info.ProcessId <= 0 || info.ProcessId == self || !info.IsEnabled || info.IsPassword || info.IsOffscreen ||
        type == ControlType.Spinner) return false;
    // A popup drawn by a web page is called a window too, but has no window of
    // its own. Its buttons are the ones that matter while it is open.
    return type != ControlType.Window || element.Current.NativeWindowHandle == 0;
  }

  // Text fields (a search box, an address bar) are listed by name only. Never
  // look inside them: their children can hold typed text or suggestions.
  static bool Field(ControlType type) {
    return type == ControlType.Edit || type == ControlType.ComboBox;
  }

  static string Role(ControlType type) {
    if (Field(type)) return "field";
    if (type == ControlType.Button) return "button";
    if (type == ControlType.Hyperlink) return "link";
    if (type == ControlType.CheckBox) return "checkbox";
    if (type == ControlType.TabItem) return "tab";
    if (type == ControlType.RadioButton) return "radio";
    if (type == ControlType.MenuItem) return "menuitem";
    return null;
  }

  AutomationElement Hit(int x, int y) {
    var hwnd = WindowFromPoint(new Pixel { x = x, y = y });
    if (hwnd == IntPtr.Zero || GetAncestor(hwnd, 2 /* GA_ROOT */) != handle) return null;
    var element = AutomationElement.FromPoint(new Point(x, y));
    // A button's caption or icon can be the deepest element at its center.
    for (int i = 0; i < 4 && element != null; i++) {
      var type = element.Current.ControlType;
      if (type != ControlType.Text && type != ControlType.Image) return element;
      element = walker.GetParent(element);
    }
    return null;
  }

  // The closest control around something that is no control itself.
  AutomationElement Holder(AutomationElement inner) {
    var e = inner;
    for (int i = 0; i < 12 && e != null; i++) {
      if (Automation.Compare(e, root)) return null;
      var type = e.Current.ControlType;
      if (Role(type) != null) return e;
      if (type == ControlType.Document) return null;
      e = walker.GetParent(e);
    }
    return null;
  }

  // Chrome often answers a hit test with a page container (a Group or the
  // Document) instead of the control under the point. Accept a container
  // only when it actually holds the element. Another control on top still
  // fails, and the click point is probed again just before input.
  bool Covers(AutomationElement hit, AutomationElement element) {
    if (Automation.Compare(element, hit)) return true;
    if (Role(hit.Current.ControlType) != null) return false;
    // A picture or a video inside a card is a part of that card.
    var owner = Holder(hit);
    if (owner != null && Automation.Compare(owner, element)) return true;
    var e = element;
    for (int i = 0; i < 40 && e != null; i++) {
      e = walker.GetParent(e);
      if (e == null) return false;
      if (Automation.Compare(e, hit)) return true;
      if (Automation.Compare(e, root)) return false;
    }
    return false;
  }

  // Find the smallest listed control under the point inside a container that
  // a coarse hit test returned. Only branches containing the point are read.
  AutomationElement Under(AutomationElement container, int x, int y) {
    var point = new Point(x, y);
    var stack = new Stack<KeyValuePair<AutomationElement, int>>();
    stack.Push(new KeyValuePair<AutomationElement, int>(container.GetUpdatedCache(cache), 0));
    AutomationElement best = null;
    double area = Double.MaxValue;
    int budget = 600;
    while (stack.Count > 0 && budget > 0 && timer.ElapsedMilliseconds < 900) {
      var pair = stack.Pop();
      if (pair.Value >= 32) continue;
      for (var c = walker.GetFirstChild(pair.Key, cache); c != null && budget-- > 0;
           c = walker.GetNextSibling(c, cache)) {
        var info = c.Cached;
        var box = info.BoundingRectangle;
        if (box.IsEmpty || !box.Contains(point) || !Allowed(c)) continue;
        if (Role(info.ControlType) != null && box.Width * box.Height < area) {
          best = c;
          area = box.Width * box.Height;
        }
        if (!Field(info.ControlType))
          stack.Push(new KeyValuePair<AutomationElement, int>(c, pair.Value + 1));
      }
    }
    return best;
  }

  ControlInfo Read(AutomationElement element) {
    var info = element.Cached;
    string role = Role(info.ControlType);
    var box = info.BoundingRectangle;
    if (role == null || box.IsEmpty || box.Width < 1 || box.Height < 1) return null;
    int x = checked((int)Math.Floor(box.X + box.Width / 2));
    int y = checked((int)Math.Floor(box.Y + box.Height / 2));
    var hit = Hit(x, y);
    if (hit == null || !Covers(hit, element)) return null;
    if (role == "button" && (bool)element.GetCurrentPropertyValue(AutomationElement.IsTogglePatternAvailableProperty))
      role = "switch";
    // Never cache Name across the tree or inspect text/value patterns.
    string name = element.Current.Name;
    if (String.IsNullOrWhiteSpace(name) || name.Length > 96) return null;
    bool? state = null;
    if (role == "switch" || role == "checkbox") {
      object toggle = element.GetCurrentPropertyValue(TogglePattern.ToggleStateProperty, true);
      if (toggle is ToggleState && (ToggleState)toggle != ToggleState.Indeterminate)
        state = (ToggleState)toggle == ToggleState.On;
    } else if (role == "tab" || role == "radio") {
      object selected = element.GetCurrentPropertyValue(SelectionItemPattern.IsSelectedProperty, true);
      if (selected is bool) state = (bool)selected;
    }
    return new ControlInfo {
      selected = state,
      id = Identity(element, info.ProcessId.ToString()), role = role, name = name,
      x = box.X, y = box.Y, width = box.Width, height = box.Height
    };
  }

  bool Done() {
    return remaining <= 0 || timer.ElapsedMilliseconds >= limit || controls.Count >= 96;
  }

  public void Walk() { Visit(root, 0); Beside(); }

  // A list of cards repeats the same buttons: every extension has "Details",
  // and its switch is just "On". Give those the words of their own card, which
  // stand between them and the same button of the card before. Something that
  // is hidden or covered in between could belong to another card: stop there.
  class Seen { public AutomationElement element; public ControlInfo row; public string text; }
  readonly List<Seen> order = new List<Seen>();
  void Beside() {
    int names = 200;
    for (int i = 0; i < order.Count; i++) {
      var row = order[i].row;
      if (row == null) continue;
      bool state = row.role == "switch" || row.role == "checkbox";
      if (!state && row.role != "button") continue;
      int same = 0;
      foreach (var other in controls) if (other.role == row.role && other.name == row.name) same++;
      if (same < 2 && !(state && System.Text.RegularExpressions.Regex.IsMatch(row.name, @"^(on|off|enabled?|disabled?|toggle|switch)\b", System.Text.RegularExpressions.RegexOptions.IgnoreCase))) continue;
      var texts = new List<string>();
      for (int j = i - 1; j >= 0 && i - j <= 40; j--) {
        var before = order[j];
        if (before.element == null) break;
        if (before.row != null) {
          if (before.row.role == row.role && (state || before.row.name == row.name)) break;
          continue;
        }
        if (--names < 0 || timer.ElapsedMilliseconds >= limit + 500) return;
        if (before.text == null) before.text = before.element.Current.Name ?? "";
        if (before.element.Cached.ControlType != ControlType.Text) {
          if (state || before.text == row.name) break;
          continue;
        }
        if (before.text.Trim().Length > 0 && before.text.Length <= 96) texts.Insert(0, before.text);
      }
      if (texts.Count > 12) texts.RemoveRange(12, texts.Count - 12);
      row.near = texts.ToArray();
    }
  }

  // Only the browser's own tab strip is eligible. Never descend into a
  // document, where a page could expose an identical-looking tab control.
  AutomationElement Strip(AutomationElement parent, int depth) {
    if (depth >= 24) return null;
    for (var c = walker.GetFirstChild(parent, cache); c != null; c = walker.GetNextSibling(c, cache)) {
      if (--remaining <= 0) throw new InvalidOperationException();
      var type = c.Cached.ControlType;
      if (!Allowed(c) || type == ControlType.Document || type == ControlType.ToolBar ||
          type == ControlType.Button || Field(type)) continue;
      if (type == ControlType.Tab) return c;
      var found = Strip(c, depth + 1);
      if (found != null) return found;
    }
    return null;
  }

  static int[] Center(AutomationElement el) {
    var r = el.Cached.BoundingRectangle;
    if (r.IsEmpty || r.Width < 3 || r.Height < 3) return null;
    return new int[] { (int)(r.X + r.Width/2), (int)(r.Y + r.Height/2) };
  }

  public List<BrowserTab> Tabs(string probe, bool header) {
    if (String.IsNullOrEmpty(probe)) probe = null;
    var tabs = new List<BrowserTab>();
    var strip = Strip(root, 0);
    if (strip == null) return tabs;
    cache.Add(SelectionItemPattern.IsSelectedProperty);
    cache.Add(AutomationElement.NameProperty);
    cache.TreeScope = TreeScope.Subtree;
    var items = strip.GetUpdatedCache(cache).CachedChildren;
    foreach (AutomationElement tab in items) {
      if (tab.Cached.ControlType != ControlType.TabItem) continue;
      var row = new BrowserTab {
        id = Identity(tab, window), name = tab.Cached.Name,
        selected = true.Equals(tab.GetCachedPropertyValue(SelectionItemPattern.IsSelectedProperty)),
        header = Allowed(tab) ? Center(tab) : null
      };
      tabs.Add(row);
      if (row.header == null || (probe != null && probe != row.id)) continue;
      if (header) {
        var p = row.header;
        var top = Hit(p[0], p[1]);
        if (top == null || !Automation.Compare(top, tab)) row.header = null;
        continue;
      }
      foreach (AutomationElement button in tab.CachedChildren) {
        if (button.Cached.ControlType != ControlType.Button || !Allowed(button)) continue;
        var name = button.Cached.Name.Trim().ToLowerInvariant();
        if (name != "close" && name != "close tab" && name != "बंद करें" && name != "टैब बंद करें") continue;
        var p = Center(button);
        if (p == null || !tab.Cached.BoundingRectangle.Contains(new Point(p[0],p[1]))) continue;
        if (probe != null) {
          var top = Hit(p[0],p[1]);
          if (top == null || !Automation.Compare(top, button)) continue;
        }
        row.close = p;
        break;
      }
    }
    return tabs;
  }
  // Validate the location field via its ancestry, never by reading its
  // contents. A fake address bar inside a webpage must not qualify.
  public string AddressFocus() {
    var field=AutomationElement.FocusedElement;
    if(field==null || field.Current.ProcessId!=owner || !Field(field.Current.ControlType)
       || field.Current.IsPassword || !field.Current.IsEnabled || field.Current.IsOffscreen) return null;
    string label=(field.Current.Name??"").ToLowerInvariant();
    string kind=(field.Current.ClassName??"").ToLowerInvariant();
    bool known=kind.Contains("omnibox") || label.Contains("address") ||
       label.Contains("पता") || label.Contains("खोज बार") || label.Contains("पता बार");
    if(!known)return null;
    var parent=field;
    for(int i=0;i<24;i++){
      parent=walker.GetParent(parent);
      if(parent==null || parent.Current.ControlType==ControlType.Document ||
         parent.Current.ProcessId!=owner)return null;
      if(Automation.Compare(root,parent))return Identity(field,window);
    }
    return null;
  }
  // The keyboard in the browser's own developer tools, told by the address of
  // the document around it. No website can have such an address.
  public System.Collections.Hashtable ToolsFocus() {
    var focused=AutomationElement.FocusedElement;
    if(focused==null || focused.Current.ProcessId!=owner) return null;
    bool inside=false;
    var at=focused;
    var page=focused;
    for(int i=0;i<64 && at!=null && !inside;i++){
      if(at.Current.ControlType==ControlType.Document){
        object found;
        string url=at.TryGetCurrentPattern(ValuePattern.Pattern,out found) ? ((ValuePattern)found).Current.Value : "";
        inside=url.StartsWith("devtools://",StringComparison.Ordinal) ||
          url.StartsWith("chrome://devtools/",StringComparison.Ordinal) ||
          url.StartsWith("about:devtools-toolbox",StringComparison.Ordinal);
        page=at;
      }
      at=walker.GetParent(at);
    }
    if(!inside) return null;
    var result=new System.Collections.Hashtable();
    object text;
    bool field=Field(focused.Current.ControlType);
    result["id"]=Identity(focused,window);
    result["name"]=focused.Current.Name;
    result["field"]=field;
    var tabs=new List<string>();
    foreach(AutomationElement tab in page.FindAll(TreeScope.Descendants, new AndCondition(
        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.TabItem),
        new PropertyCondition(SelectionItemPattern.IsSelectedProperty,true))))
      if(tabs.Count<8) tabs.Add(tab.Current.Name);
    result["tabs"]=tabs.ToArray();
    result["value"]=field && !focused.Current.IsPassword && focused.TryGetCurrentPattern(ValuePattern.Pattern,out text)
      ? ((ValuePattern)text).Current.Value : "";
    return result;
  }
  // Only use points hit-tested against this exact browser control, never
  // a webpage button. Try its inner edges if just the center is obscured.
  public int[] BrowserButton(bool reload) {
    var queue = new Queue<AutomationElement>();
    queue.Enqueue(root);
    while (queue.Count > 0 && remaining > 0) {
      var parent = queue.Dequeue();
      for (var el = walker.GetFirstChild(parent,cache); el != null; el = walker.GetNextSibling(el,cache)) {
        if (--remaining <= 0) return null;
        var type = el.Cached.ControlType;
        if (!Allowed(el) || type == ControlType.Document || type == ControlType.TabItem ||
            type == ControlType.Menu || type == ControlType.MenuItem || Field(type)) continue;
        if (type != ControlType.Button) { queue.Enqueue(el); continue; }
        var name = (el.Current.Name ?? "").Trim().ToLowerInvariant();
        if (reload) {
          if (name != "reload" && name != "reload this page" && name != "reload current page" &&
              name != "refresh" && name != "refresh (ctrl+r)" && name != "reload (ctrl+r)" &&
              name != "फिर से लोड करें" && name != "इस पेज को फिर से लोड करें") continue;
          var ancestor=parent;
          bool toolbar=false;
          for (int i=0; i<8 && ancestor!=null && !Automation.Compare(ancestor,root); i++) {
            if(ancestor.Current.ControlType==ControlType.ToolBar) {toolbar=true;break;}
            ancestor=walker.GetParent(ancestor);
          }
          if (!toolbar || el.Current.ProcessId!=owner) continue;
        } else if (name != "new tab" && name != "open a new tab" && name != "open new tab" &&
            name != "new tab (ctrl+t)" && name != "नया टैब" && name != "नया टैब खोलें") continue;
        var p = Center(el);
        if (p == null) continue;
        var top = Hit(p[0],p[1]);
        if (top != null && Automation.Compare(top, el)) return p;
        var box=el.Cached.BoundingRectangle;
        foreach(var dx in new [] {0.0,-0.27,0.27}){
          foreach(var dy in new [] {-0.27,0.0,0.27}){
            if(dx==0 && dy==0) continue;
            var x=p[0]+(int)(dx*box.Width);
            var y=p[1]+(int)(dy*box.Height);
            top=Hit(x,y);
            if(top!=null && Automation.Compare(top,el))return new int[]{x,y};
          }
        }
      }
    }
    return null;
  }

  // Keyboard focus only: nothing is clicked, so the video keeps playing.
  // Shorts use another id, and there the arrow keys change the video.
  public bool FocusPlayer() {
    var player = root.FindFirst(TreeScope.Descendants,
      new PropertyCondition(AutomationElement.AutomationIdProperty, "movie_player"));
    if (player == null || player.Current.IsOffscreen || !Active()) return false;
    player.SetFocus();
    for (int i = 0; i < 10; i++) {
      var focused = AutomationElement.FocusedElement;
      if (focused != null && Automation.Compare(focused, player)) return Active();
      System.Threading.Thread.Sleep(30);
    }
    return false;
  }

  // The keyboard on the page itself, for a player that listens there. Never a
  // text box, where the key would be written. Nothing is clicked.
  public bool FocusPage() {
    var page = root.FindFirst(TreeScope.Descendants, new AndCondition(
      new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document),
      new PropertyCondition(AutomationElement.IsOffscreenProperty, false)));
    if (page == null || !Active()) return false;
    for (int i = 0; i < 10; i++) {
      var focused = AutomationElement.FocusedElement;
      if (focused != null && focused.Current.ControlType != ControlType.Edit &&
          focused.Current.ControlType != ControlType.ComboBox) {
        for (var at = focused; at != null; at = walker.GetParent(at)) {
          if (Automation.Compare(at, page)) return Active();
          if (Automation.Compare(at, root)) break;
        }
      }
      if (i == 0) page.SetFocus();
      System.Threading.Thread.Sleep(30);
    }
    return false;
  }

  void Visit(AutomationElement parent, int depth) {
    if (depth >= 32 || Done()) return;
    var node = walker.GetFirstChild(parent, cache);
    while (node != null && !Done()) {
      remaining--;
      if (!Allowed(node)) {
        if (Role(node.Cached.ControlType) != null) order.Add(new Seen());
      } else {
        var row = Read(node);
        if (row != null) controls.Add(row);
        if (row != null || node.Cached.ControlType == ControlType.Text || Role(node.Cached.ControlType) != null)
          order.Add(new Seen { element = node, row = row });
        if (!Field(node.Cached.ControlType)) Visit(node, depth + 1);
      }
      if (Done()) return;
      node = walker.GetNextSibling(node, cache);
    }
  }

  static double Gap(Rect box, int x, int y) {
    double dx = Math.Max(Math.Max(box.Left - x, 0), x - box.Right);
    double dy = Math.Max(Math.Max(box.Top - y, 0), y - box.Bottom);
    return Math.Sqrt(dx * dx + dy * dy);
  }

  // Walk() starts at the browser's toolbar and runs out of time on a heavy
  // page, long before a popup at its end. This looks only around one point,
  // nearest first, and reads all children of a container in one call.
  public void Near(int x, int y, int reach) {
    limit = 1600;
    var kids = new CacheRequest();
    kids.TreeFilter = Automation.ControlViewCondition;
    kids.TreeScope = TreeScope.Element | TreeScope.Children;
    kids.Add(AutomationElement.ControlTypeProperty);
    kids.Add(AutomationElement.ProcessIdProperty);
    kids.Add(AutomationElement.IsPasswordProperty);
    kids.Add(AutomationElement.IsOffscreenProperty);
    kids.Add(AutomationElement.IsEnabledProperty);
    kids.Add(AutomationElement.BoundingRectangleProperty);
    var open = new List<KeyValuePair<double, AutomationElement>>();
    var found = new List<KeyValuePair<double, AutomationElement>>();
    open.Add(new KeyValuePair<double, AutomationElement>(0, root));
    int budget = 4000;
    while (open.Count > 0 && budget > 0 && timer.ElapsedMilliseconds < 900) {
      int at = open.Count - 1;
      for (int i = at - 1; i >= 0; i--) if (open[i].Key < open[at].Key) at = i;
      var parent = open[at].Value;
      open.RemoveAt(at);
      AutomationElementCollection children;
      try { children = parent.GetUpdatedCache(kids).CachedChildren; }
      catch (ElementNotAvailableException) { continue; }
      foreach (AutomationElement c in children) {
        if (--budget <= 0) break;
        if (!Allowed(c)) continue;
        var info = c.Cached;
        var box = info.BoundingRectangle;
        // A box without a size can still hold something, such as a popup.
        bool flat = box.IsEmpty || box.Width < 2 || box.Height < 2;
        double gap = flat ? 0 : Gap(box, x, y);
        if (gap > reach) continue;
        if (!flat && Role(info.ControlType) != null)
          found.Add(new KeyValuePair<double, AutomationElement>(gap, c));
        if (!Field(info.ControlType) && info.ControlType != ControlType.Text && info.ControlType != ControlType.Image)
          open.Add(new KeyValuePair<double, AutomationElement>(gap, c));
      }
    }
    found.Sort((a, b) => a.Key.CompareTo(b.Key));
    foreach (var pair in found) {
      if (controls.Count >= 48 || timer.ElapsedMilliseconds >= limit) break;
      try {
        var row = Read(pair.Value.GetUpdatedCache(cache));
        if (row != null && !controls.Exists(c => c.id == row.id)) controls.Add(row);
      } catch (ElementNotAvailableException) {}
    }
  }

  public void Probe(int x, int y) {
    var hit = Hit(x, y);
    if (hit == null) return;
    if (Role(hit.Current.ControlType) == null) {
      hit = Under(hit, x, y) ?? Holder(hit);
      if (hit == null) return;
    }
    var node = hit.GetUpdatedCache(cache);
    var ancestor = node;
    for (int depth = 0; depth < 32 && ancestor != null; depth++) {
      if (!Allowed(ancestor)) return;
      ancestor = walker.GetParent(ancestor, cache);
      if (ancestor != null && Automation.Compare(ancestor, root)) {
        var row = Read(node);
        object pattern;
        if (row != null && (row.role != "button" ||
            node.TryGetCurrentPattern(InvokePattern.Pattern, out pattern))) {
          target = node;
          controls.Add(row);
        }
        return;
      }
    }
  }

  public bool Press() {
    object pattern;
    if (target == null || controls.Count != 1 || controls[0].role != "button" ||
        !target.TryGetCurrentPattern(InvokePattern.Pattern, out pattern)) return false;
    var current = target.GetUpdatedCache(cache);
    if (!Allowed(current) || !controls[0].Same(Read(current)) ||
        !current.Current.IsEnabled || !Active()) return false;
    ((InvokePattern)pattern).Invoke();
    return true;
  }
}
'@
$line = [Console]::ReadLine()
if ($null -eq $line) { exit 0 }
$request = ConvertFrom-Json -InputObject $line
$view = [ActiveWindow]::new($request.self)
if ($request.tabs -or $request.lookup -or $request.player) {
  while ($null -ne $request) {
    try {
      if ($request.player) {
        $found = if ($request.page) { $view.FocusPage() } else { $view.FocusPlayer() }
        $writer.WriteLine((ConvertTo-Json -InputObject @{player=$found} -Compress))
      } elseif ($request.lookup) {
        if ($request.window) {
          if ($request.window -cne $view.window) { throw 'changed' }
          $view.Probe($request.x, $request.y)
        } elseif ($request.near) {
          $view.Near($request.x, $request.y, $request.near)
        } else {
          if ($request.longer) { $view.Longer() }; $view.Walk()
        }
        if (!$view.Active()) { throw 'changed' }
        $writer.WriteLine((ConvertTo-Json -InputObject $view -Depth 4 -Compress))
      } else {
        $newTab = $null
        if ($request.probe -eq "new-tab") { $newTab = $view.BrowserButton($false) }
        $reload = $null
        if ($request.probe -eq "reload") { $reload = $view.BrowserButton($true) }
        $address = $null
        if ($request.probe -eq "address") { $address = $view.AddressFocus() }
        if ($request.probe -eq "tools") {
          $tools = $view.ToolsFocus()
          if (!$view.Active()) { throw 'changed' }
          $writer.WriteLine((ConvertTo-Json -InputObject @{window=$view.window; tools=$tools} -Depth 4 -Compress))
          $view = $null
          $line = [Console]::ReadLine()
          if ($null -eq $line) { exit 0 }
          $request = ConvertFrom-Json -InputObject $line
          $view = [ActiveWindow]::new($request.self)
          continue
        }
        $tabs = $view.Tabs($request.probe, $request.header)
        if (!$view.Active()) { throw 'changed' }
        $writer.WriteLine((ConvertTo-Json -InputObject @{window=$view.window; tabs=$tabs; newTab=$newTab; address=$address; reload=$reload} -Depth 5 -Compress))
      }
    } catch { $writer.WriteLine('null') }
    # Keep only the compiled helper warm. No control tree is reused between reads.
    $view = $null
    $tabs = $null
    $address = $null
    $line = [Console]::ReadLine()
    if ($null -eq $line) { exit 0 }
    $request = ConvertFrom-Json -InputObject $line
    $view = [ActiveWindow]::new($request.self)
  }
}
if ($request.window) {
  if ($request.window -cne $view.window) { exit 1 }
  $view.Probe($request.x, $request.y)
} elseif ($request.near) {
  $view.Near($request.x, $request.y, $request.near)
} else {
  if ($request.longer) { $view.Longer() }; $view.Walk()
}
if (!$view.Active()) { exit 1 }
$writer.WriteLine((ConvertTo-Json -InputObject $view -Depth 4 -Compress))
if ($request.press -and [Console]::ReadLine() -ceq 'invoke') {
  $writer.WriteLine($view.Press().ToString().ToLowerInvariant())
}
`;

const roles = new Set([
  "button",
  "link",
  "tab",
  "checkbox",
  "radio",
  "menuitem",
  "switch",
  "field",
]);
const token = (value) =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

function item(value) {
  if (!value) return null;
  const { id, name, role, x, y, width, height } = value;
  if (
    !token(id) ||
    !roles.has(role) ||
    !cleanName(name) ||
    ![x, y, width, height].every(
      (n) => Number.isFinite(n) && Math.abs(n) <= 1_000_000,
    ) ||
    width < 1 ||
    height < 1
  )
    return null;
  const result = { id, name, role, x, y, width, height };
  if (typeof value.selected === "boolean") result.selected = value.selected;
  // The words of its card. They are no part of the control's identity.
  const near = []
    .concat(value.near ?? [])
    .map(cleanName)
    .filter(Boolean);
  if (near.length)
    Object.defineProperty(result, "near", { value: near.slice(0, 12) });
  return result;
}

function snapshotData(value) {
  if (
    !token(value?.window) ||
    !Array.isArray(value.controls) ||
    value.controls.length > 96
  )
    return null;
  const controls = value.controls.map(item).filter(Boolean);
  if (new Set(controls.map((c) => c.id)).size !== controls.length) return null;
  return { window: value.window, controls };
}

// `moved`: the control was looked up at the exact click point. A card that
// grows under the pointer is still the same control there.
const place = new Set(["x", "y", "width", "height"]);
function sameTarget(reply, window, expected, moved = false) {
  if (
    reply?.window !== window ||
    !Array.isArray(reply.controls) ||
    reply.controls.length !== 1
  )
    return false;
  const current = item(reply.controls[0]);
  return (
    current &&
    Object.keys(expected).every(
      (key) => (moved && place.has(key)) || current[key] === expected[key],
    )
  );
}

function openHelper(start) {
  const { SystemRoot = "C:\\Windows", TEMP, TMP } = process.env;
  const dir = path.join(SystemRoot, "System32", "WindowsPowerShell", "v1.0");
  return start(
    path.join(dir, "powershell.exe"),
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-Mta", "-Command", script],
    {
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
      cwd: dir,
      env: {
        SystemRoot,
        WINDIR: SystemRoot,
        TEMP,
        TMP,
        // PowerShell and the .NET compiler need their normal per-user cache
        // directories. Keep provider keys and third-party module paths out.
        USERPROFILE: process.env.USERPROFILE,
        APPDATA: process.env.APPDATA,
        LOCALAPPDATA: process.env.LOCALAPPDATA,
        ProgramData: process.env.ProgramData,
        ProgramFiles: process.env.ProgramFiles,
        ComSpec: path.join(SystemRoot, "System32", "cmd.exe"),
        PATH: [path.join(SystemRoot, "System32"), SystemRoot, dir].join(";"),
        PSModulePath: path.join(dir, "Modules"),
      },
    },
  );
}

function createAdapter(start = process.platform === "win32" && spawn, reader) {
  function run(method, options) {
    const { window, control, signal, check, point, longer, reach } =
      options ?? {};
    const reading = method === "snapshot" || method === "near",
      press = method === "press";
    const failure = reading ? null : false;
    if (!start || signal?.aborted) return Promise.resolve(failure);
    const request = { self: process.pid };
    if (reading && longer) request.longer = true;
    if (method === "near") {
      if (![point?.x, point?.y, reach].every(Number.isInteger) || reach < 1)
        return Promise.resolve(null);
      Object.assign(request, { x: point.x, y: point.y, near: reach });
    }
    let expected;
    if (!reading) {
      expected = item(control);
      if (!token(window) || !expected || (press && expected.role !== "button"))
        return Promise.resolve(false);
      request.window = window;
      request.x = Math.floor(expected.x + expected.width / 2);
      request.y = Math.floor(expected.y + expected.height / 2);
      if (method === "matches" && point) {
        if (!Number.isInteger(point.x) || !Number.isInteger(point.y))
          return Promise.resolve(false);
        request.x = point.x;
        request.y = point.y;
      }
      request.press = press;
    }
    if (reader && !press) {
      return reader
        .query({ ...request, lookup: true }, signal, reading ? 4000 : 2400)
        .then((reply) =>
          signal?.aborted
            ? failure
            : reading
              ? snapshotData(reply)
              : sameTarget(reply, window, expected, !!point),
        );
    }

    return new Promise((resolve) => {
      let child,
        buffer = "",
        checking = false,
        confirmed = false,
        result,
        done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
        if (child?.exitCode === null) child.kill();
        resolve(value);
      };
      const cancel = () => finish(failure);
      // PowerShell and the UIA compile take over a second on a cold start.
      // Reads may wait longer. An activation keeps its short deadline.
      const timeout = press ? 1850 : reading ? 4000 : 3000,
        deadline = performance.now() + timeout;
      const timer = setTimeout(cancel, timeout);
      try {
        child = openHelper(start);
        signal?.addEventListener("abort", cancel, { once: true });
        child.once("error", cancel);
        child.stdin.once("error", cancel);
        child.stdout.once("error", cancel);
        child.once("close", (code) =>
          finish(
            code === 0 && result !== undefined && !buffer && !signal?.aborted
              ? result
              : failure,
          ),
        );
        child.stdout.setEncoding("utf8").on("data", async (chunk) => {
          if (done) return;
          buffer += chunk;
          if (checking || buffer.length > 96 * 1024 || result !== undefined)
            return cancel();
          if (!buffer.includes("\n")) return;
          try {
            const reply = JSON.parse(buffer);
            buffer = "";
            if (reading) return (result = snapshotData(reply));
            if (confirmed) return (result = reply === true);
            if (
              signal?.aborted ||
              !sameTarget(reply, window, expected, !press && !!point)
            )
              return cancel();
            if (!press) return (result = true);

            // A user may take over while PowerShell or a provider starts.
            if (check) {
              checking = true;
              if ((await check()) === false) return cancel();
              checking = false;
            }
            if (done || signal?.aborted || performance.now() >= deadline)
              return cancel();
            confirmed = true;
            child.stdin.end("invoke\n");
          } catch {
            cancel();
          }
        });
        const line = JSON.stringify(request) + "\n";
        if (press) child.stdin.write(line);
        else child.stdin.end(line);
      } catch {
        cancel();
      }
    });
  }
  return {
    snapshot: (options) => run("snapshot", options),
    near: (options) => run("near", options),
    matches: (options) => run("matches", options),
    press: (options) => run("press", options),
  };
}

// Start compilation on a partial utterance, without inspecting any window.
// Keep the reader warm for consecutive tabs. It never issues input itself.
function tabReader(start = spawn) {
  let child, pending, timer;
  const queue = [];
  function close() {
    for (const drop of queue.splice(0)) drop(null);
    stop();
  }
  function stop() {
    clearTimeout(timer);
    const running = child;
    child = null;
    running?.kill();
    pending?.(null);
  }
  function prepare() {
    clearTimeout(timer);
    if (!child) {
      const running = (child = openHelper(start));
      const failed = () => {
        if (running === child) stop();
      };
      running.on("error", failed).on("exit", failed);
      running.stdin.on("error", failed);
      require("node:readline")
        .createInterface({ input: running.stdout })
        .on("line", (line) => {
          if (running !== child) return;
          try {
            pending?.(JSON.parse(line));
          } catch {
            failed();
          }
        });
    }
    timer = setTimeout(stop, 30000);
    timer.unref();
  }
  // One request at a time. Another one waits for its turn, not longer than it
  // may take itself, and leaves the running request alone if it gives up.
  function query(request, signal, limit = 3500) {
    if (signal?.aborted) return Promise.resolve(null);
    if (!pending && !queue.length) return ask(request, signal, limit);
    return new Promise((resolve) => {
      const leave = (value) => {
        clearTimeout(late);
        signal?.removeEventListener("abort", giveUp);
        const at = queue.indexOf(next);
        if (at >= 0) queue.splice(at, 1);
        resolve(value);
      };
      const giveUp = () => leave(null);
      const next = (value) =>
        leave(value === null ? null : ask(request, signal, limit));
      const late = setTimeout(giveUp, limit);
      signal?.addEventListener("abort", giveUp, { once: true });
      queue.push(next);
    });
  }
  function ask(request, signal, limit) {
    prepare();
    return new Promise((resolve) => {
      const timeout = setTimeout(stop, limit);
      signal?.addEventListener("abort", stop, { once: true });
      pending = (value) => {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", stop);
        pending = null;
        resolve(value);
        // After whoever waited for this answer has seen it.
        setImmediate(() => !pending && queue[0]?.());
      };
      child.stdin.write(JSON.stringify(request) + "\n");
    });
  }
  function read(probe, header = false) {
    return query({ self: process.pid, tabs: true, probe, header });
  }
  // Put the keyboard on the YouTube player in the front window.
  // On another video site, put it on the page.
  async function player(signal, page = false) {
    const reply = await query(
      { self: process.pid, player: true, ...(page && { page }) },
      signal,
      5000,
    );
    return reply?.player === true;
  }
  return { prepare, read, query, player, stop: close };
}
// Reuse only the read-only process within a command. A new ActiveWindow
// and hit test are required for every lookup. Invokes stay one-shot.
function controlReader(warmReader) {
  const reader = warmReader || tabReader();
  // A shared reader is owned by the voice session. Access.close still
  // aborts in-flight requests. Only idle helpers survive a turn boundary.
  return {
    ...createAdapter(spawn, reader),
    close: warmReader ? undefined : reader.stop,
  };
}
module.exports = {
  createAdapter,
  tabReader,
  controlReader,
  ...createAdapter(),
};
