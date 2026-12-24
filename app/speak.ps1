$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$s = [System.Speech.Synthesis.SpeechSynthesizer]::new()
# Each sound's mouth shape goes out as it is spoken, for Potato's lips.
try {
  Register-ObjectEvent $s VisemeReached -SourceIdentifier viseme | Out-Null
  Register-ObjectEvent $s SpeakCompleted -SourceIdentifier done | Out-Null
  $s.SpeakAsync([Console]::In.ReadToEnd()) | Out-Null
  while ($true) {
    $e = Wait-Event
    Remove-Event -EventIdentifier $e.EventIdentifier
    if ($e.SourceIdentifier -eq 'done') {
      if ($e.SourceEventArgs.Error) { throw $e.SourceEventArgs.Error }
      break
    }
    [Console]::Out.WriteLine([string]$e.SourceEventArgs.Viseme)
  }
} finally {
  # Without this, PowerShell ends with an error code after the last event.
  Get-EventSubscriber | Unregister-Event
  $s.Dispose()
}
