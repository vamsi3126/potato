param([switch]$Speak, [switch]$Audio)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
if ($Speak) {
    $speaker = [System.Speech.Synthesis.SpeechSynthesizer]::new()
    try { $speaker.Speak([Console]::ReadLine()) } finally { $speaker.Dispose() }
    exit
}
$engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new([Globalization.CultureInfo]::GetCultureInfo('en-US'))
try {
    $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
    $engine.SetInputToDefaultAudioDevice()
    [Console]::WriteLine('READY')
    while ($true) {
        $r = $engine.Recognize([TimeSpan]::FromSeconds(4))
        if ($null -ne $r -and $r.Confidence -ge 0.50) {
            $clip = ''
            if ($Audio -and $r.Audio) {
                $memory = [IO.MemoryStream]::new()
                $r.Audio.WriteToWaveStream($memory)
                $clip = "`t" + [Convert]::ToBase64String($memory.ToArray())
                $memory.Dispose()
            }
            [Console]::WriteLine('TEXT ' + $r.Text + $clip)
        }
    }
} finally { $engine.Dispose() }
