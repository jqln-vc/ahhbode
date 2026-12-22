; The Windows installer. Built by packaging/build.py. The name and icon are placeholders until the final ones exist.
#define Name "Video editor"

[Setup]
; Never change AppId: it is how a newer installer finds and updates the older one.
AppId={{6C0B7B0E-52C6-4C39-9E0F-6B1D7A9F2C41}
AppName={#Name}
AppVersion={#Version}
AppVerName={#Name} {#Version}
VersionInfoVersion={#Version}
; For this person only, so Windows does not ask for an administrator password.
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\Video editor
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
MinVersion=10.0.17763
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
AppMutex=VideoEditorIsOpen
SetupIconFile=..\web\icon.ico
UninstallDisplayIcon={app}\editor\web\icon.ico
UninstallDisplayName={#Name}
ShowLanguageDialog=auto
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
OutputDir=..\dist
OutputBaseFilename=VideoEditorSetup

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "uk"; MessagesFile: "compiler:Languages\Ukrainian.isl"
Name: "pt"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[CustomMessages]
en.AlsoData=Also delete your projects, previews, and downloaded speech models? Your recordings and finished videos are never deleted.
uk.AlsoData=Видалити також ваші проєкти, попередні перегляди та завантажені мовні моделі? Ваші записи та готові відео ніколи не видаляються.
pt.AlsoData=Excluir também seus projetos, prévias e modelos de fala baixados? Suas gravações e vídeos prontos nunca são excluídos.

[InstallDelete]
; Files of an older version that the new one no longer has.
Type: filesandordirs; Name: "{app}\editor"
Type: filesandordirs; Name: "{app}\python"

[Files]
Source: "..\build\app\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\editor\desktop.py"""; WorkingDir: "{app}\editor"; IconFilename: "{app}\editor\web\icon.ico"
Name: "{autodesktop}\{#Name}"; Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\editor\desktop.py"""; WorkingDir: "{app}\editor"; IconFilename: "{app}\editor\web\icon.ico"

[Run]
Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\editor\desktop.py"""; WorkingDir: "{app}\editor"; Description: "{cm:LaunchProgram,{#Name}}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}\editor"
Type: filesandordirs; Name: "{app}\python"

[Code]
procedure CurUninstallStepChanged(Step: TUninstallStep);
begin
  if (Step = usPostUninstall) and DirExists(ExpandConstant('{localappdata}\VideoEditor')) then
    if SuppressibleMsgBox(CustomMessage('AlsoData'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
      DelTree(ExpandConstant('{localappdata}\VideoEditor'), True, True, True);
end;
