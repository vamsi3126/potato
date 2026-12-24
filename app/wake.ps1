param([string]$TestFolder,[string]$Words,[switch]$Audio)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$culture=[Globalization.CultureInfo]::GetCultureInfo('en-US')
if(!$Words){$Words=Join-Path $PSScriptRoot 'wake.json'}
$spec=Get-Content -Raw -Encoding UTF8 $Words | ConvertFrom-Json
function Join-Items($list){
 ($list | ForEach-Object {'<item>'+[Security.SecurityElement]::Escape($_)+'</item>'}) -join ''
}
$greetings=$spec.wake | ForEach-Object {($_ -split ' ',2)[0]} | Select-Object -Unique
$commands=foreach($cmd in $spec.commands.PSObject.Properties.Value){$cmd}
# Windows only knows the American "potato". The others are how it is said in
# Indian English and Hinglish. Whichever is heard, the text stays "potato".
$names='<item>potato</item>'+(($spec.sounds | ForEach-Object {"<item><token sapi:pron=`"$_`">potato</token></item>"}) -join '')
# Sound-alikes give the recognizer somewhere else to go. They never wake Potato.
$xml=@"
<grammar version="1.0" xml:lang="en-US" root="all" tag-format="semantics/1.0"
 xmlns="http://www.w3.org/2001/06/grammar"
 xmlns:sapi="http://schemas.microsoft.com/Speech/2002/06/SRGSExtensions" sapi:alphabet="x-microsoft-sapi">
<rule id="all" scope="public"><one-of>
 <item><ruleref uri="#wake"/></item>
 <item><ruleref uri="#wake"/> <ruleref uri="#command"/></item>
 <item><ruleref uri="#command"/></item>
 <item><ruleref uri="#decoy"/></item>
</one-of></rule>
<rule id="wake"><one-of>$(Join-Items $greetings)</one-of><one-of>$names</one-of></rule>
<rule id="command"><one-of>$(Join-Items $commands)</one-of></rule>
<rule id="decoy"><one-of>$(Join-Items $spec.decoys)</one-of></rule>
</grammar>
"@
$engine=[System.Speech.Recognition.SpeechRecognitionEngine]::new($culture)
$grammar=[System.Speech.Recognition.SrgsGrammar.SrgsDocument]::new([Xml.XmlReader]::Create([IO.StringReader]::new($xml)))
$engine.LoadGrammar([System.Speech.Recognition.Grammar]::new($grammar))
# Report weak matches too. Get-Heard below decides what counts.
$engine.UpdateRecognizerSetting('CFGConfidenceRejectionThreshold',5)
# This runs all day. Don't let the TV or other people retrain the listener.
$engine.UpdateRecognizerSetting('AdaptationOn',0)
$engine.UpdateRecognizerSetting('PersistedBackgroundAdaptation',0)
# "Hey … Potato" with a short pause is still one phrase.
$engine.EndSilenceTimeout=[TimeSpan]::FromMilliseconds(350)
$engine.EndSilenceTimeoutAmbiguous=[TimeSpan]::FromMilliseconds(550)
function Get-Heard($r){
 $words=$r.Words
 $named=$words.Count -ge 2 -and $words[1].Text -eq 'potato' -and $greetings -contains $words[0].Text
 $wake=if($named){$words[0].Text+' potato'}
 # The wake words alone only open the microphone, so a softer match will do.
 if($wake -and $r.Text -eq $wake){
  if($r.Confidence -ge 0.8 -and $words[1].Confidence -ge 0.8){return "HEARD $wake"}
  return
 }
 # Sure enough to act at 0.85. Between 0.76 and 0.85 Potato only asks again.
 if($r.Confidence -ge 0.85){return 'HEARD '+$r.Text}
 if($r.Confidence -ge 0.76){return 'UNSURE '+$r.Text}
 # The name was clear but the rest was not: wake, and don't guess the command.
 if($wake -and $words[0].Confidence -ge 0.8 -and $words[1].Confidence -ge 0.8){return "HEARD $wake"}
}
# The sound of a phrase, so Potato can check whose voice it was.
function Get-Clip($r){
 if(!$Audio -or !$r.Audio){return ''}
 $memory=[IO.MemoryStream]::new()
 try{$r.Audio.WriteToWaveStream($memory);"`t"+[Convert]::ToBase64String($memory.ToArray())}finally{$memory.Dispose()}
}
# Listen without a break. Asking again and again leaves gaps between phrases.
$null=Register-ObjectEvent $engine SpeechRecognized -SourceIdentifier heard
$null=Register-ObjectEvent $engine RecognizeCompleted -SourceIdentifier ended
function Start-Listening([scriptblock]$each){
 $engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
 while($true){
  $event=Wait-Event
  Remove-Event -EventIdentifier $event.EventIdentifier
  if($event.SourceIdentifier -eq 'ended'){return}
  & $each $event.SourceEventArgs.Result
 }
}
try {
 if($TestFolder){
  # Each recording goes through the same listener as the microphone.
  foreach($file in Get-ChildItem $TestFolder -Filter *.wav | Sort-Object Name){
   $engine.SetInputToWaveFile($file.FullName)
   $script:lines=@()
   Start-Listening {param($r) $script:lines+="$(Get-Heard $r)$(Get-Clip $r) {$($r.Text) $([math]::Round($r.Confidence,2)) @$([math]::Round($r.Audio.AudioPosition.TotalSeconds,1))}"}
   [Console]::WriteLine($file.BaseName+"`t"+($script:lines -join ' ; '))
   $engine.SetInputToNull()
  }
  exit
 }
 $engine.SetInputToDefaultAudioDevice()
 [Console]::WriteLine('READY')
 Start-Listening {param($r) $line=Get-Heard $r; if($line){[Console]::WriteLine($line+(Get-Clip $r))}}
 # Only a lost microphone ends this. Potato starts the listener again.
 exit 1
} finally {$engine.Dispose()}
