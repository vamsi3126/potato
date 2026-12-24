# Works on files in the File Explorer window (or the desktop) in front, by exact
# path. Deleting always goes to the Recycle Bin. One JSON request per line.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Files {
  [ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IServiceProvider { [PreserveSig] int QueryService(ref Guid service, ref Guid id, [MarshalAs(UnmanagedType.IUnknown)] out object found); }
  [ComImport, Guid("00000114-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IOleWindow { [PreserveSig] int GetWindow(out IntPtr window); [PreserveSig] int ContextSensitiveHelp(bool on); }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Operation {
    public IntPtr hwnd; public uint wFunc; public string pFrom; public string pTo; public ushort fFlags;
    public bool fAnyOperationsAborted; public IntPtr hNameMappings; public string lpszProgressTitle;
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperationW(ref Operation operation);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr window, StringBuilder name, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowExW(IntPtr parent, IntPtr after, string type, string title);
  public static long Front() { return GetForegroundWindow().ToInt64(); }
  public static string Kind(long window) { var b = new StringBuilder(256); GetClassNameW(new IntPtr(window), b, 256); return b.ToString(); }
  // Tabs share one window. The one in front is the first in its stack.
  public static long FrontTab(long window) { return FindWindowExW(new IntPtr(window), IntPtr.Zero, "ShellTabWindowClass", null).ToInt64(); }
  public static long TabOf(object browser) {
    var service = new Guid("4C96BE40-915C-11CF-99D3-00AA004AE837");
    var id = new Guid("000214E2-0000-0000-C000-000000000046");
    object found; IntPtr window;
    if (((IServiceProvider)browser).QueryService(ref service, ref id, out found) != 0) return 0;
    return ((IOleWindow)found).GetWindow(out window) == 0 ? window.ToInt64() : 0;
  }
  // 0x40 undo and Recycle Bin, 0x10 no "are you sure", 0x4000 but Windows does ask
  // before something would be gone for good, 0x8 a copy gets a new name, 0x200 no folders asked.
  public static string Run(uint what, string[] from, string to) {
    var o = new Operation { wFunc = what, pFrom = string.Join("\0", from) + "\0\0", pTo = to == null ? null : to + "\0\0", fFlags = 0x40 | 0x10 | 0x4000 | 0x200 };
    if (what == 2) o.fFlags |= 0x8;
    int code = SHFileOperationW(ref o);
    return o.fAnyOperationsAborted || code == 1223 ? "cancelled" : code == 0 ? "" : "error " + code;
  }
}
'@
$shell = New-Object -ComObject Shell.Application

function Get-View {
  $front = [Files]::Front()
  $kind = [Files]::Kind($front)
  if ($kind -eq 'Progman' -or $kind -eq 'WorkerW') {
    return @{ path = [Environment]::GetFolderPath('Desktop'); window = $null }
  }
  if ($kind -ne 'CabinetWClass') { return $null }
  $tab = [Files]::FrontTab($front)
  foreach ($w in @($shell.Windows())) {
    if ($null -eq $w -or $w.HWND -ne $front) { continue }
    if ($tab -and [Files]::TabOf($w) -ne $tab) { continue }
    return @{ path = [string]$w.Document.Folder.Self.Path; window = $w }
  }
  $null
}
function Test-There($path) { [IO.File]::Exists($path) -or [IO.Directory]::Exists($path) }
function Get-Entries($path) {
  foreach ($entry in ([IO.DirectoryInfo]::new($path)).EnumerateFileSystemInfos()) {
    if ($entry.Attributes -band [IO.FileAttributes]::Hidden) { continue }
    @{ name = $entry.Name; folder = [bool]($entry.Attributes -band [IO.FileAttributes]::Directory) }
  }
}
function Select-Paths($view, $paths) {
  if (-not $view.window) { return }
  $first = $true
  foreach ($path in $paths) {
    $item = $view.window.Document.Folder.ParseName([IO.Path]::GetFileName($path))
    # 1 selects, 4 drops every other selection, 8 scrolls to it, 16 focuses it.
    if ($item) { $view.window.Document.SelectItem($item, $(if ($first) { 29 } else { 1 })) }
    $first = $false
  }
}
function Invoke-Request($r) {
  $view = Get-View
  if (-not $view) { return @{ error = 'front' } }
  if (-not [IO.Directory]::Exists($view.path)) { return @{ error = 'virtual' } }
  if ($r.op -eq 'list') {
    $selected = @()
    if ($view.window) { $selected = @($view.window.Document.SelectedItems() | ForEach-Object { [IO.Path]::GetFileName($_.Path) }) }
    return @{ path = $view.path; items = @(Get-Entries $view.path | Select-Object -First 5000); selected = $selected; desktop = -not $view.window }
  }
  # The person may have gone to another folder or tab since the names were read.
  if ($view.path -ne $r.path) { return @{ error = 'moved' } }
  $paths = @($r.names | ForEach-Object { [IO.Path]::Combine($view.path, $_) })
  foreach ($path in $paths) {
    if ([IO.Path]::GetDirectoryName($path) -ne $view.path.TrimEnd('\') -and [IO.Path]::GetDirectoryName($path) -ne $view.path) { return @{ error = 'gone' } }
    if ($r.op -ne 'new_folder' -and -not (Test-There $path)) { return @{ error = 'gone' } }
  }
  switch ($r.op) {
    'select' { Select-Paths $view $paths; return @{ ok = $true } }
    'open' {
      if ([IO.Directory]::Exists($paths[0]) -and $view.window) {
        $view.window.Navigate2($paths[0])
        for ($i = 0; $i -lt 40; $i++) {
          Start-Sleep -Milliseconds 100
          $now = Get-View
          if ($now -and $now.path -eq $paths[0]) { return @{ ok = $true } }
        }
        return @{ error = 'unsure' }
      }
      Select-Paths $view $paths
      Start-Process -FilePath $paths[0]
      return @{ ok = $true }
    }
    'delete' {
      Select-Paths $view $paths
      $why = [Files]::Run(3, $paths, $null)
      $left = @($paths | Where-Object { Test-There $_ } | ForEach-Object { [IO.Path]::GetFileName($_) })
      return @{ ok = -not $left.Count; left = $left; why = $why }
    }
    'new_folder' {
      if (Test-There $paths[0]) { return @{ error = 'exists' } }
      [void][IO.Directory]::CreateDirectory($paths[0])
      Start-Sleep -Milliseconds 300
      Select-Paths $view $paths
      return @{ ok = [IO.Directory]::Exists($paths[0]) }
    }
    'rename' {
      $target = [IO.Path]::Combine($view.path, $r.to)
      if ([IO.Path]::GetDirectoryName($target) -ne [IO.Path]::GetDirectoryName($paths[0])) { return @{ error = 'gone' } }
      if ((Test-There $target) -and $target -ne $paths[0]) { return @{ error = 'exists' } }
      $why = [Files]::Run(4, $paths, $target)
      return @{ ok = (Test-There $target) -and ($target -eq $paths[0] -or -not (Test-There $paths[0])); why = $why }
    }
    { $_ -eq 'copy' -or $_ -eq 'move' } {
      if ($r.known -eq 'downloads') { $to = [string]$shell.NameSpace('shell:Downloads').Self.Path }
      elseif ($r.known -eq 'parent') { $to = [IO.Path]::GetDirectoryName($view.path.TrimEnd('\')) }
      elseif ($r.known) { $to = [Environment]::GetFolderPath(@{ desktop = 'Desktop'; documents = 'MyDocuments'; pictures = 'MyPictures'; music = 'MyMusic'; videos = 'MyVideos' }[[string]$r.known]) }
      else { $to = [IO.Path]::Combine($view.path, $r.to) }
      if (-not $to -or -not [IO.Directory]::Exists($to)) { return @{ error = 'nowhere' } }
      foreach ($path in $paths) {
        if (($to + '\').StartsWith($path + '\', 'OrdinalIgnoreCase')) { return @{ error = 'inside' } }
        if ($_ -eq 'move' -or $to -ne $view.path) {
          if (Test-There ([IO.Path]::Combine($to, [IO.Path]::GetFileName($path)))) { return @{ error = 'exists' } }
        }
      }
      $why = [Files]::Run($(if ($_ -eq 'move') { 1 } else { 2 }), $paths, $to)
      $missing = @($paths | Where-Object { -not (Test-There ([IO.Path]::Combine($to, [IO.Path]::GetFileName($_)))) } | ForEach-Object { [IO.Path]::GetFileName($_) })
      return @{ ok = -not $missing.Count -and -not $why; left = $missing; why = $why; to = $to }
    }
  }
  @{ error = 'unsupported' }
}
while ($null -ne ($line = [Console]::ReadLine())) {
  try { $reply = Invoke-Request (ConvertFrom-Json -InputObject $line) }
  catch { $reply = @{ error = 'failed'; why = [string]$_.Exception.Message } }
  [Console]::WriteLine((ConvertTo-Json -InputObject $reply -Compress -Depth 4))
}
