# Run ONLY by the operator in a local interactive PowerShell window.
# Check-only by default; no secret values on command lines, in files or output.
[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidateSet('google','yandex')][string]$Provider,
  [Parameter(Mandatory=$true)][string]$Config,
  [Parameter(Mandatory=$true)][string]$WranglerScript,
  [switch]$Install
)
$ErrorActionPreference='Stop'
$Config=(Resolve-Path -LiteralPath $Config).Path
$WranglerScript=(Resolve-Path -LiteralPath $WranglerScript).Path
$check=Join-Path $PSScriptRoot 'release-oauth-preflight.mjs'
$worker='star-catcher-release-api'
$env:WRANGLER_SEND_METRICS='false'
function Check-Stage([switch]$Installed){
  $argsList=@($check,'--config',$Config,'--wrangler',$WranglerScript,'--provider',$Provider)
  if($Installed){$argsList+='--expect-installed'}
  & node.exe @argsList
  if($LASTEXITCODE -ne 0){throw 'Stage preflight failed. Stop; do not overwrite or retry blindly.'}
}
function Reveal-ToMemory([Security.SecureString]$Value){
  $p=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
  try{[Runtime.InteropServices.Marshal]::PtrToStringBSTR($p)}
  finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p)}
}
Check-Stage
if(!$Install){Write-Host 'CHECK ONLY: no secrets changed. Use -Install only after creating the new stage client.';return}
$callback="https://star-catcher-release-api.santacinema.workers.dev/auth/$Provider/callback"
Write-Host "Target: $worker, $Provider only. Both real login flags remain off."
Write-Host "Verify the NEW client in the provider console has ONLY the exact callback: $callback"
Write-Host 'Never reuse an old/production credential. Do not send credentials to a chat.'
$answer=Read-Host "Type INSTALL $($Provider.ToUpperInvariant()) STAGE to authorize this specific new pair"
if($answer -cne "INSTALL $($Provider.ToUpperInvariant()) STAGE"){Write-Host 'Cancelled. No changes.';return}
$idMasked=$null;$secretMasked=$null;$id=$null;$secret=$null;$payload=$null;$map=$null
try{
  $idMasked=Read-Host 'New Client ID (masked)' -AsSecureString
  $secretMasked=Read-Host 'New Client Secret (masked)' -AsSecureString
  $id=Reveal-ToMemory $idMasked
  $secret=Reveal-ToMemory $secretMasked
  if(![regex]::IsMatch($id,'^[\x21-\x7e]{1,255}$') -or ![regex]::IsMatch($secret,'^[\x21-\x7e]{1,512}$')){throw 'Invalid credential format. No change.'}
  if($Provider -eq 'google' -and ![regex]::IsMatch($id,'^[A-Za-z0-9._-]{1,200}\.apps\.googleusercontent\.com$')){throw 'Invalid Google Client ID format. No change.'}
  Check-Stage # re-check after operator input; never replace an existing pair
  $prefix='RELEASE_'+$Provider.ToUpperInvariant()+'_'
  $map=@{};$map[$prefix+'CLIENT_ID']=$id;$map[$prefix+'CLIENT_SECRET']=$secret
  $payload=$map|ConvertTo-Json -Compress
  # Wrangler reads JSON through stdin. Suppress both streams to avoid exposing
  # an unexpected diagnostic; verification below prints only secret-name counts.
  $oldPreference=$ErrorActionPreference;$ErrorActionPreference='Continue'
  try{$payload | & node.exe $WranglerScript secret bulk --config $Config --name $worker 2>&1 | Out-Null;$exitCode=$LASTEXITCODE}
  finally{$ErrorActionPreference=$oldPreference}
  if($exitCode -ne 0){throw 'Secret install did not confirm success. Do not retry; check names only.'}
  Check-Stage -Installed
  Write-Host 'NEW STAGE SECRET PAIR VERIFIED. Provider flags remain disabled.'
}finally{
  if($null -ne $map){$map.Clear()};if($null -ne $idMasked){$idMasked.Dispose()};if($null -ne $secretMasked){$secretMasked.Dispose()}
  $id=$null;$secret=$null;$payload=$null;$map=$null
}
