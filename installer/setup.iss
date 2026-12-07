; Inno Setup script for the installed copy (Windows, per user, no admin rights needed).
; Build (CI, release.yml): installer\build\ holds node\node.exe, server\ (= .output\server),
; public\ (= .output\public), sample_data\ and launcher.mjs.
;   iscc /DAppVersion=1.0.0 installer\setup.iss   →  installer\Output\PriceChangeExplainerExtended-Setup-<version>.exe
; Data stays in %APPDATA%\PriceChangeExplainerExtended (database, backups, settings with the AI key, logs).

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif

[Setup]
AppId={{9A3D6C2E-41F7-4B8A-8E1D-7C5B2F90A4E3}
AppName=Price Change Explainer Extended
AppVersion={#AppVersion}
AppPublisher=Price Change Explainer (capstone project)
DefaultDirName={localappdata}\Programs\PriceChangeExplainerExtended
DefaultGroupName=Price Change Explainer Extended
PrivilegesRequired=lowest
OutputDir=Output
OutputBaseFilename=PriceChangeExplainerExtended-Setup-{#AppVersion}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
LicenseFile=..\LICENSE
UninstallDisplayName=Price Change Explainer Extended

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"

[Files]
Source: "build\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{group}\Price Change Explainer Extended"; Filename: "{app}\node\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"
Name: "{group}\Uninstall Price Change Explainer Extended"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Price Change Explainer Extended"; Filename: "{app}\node\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\node\node.exe"; Parameters: """{app}\launcher.mjs"""; WorkingDir: "{app}"; Description: "Start Price Change Explainer Extended now"; Flags: nowait postinstall skipifsilent

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: string;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    DataDir := ExpandConstant('{userappdata}\PriceChangeExplainerExtended');
    { A silent uninstall (scripts, IT tools, updates) never deletes the user's data. }
    if DirExists(DataDir) and not UninstallSilent() then
      if SuppressibleMsgBox('Also remove my data (database, backups, settings with the AI key, logs) in ' + DataDir + '?',
                mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
        DelTree(DataDir, True, True, True);
  end;
end;
