param([string]$Name, [string]$Pitch = '+0%', [string]$Rate = '+0%')
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$s = [System.Speech.Synthesis.SpeechSynthesizer]::new()
# Another Windows language has other voices. The closest one will do.
if ($Name) {
  try { $s.SelectVoice("Microsoft $Name Desktop") }
  catch { try { $s.SelectVoiceByHints($(if ($Name -eq 'Zira') { 'Female' } else { 'Male' })) } catch {} }
}
# Each sound's mouth shape goes out as it is spoken, for Potato's lips.
try {
  Register-ObjectEvent $s VisemeReached -SourceIdentifier viseme | Out-Null
  Register-ObjectEvent $s SpeakCompleted -SourceIdentifier done | Out-Null
  $text = [Security.SecurityElement]::Escape(([Console]::In.ReadToEnd() -replace '[\x00-\x08\x0B\x0C\x0E-\x1F]', ''))
  $s.SpeakSsmlAsync("<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='$($s.Voice.Culture.Name)'><prosody pitch='$Pitch' rate='$Rate'>$text</prosody></speak>") | Out-Null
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
