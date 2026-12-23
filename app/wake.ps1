param([switch]$TestAudio)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$culture=[Globalization.CultureInfo]::GetCultureInfo('en-US')
$engine=[System.Speech.Recognition.SpeechRecognitionEngine]::new($culture)
$spec=Get-Content -Raw (Join-Path $PSScriptRoot 'wake.json') | ConvertFrom-Json
$phrases=[Collections.Generic.List[string]]::new()
foreach($prefix in $spec.wake){$phrases.Add($prefix)}
foreach($cmd in $spec.commands.PSObject.Properties.Value){
  foreach($phrase in $cmd){
    $phrases.Add($phrase)
    foreach($prefix in $spec.wake){$phrases.Add("$prefix $phrase")}
  }
}
# Sound-alikes give the recognizer somewhere else to go. They never wake Potato.
foreach($decoy in $spec.decoys){$phrases.Add($decoy)}
$grammar=[System.Speech.Recognition.GrammarBuilder]::new()
$grammar.Culture=$culture
$grammar.Append([System.Speech.Recognition.Choices]::new($phrases.ToArray()))
$engine.LoadGrammar([System.Speech.Recognition.Grammar]::new($grammar))
try {
 if($TestAudio){
   $voice=[System.Speech.Synthesis.SpeechSynthesizer]::new()
   foreach($text in 'hey potato','hey potato open notepad','open calculator','stop','hey tomato','sweet potato'){
    $stream=[IO.MemoryStream]::new()
    $voice.SetOutputToWaveStream($stream)
    $voice.Speak($text)
    $voice.SetOutputToNull()
    $stream.Position=0
    $engine.SetInputToWaveStream($stream)
    $r=$engine.Recognize()
    Write-Output "$text => $($r.Text) $($r.Confidence)"
    $engine.SetInputToNull()
    $stream.Dispose()
   }
   $voice.Dispose()
   exit
 }
 $engine.SetInputToDefaultAudioDevice()
 [Console]::WriteLine('READY')
 while($true){
   $r=$engine.Recognize([TimeSpan]::FromSeconds(5))
   # The wake words alone only open the microphone, so a softer match will do.
   if($null -ne $r -and $r.Confidence -ge 0.65 -and $spec.wake -contains $r.Text){[Console]::WriteLine('HEARD '+$r.Text);continue}
   # Sure enough to act at 0.85. Between 0.76 and 0.85 Potato only asks again.
   if($null -ne $r -and $r.Confidence -ge 0.85){[Console]::WriteLine('HEARD '+$r.Text)}
   elseif($null -ne $r -and $r.Confidence -ge 0.76){[Console]::WriteLine('UNSURE '+$r.Text)}
 }
} finally {$engine.Dispose()}
