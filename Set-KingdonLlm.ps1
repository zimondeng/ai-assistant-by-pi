#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'
$scope = [EnvironmentVariableTarget]::Machine
$urlName = 'KINGDON_LLM_BASE_URL'
$keyName = 'KINGDON_LLM_API_KEY'
$oldUrl = [Environment]::GetEnvironmentVariable($urlName, $scope)
$oldKey = [Environment]::GetEnvironmentVariable($keyName, $scope)
if ($oldUrl -or $oldKey) {
    if ((Read-Host 'Replace existing machine settings? Type YES to continue') -cne 'YES') { return }
}
$endpoint = (Read-Host 'OpenAI-compatible base URL (include /v1 if required)').Trim()
$uri = $endpoint -as [uri]
if (!$uri.IsAbsoluteUri -or $uri.Scheme -notin @('http','https') -or $uri.UserInfo -or $uri.Query -or $uri.Fragment) {
    throw 'Expected an HTTP(S) URL without credentials, query or fragment.'
}
$secret = Read-Host 'API key (machine variables are readable by all local users)' -AsSecureString
try {
    $value = [Net.NetworkCredential]::new('', $secret).Password.Trim()
    if (!$value) { throw 'API key is required.' }
    try {
        [Environment]::SetEnvironmentVariable($urlName, $endpoint, $scope)
        [Environment]::SetEnvironmentVariable($keyName, $value, $scope)
        if ([Environment]::GetEnvironmentVariable($urlName,$scope) -cne $endpoint -or
            [Environment]::GetEnvironmentVariable($keyName,$scope) -cne $value) {
            throw 'Settings verification failed.'
        }
    } catch {
        [Environment]::SetEnvironmentVariable($urlName, $oldUrl, $scope)
        [Environment]::SetEnvironmentVariable($keyName, $oldKey, $scope)
        throw
    }
    Write-Host 'Machine settings verified. Restart your terminal and API server.'
} finally {
    $secret.Dispose()
    $value = $null
    $oldKey = $null
}
