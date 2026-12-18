@echo off
chcp 65001 >nul
title Configurar Impresion Directa - Sistema de Gestion de Entregas

echo ========================================================
echo   CONFIGURACION DE IMPRESION DIRECTA (SIN PANTALLA)
echo   Sistema de Gestion de Entregas
echo ========================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$appUrl = 'https://entrega-de-sandwich.vercel.app';" ^
  "$chromePaths = @(" ^
  "  \"$env:ProgramFiles\Google\Chrome\Application\chrome.exe\"," ^
  "  \"${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe\"," ^
  "  \"$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe\"," ^
  "  \"$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe\"," ^
  "  \"${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe\"" ^
  ");" ^
  "$browserExe = $chromePaths | Where-Object { Test-Path $_ } | Select-Object -First 1;" ^
  "if (-not $browserExe) { Write-Host 'ERROR: No se encontro Google Chrome ni Microsoft Edge.' -ForegroundColor Red; exit 1 };" ^
  "Write-Host ('Navegador detectado: ' + $browserExe) -ForegroundColor Cyan;" ^
  "try {" ^
  "  Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Windows' -Name 'LegacyDefaultPrinterMode' -Value 1 -Type DWord -ErrorAction SilentlyContinue;" ^
  "  $printers = @(Get-CimInstance -ClassName Win32_Printer -ErrorAction Stop);" ^
  "  $posPrinters = @($printers | Where-Object { $_.Name -match 'POS|80|THERMAL|TICKET' });" ^
  "  if ($posPrinters.Count -eq 1) {" ^
  "    $target = $posPrinters[0];" ^
  "    Invoke-CimMethod -InputObject $target -MethodName SetDefaultPrinter | Out-Null;" ^
  "    Write-Host ('Impresora predeterminada configurada: ' + $target.Name) -ForegroundColor Green;" ^
  "  } elseif ($printers.Count -gt 0) {" ^
  "    Write-Host ''; Write-Host 'Impresoras instaladas:' -ForegroundColor Yellow;" ^
  "    for ($i = 0; $i -lt $printers.Count; $i++) {" ^
  "      $def = if ($printers[$i].Default) { ' [ACTUAL PREDETERMINADA]' } else { '' };" ^
  "      Write-Host ('  [' + ($i + 1) + '] ' + $printers[$i].Name + $def);" ^
  "    }" ^
  "    $sel = Read-Host 'Ingrese el numero de la impresora termica (ej: POS-80C) o Enter para mantener la actual';" ^
  "    if ($sel -match '^\d+$' -and [int]$sel -ge 1 -and [int]$sel -le $printers.Count) {" ^
  "      $chosen = $printers[[int]$sel - 1];" ^
  "      Invoke-CimMethod -InputObject $chosen -MethodName SetDefaultPrinter | Out-Null;" ^
  "      Write-Host ('Impresora predeterminada configurada: ' + $chosen.Name) -ForegroundColor Green;" ^
  "    }" ^
  "  }" ^
  "} catch { Write-Host 'Aviso: Verifique en Windows que POS-80C sea su impresora predeterminada.' -ForegroundColor Yellow };" ^
  "$profileDir = Join-Path $env:LOCALAPPDATA 'SistemaEntregasPOS';" ^
  "$desktop = [Environment]::GetFolderPath('Desktop');" ^
  "$shortcutPath = Join-Path $desktop 'Sistema de Entregas (Impresion Directa).lnk';" ^
  "$wsh = New-Object -ComObject WScript.Shell;" ^
  "$sc = $wsh.CreateShortcut($shortcutPath);" ^
  "$sc.TargetPath = $browserExe;" ^
  "$sc.Arguments = \"--user-data-dir=`\"$profileDir`\" --kiosk-printing --app=$appUrl\";" ^
  "$sc.IconLocation = \"$browserExe,0\";" ^
  "$sc.Description = 'Abrir Sistema de Gestion de Entregas con impresion directa en 1 clic';" ^
  "$sc.Save();" ^
  "Write-Host '';" ^
  "Write-Host 'LISTO! Se creo en el Escritorio el acceso directo:' -ForegroundColor Green;" ^
  "Write-Host ('  -> ' + $shortcutPath) -ForegroundColor White;" ^
  "Write-Host '';" ^
  "Write-Host 'Al abrir la app desde ese icono, el boton de imprimir enviara el ticket directo a la impresora sin abrir ninguna pantalla.' -ForegroundColor Cyan;"

echo.
pause
