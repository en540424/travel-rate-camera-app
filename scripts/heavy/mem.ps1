$os = Get-CimInstance Win32_OperatingSystem
$all = @(Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object { $_.ExecutablePath -match 'ms-playwright' -or ($_.Name -match 'chrome|msedge|firefox' -and $_.CommandLine -match '--headless') })
"{0} free {1:N2} GB / headless {2}" -f (Get-Date -Format HH:mm:ss), ($os.FreePhysicalMemory/1MB), $all.Count
