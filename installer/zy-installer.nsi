; ---- 由 build-installer.mjs 注入的路径 ----
!define ASSETS "__ASSETS__"
!define DIST "__DIST__"
!define OUT_DIR "__OUT_DIR__"

; ---- 中语（Zy）安装程序 ----

Unicode true
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "x64.nsh"

; ---------- 基本信息 ----------
!define PRODUCT_NAME      "中语"
!define PRODUCT_NAME_CN  "中语（Zy）"
!define PRODUCT_VERSION  "0.2.0"
!define PRODUCT_PUBLISHER "Zy Language Project"
!define PRODUCT_WEB_SITE  "https://github.com/zy-lang"
!define PRODUCT_DIR_REGKEY "Software\Microsoft\Windows\CurrentVersion\App Paths\中语.exe"
!define PRODUCT_UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT_NAME}"

Name "${PRODUCT_NAME_CN}"
OutFile "${OUT_DIR}\中语安装程序-${PRODUCT_VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\Zy"
InstallDirRegKey HKCU "Software\Zy" "InstallDir"
RequestExecutionLevel admin
ShowInstDetails show
ShowUnInstDetails show

; ---------- 图标 ----------
!define MUI_ICON   "${ASSETS}\zy.ico"
!define MUI_UNICON "${ASSETS}\zy.ico"

; ---------- 界面 ----------
!define MUI_ABORTWARNING
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP_NOSTRETCH

; 欢迎页
!insertmacro MUI_PAGE_WELCOME
; 许可页
!define MUI_LICENSEPAGE_TEXT_TOP "请阅读以下说明后继续。"
!insertmacro MUI_PAGE_LICENSE "${ASSETS}\license.txt"
; 组件选择
!insertmacro MUI_PAGE_COMPONENTS
; 目录选择
!insertmacro MUI_PAGE_DIRECTORY
; 安装进度
!insertmacro MUI_PAGE_INSTFILES
; 完成页
!define MUI_FINISHPAGE_RUN "$INSTDIR\中语编辑器\中语编辑器.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动中语编辑器"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

; ---------- 安装段 ----------
Section "核心工具（编译器与编辑器）" SEC_CORE
  SectionIn RO
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File "${DIST}\中语.exe"
  File "${DIST}\中语启动器.exe"
  File "${DIST}\编辑器.exe"
  File "${DIST}\使用说明.txt"
  File "${DIST}\使用说明-编辑器.txt"
  File "${DIST}\zy_rt.h"

  SetOutPath "$INSTDIR\examples"
  File /r "${DIST}\examples\*.*"

  ; 开始菜单
  CreateDirectory "$SMPROGRAMS\中语"
  CreateShortCut "$SMPROGRAMS\中语\中语编辑器.lnk" "$INSTDIR\中语编辑器\中语编辑器.exe" "" "$INSTDIR\中语编辑器\中语编辑器.exe" 0
  CreateShortCut "$SMPROGRAMS\中语\Win32 编辑器.lnk" "$INSTDIR\编辑器.exe" "" "$INSTDIR\编辑器.exe" 0
  CreateShortCut "$SMPROGRAMS\中语\示例目录.lnk" "$INSTDIR\examples"
  CreateShortCut "$SMPROGRAMS\中语\使用说明.lnk" "$INSTDIR\使用说明.txt"
  CreateShortCut "$SMPROGRAMS\中语\卸载 中语.lnk" "$INSTDIR\uninst.exe"

  ; 桌面快捷方式
  CreateShortCut "$DESKTOP\中语编辑器.lnk" "$INSTDIR\中语编辑器\中语编辑器.exe" "" "$INSTDIR\中语编辑器\中语编辑器.exe" 0

  ; 注册表
  WriteRegStr HKCU "Software\Zy" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${PRODUCT_DIR_REGKEY}" "" "$INSTDIR\中语.exe"
  WriteRegStr HKCU "${PRODUCT_UNINST_KEY}" "DisplayName" "${PRODUCT_NAME_CN}"
  WriteRegStr HKCU "${PRODUCT_UNINST_KEY}" "DisplayVersion" "${PRODUCT_VERSION}"
  WriteRegStr HKCU "${PRODUCT_UNINST_KEY}" "Publisher" "${PRODUCT_PUBLISHER}"
  WriteRegStr HKCU "${PRODUCT_UNINST_KEY}" "URLInfoAbout" "${PRODUCT_WEB_SITE}"
  WriteRegStr HKCU "${PRODUCT_UNINST_KEY}" "DisplayIcon" "$INSTDIR\中语编辑器\中语编辑器.exe"
  WriteRegStr HKCU "${PRODUCT_UNINST_KEY}" "UninstallString" '"$INSTDIR\uninst.exe"'
  WriteRegDWORD HKCU "${PRODUCT_UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${PRODUCT_UNINST_KEY}" "NoRepair" 1

  ; 写入卸载程序
  WriteUninstaller "$INSTDIR\uninst.exe"
