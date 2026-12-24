# pid, parent pid, headless browser flag only (never prints command lines)
Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object {
  $h = ($_.ExecutablePath -match 'ms-playwright') -or ($_.Name -match 'chrome|msedge|firefox' -and $_.CommandLine -match '--headless')
  "{0} {1} {2}" -f $_.ProcessId, $_.ParentProcessId, [int][bool]$h
}
