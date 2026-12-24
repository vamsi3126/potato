# Reads from Windows whether a browser's video is playing, and pauses or resumes
# it without a click. Never reads what is playing. One JSON request per line.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]
function Wait-Result($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  if (-not $task.Wait(2000)) { throw 'timeout' }
  $task.Result
}
$type = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$manager = Wait-Result ($type::RequestAsync()) $type
while ($null -ne ($line = [Console]::ReadLine())) {
  try {
    $request = ConvertFrom-Json -InputObject $line
    $sessions = @($manager.GetSessions() | Where-Object { $_.SourceAppUserModelId -match $request.app })
    if ($sessions.Count -and $request.op -eq 'pause') {
      foreach ($s in $sessions) { [void](Wait-Result ($s.TryPauseAsync()) ([bool])) }
    } elseif ($sessions.Count -and $request.op -eq 'play') {
      [void](Wait-Result ($sessions[0].TryPlayAsync()) ([bool]))
    }
    $states = @($sessions | ForEach-Object { [string]$_.GetPlaybackInfo().PlaybackStatus })
    [Console]::WriteLine((ConvertTo-Json -InputObject @{ states = $states } -Compress))
  } catch {
    [Console]::WriteLine('{"states":[]}')
  }
}