SectionEnd

Section "Electron 编辑器（图形界面，约 240 MB）" SEC_ELECTRON
  SetOutPath "$INSTDIR\中语编辑器"
  File /r /x userdata "${DIST}\中语编辑器-win32-x64\*.*"
SectionEnd

Section "添加到系统 PATH（命令行可直接用 中语）" SEC_PATH
  ReadRegStr $0 HKCU "Environment" "Path"
  WriteRegStr HKCU "Software\Zy" "PreviousPath" "$0"
  WriteRegDWORD HKCU "Software\Zy" "AddedPath" 1
  StrCmp $0 "" 0 path_append
    WriteRegStr HKCU "Environment" "Path" "$0;$INSTDIR"
    Goto path_done
  path_append:
    WriteRegStr HKCU "Environment" "Path" "$INSTDIR"
  path_done:
SectionEnd

; ---------- 组件说明 ----------
!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SEC_CORE} "中语编译器、命令行工具，以及轻量的 Win32 编辑器。必装。"
  !insertmacro MUI_DESCRIPTION_TEXT ${SEC_ELECTRON} "基于 Electron 的图形化编辑器，界面更现代，体积较大。"
  !insertmacro MUI_DESCRIPTION_TEXT ${SEC_PATH} "安装后可在任意命令行窗口直接运行「中语 run 程序.zy」。"
!insertmacro MUI_FUNCTION_DESCRIPTION_END

; ---------- 卸载段 ----------
Section "Uninstall"
  ; 只从卸载器自身确认安装根目录，避免异常 $INSTDIR 导致误删用户目录。
  StrLen $0 $INSTDIR
  IntCmp $0 4 0 uninst_bad_dir uninst_path_ok
  uninst_path_ok:
    StrCmp $EXEPATH "$INSTDIR\uninst.exe" 0 uninst_bad_dir
    Goto uninst_path_valid
  uninst_bad_dir:
    MessageBox MB_ICONSTOP|MB_OK "无法验证安装目录，已停止卸载。"
    Abort
  uninst_path_valid:

  ; 卸载器的当前目录若位于安装树内，会锁住目录并导致 RMDir 失败。
  SetOutPath "$TEMP"

  Delete /REBOOTOK "$INSTDIR\中语.exe"
  Delete /REBOOTOK "$INSTDIR\中语启动器.exe"
  Delete /REBOOTOK "$INSTDIR\编辑器.exe"
  Delete /REBOOTOK "$INSTDIR\使用说明.txt"
  Delete /REBOOTOK "$INSTDIR\使用说明-编辑器.txt"
  Delete /REBOOTOK "$INSTDIR\zy_rt.h"

  ; 仅递归删除安装器创建的子目录；/REBOOTOK 处理仍被进程占用的文件。
  RMDir /r /REBOOTOK "$INSTDIR\examples"
  RMDir /r /REBOOTOK "$INSTDIR\中语编辑器"
  Delete /REBOOTOK "$INSTDIR\uninst.exe"
  ; 根目录不做递归删除，仅在已空时移除（必要时重启后移除）。
  RMDir /REBOOTOK "$INSTDIR"

  Delete "$SMPROGRAMS\中语\中语编辑器.lnk"
  Delete "$SMPROGRAMS\中语\Win32 编辑器.lnk"
  Delete "$SMPROGRAMS\中语\示例目录.lnk"
  Delete "$SMPROGRAMS\中语\使用说明.lnk"
  Delete "$SMPROGRAMS\中语\卸载 中语.lnk"
  RMDir "$SMPROGRAMS\中语"
  Delete "$DESKTOP\中语编辑器.lnk"

  DeleteRegKey HKCU "${PRODUCT_UNINST_KEY}"
  DeleteRegKey HKCU "${PRODUCT_DIR_REGKEY}"
  ; 仅当 PATH 仍与安装器写入的值一致时恢复，保留用户后来添加的路径。
  ReadRegDWORD $1 HKCU "Software\Zy" "AddedPath"
  IntCmp $1 1 0 path_keep path_keep
  ReadRegStr $0 HKCU "Environment" "Path"
  ReadRegStr $2 HKCU "Software\Zy" "PreviousPath"
  StrCmp $2 "" path_expect_only path_expect_append
  path_expect_only:
    StrCmp $0 "$INSTDIR" 0 path_keep
    DeleteRegValue HKCU "Environment" "Path"
    Goto path_keep
  path_expect_append:
    StrCmp $0 "$2;$INSTDIR" 0 path_keep
    WriteRegStr HKCU "Environment" "Path" "$2"
  path_keep:
  DeleteRegKey HKCU "Software\Zy"
SectionEnd
