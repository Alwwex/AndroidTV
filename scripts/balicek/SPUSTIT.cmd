@echo off
rem Zkopiruje Televizi do pocitace, udela zastupce na plose a spusti ji.
setlocal
title Televize
set "SYS=%SystemRoot%\System32"
set "CIL=%ProgramData%\Televize"
if not exist "%~dp0Televize\Televize.exe" (
  echo Vedle tohoto souboru chybi slozka Televize. Zkopiruj celou slozku znovu.
  pause
  exit /b 1
)
if exist "%CIL%\Televize.exe" (
  echo Ukoncuji bezici Televizi...
  start "" /wait "%CIL%\Televize.exe" --ukoncit
  for /l %%i in (1,1,40) do (
    "%SYS%\tasklist.exe" /fi "imagename eq Televize.exe" 2>nul | "%SYS%\find.exe" /i "Televize.exe" >nul && "%SYS%\ping.exe" -n 2 127.0.0.1 >nul
  )
)
echo Kopiruji Televizi do pocitace (2,5 GB). Poprve to muze trvat par minut...
"%SYS%\robocopy.exe" "%~dp0Televize" "%CIL%" /E /R:2 /W:2 /NFL /NDL /NJH /NJS
if errorlevel 8 (
  echo.
  echo Kopirovani se nepovedlo. Je na disku C: aspon 12 GB volneho mista?
  pause
  exit /b 1
)
"%SYS%\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Televize.lnk');$s.TargetPath=$env:CIL+'\Televize.exe';$s.WorkingDirectory=$env:CIL;$s.Save()"
echo Spoustim. Flashku uz muzes odpojit.
start "" "%CIL%\Televize.exe"
