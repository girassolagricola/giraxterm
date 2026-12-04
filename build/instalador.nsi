; Instalador do GiraXterm para build local (Linux/macOS com makensis nativo).
; No GitHub Actions o instalador é gerado pelo próprio electron-builder (mesmo GUID e pasta),
; então as duas versões se atualizam entre si.
Unicode true
ManifestDPIAware true
!include "MUI2.nsh"
!include "FileFunc.nsh"

!define APPNAME "GiraXterm"
!define APPID "br.com.girassolagricola.giraxterm"
!define GUID "78d7ab0e-1ad0-5108-be4d-4757d725e0b6"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${GUID}"
!define INSTKEY "Software\${GUID}"
!ifndef VERSAO
  !define VERSAO "0.0.0"
!endif
!ifndef ORIGEM
  !define ORIGEM "../dist/win-unpacked"
!endif

Name "${APPNAME}"
OutFile "../dist/GiraXterm-Setup-${VERSAO}.exe"
InstallDir "$LOCALAPPDATA\Programs\giraxterm"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "GiraXterm ${VERSAO}"
VIProductVersion "${VERSAO}.0"
VIAddVersionKey "ProductName" "GiraXterm"
VIAddVersionKey "FileDescription" "Instalador do GiraXterm"
VIAddVersionKey "CompanyName" "Girassol Agrícola"
VIAddVersionKey "FileVersion" "${VERSAO}"
VIAddVersionKey "ProductVersion" "${VERSAO}"
VIAddVersionKey "LegalCopyright" "Girassol Agrícola"

!define MUI_ICON "../assets/icon.ico"
!define MUI_UNICON "../assets/icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\GiraXterm.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir o GiraXterm agora"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "PortugueseBR"

Section "GiraXterm"
  DetailPrint "Fechando o GiraXterm se estiver aberto…"
  nsExec::Exec 'taskkill /F /IM GiraXterm.exe'
  Sleep 1000
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources"
  File /r "${ORIGEM}/*.*"
  WriteUninstaller "$INSTDIR\Uninstall GiraXterm.exe"

  CreateShortcut "$SMPROGRAMS\GiraXterm.lnk" "$INSTDIR\GiraXterm.exe"
  CreateShortcut "$DESKTOP\GiraXterm.lnk" "$INSTDIR\GiraXterm.exe"

  WriteRegStr HKCU "${INSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${INSTKEY}" "ShortcutName" "GiraXterm"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "GiraXterm ${VERSAO}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSAO}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Girassol Agrícola"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\GiraXterm.exe,0"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall GiraXterm.exe" /currentuser'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall GiraXterm.exe" /currentuser /S'
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" "$0"
SectionEnd

Function .onInstSuccess
  IfSilent 0 +2
    Exec '"$INSTDIR\GiraXterm.exe"'
FunctionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM GiraXterm.exe'
  Sleep 800
  Delete "$SMPROGRAMS\GiraXterm.lnk"
  Delete "$DESKTOP\GiraXterm.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APPID}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "GiraXterm"
  DeleteRegKey HKCU "${UNKEY}"
  DeleteRegKey HKCU "${INSTKEY}"
  RMDir /r "$INSTDIR"
  ; as configurações (%APPDATA%\GiraXterm) e o vault do Obsidian são preservados
SectionEnd
