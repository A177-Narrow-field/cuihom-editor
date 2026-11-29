; 工匠台配方编辑器 —— Windows 安装包脚本（Inno Setup 6）
;
; 不要直接双击编译：版本号要从 版本.py 读，用
;     python 打包安装包.py
; 它会先跑 打包exe.py 出 dist\配方编辑器\，再调 ISCC 把这个脚本编成安装包。
;
; 装给当前用户（PrivilegesRequired=lowest），所以不需要管理员权限，
; 默认落在 %LOCALAPPDATA%\Programs，安装位置在向导里可以改；
; 卸载会连配置和启动日志一起清掉，见文件末尾 [UninstallDelete]。

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef AppVersion4
  #define AppVersion4 "0.0.0.0"
#endif

[Setup]
; AppId 决定了"这是不是同一个程序"，升级时别改，否则装出两份
AppId={{2F6C1A87-59B3-4D7E-9C41-8A0B7E2D5F13}
AppName=工匠台配方编辑器
AppVersion={#AppVersion}
AppVerName=工匠台配方编辑器 {#AppVersion}
AppPublisher=A177-Narrow-field
AppPublisherURL=https://github.com/A177-Narrow-field/cuihom-recipe-editor
AppSupportURL=https://github.com/A177-Narrow-field/cuihom-recipe-editor/issues
AppUpdatesURL=https://github.com/A177-Narrow-field/cuihom-recipe-editor/releases

; 安装包自己的文件属性，右键看得到
VersionInfoVersion={#AppVersion4}
VersionInfoProductName=工匠台配方编辑器
VersionInfoProductVersion={#AppVersion4}
VersionInfoDescription=工匠台配方编辑器 {#AppVersion} 安装包
VersionInfoCompany=A177-Narrow-field

; 当前用户安装：不弹 UAC，卸载时也能清掉自己那份 %APPDATA% 配置
PrivilegesRequired=lowest
; 安装位置可以改；升级时默认沿用上次选的地方
DisableDirPage=no
UsePreviousAppDir=yes
DefaultDirName={localappdata}\Programs\Cuihom配方编辑器
DefaultGroupName=Cuihom配方编辑器
DisableProgramGroupPage=yes
AllowNoIcons=yes

ArchitecturesAllowed=x64compatible
MinVersion=10.0

OutputDir=..\..\dist_installer
OutputBaseFilename=配方编辑器_v{#AppVersion}_安装包
SetupIconFile=..\app.ico
UninstallDisplayIcon={app}\配方编辑器.exe
UninstallDisplayName=工匠台配方编辑器 {#AppVersion}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
; 装的时候如果编辑器正开着，让安装程序先把它关掉，别让文件占用卡住
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "cn"; MessagesFile: "ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "附加快捷方式："; Flags: checkedonce

[Files]
Source: "..\..\dist\配方编辑器\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\README.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\CHANGELOG.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\工匠台配方编辑器"; Filename: "{app}\配方编辑器.exe"
Name: "{group}\卸载 工匠台配方编辑器"; Filename: "{uninstallexe}"
Name: "{autodesktop}\工匠台配方编辑器"; Filename: "{app}\配方编辑器.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\配方编辑器.exe"; Description: "立即运行 工匠台配方编辑器"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; 卸载要"一点不剩"，所以以下几样运行时产物也列进来：
;   _internal        打包自带的运行时目录（整个是我们的）
;   %APPDATA%、%LOCALAPPDATA% 下的配置与启动日志
;   %TEMP% 里选文件夹剩下的临时文件
Type: filesandordirs; Name: "{app}\_internal"
Type: filesandordirs; Name: "{userappdata}\Cuihom配方编辑器"
Type: filesandordirs; Name: "{localappdata}\Cuihom配方编辑器"
Type: files; Name: "{tmp}\cuihom_pick_*"
Type: dirifempty; Name: "{app}"

[Code]
// 窗口模式靠 Microsoft Edge WebView2（Win11 自带，Win10 基本都有）。
// 缺了只是窗口打不开、还能用浏览器版，所以只提示，不拦着装。
//
// 注意两个坑：
//   1. 32 位的安装程序读 HKLM\SOFTWARE 会自动映射到 WOW6432Node，路径里别再写一遍，
//      写了就永远查不到，好机器也会被当成"没装"。
//   2. 这里要用 SuppressibleMsgBox，普通 MsgBox 不认 /SUPPRESSMSGBOXES，
//      静默安装会被一个没人点的对话框卡住。
function WebView2Version(): String;
var
  Value: String;
begin
  Result := '';
  if RegQueryStringValue(HKLM, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Value) then
    Result := Value;
  if (Result = '') and RegQueryStringValue(HKCU, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Value) then
    Result := Value;
  if Result = '0.0.0.0' then
    Result := '';
end;

function InitializeSetup(): Boolean;
begin
  Result := True;
  if WebView2Version() = '' then
    SuppressibleMsgBox('没检测到 Microsoft Edge WebView2 运行时。' + #13#10 +
      '编辑器是套在 WebView2 里的，缺了它会打不开窗口。' + #13#10 + #13#10 +
      'Win11 自带；Win10 装了 Edge 一般就有，缺的话去微软官网装 Evergreen 运行时。',
      mbInformation, MB_OK, IDOK);
end;
