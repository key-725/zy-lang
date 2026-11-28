/* 中语编辑器启动器
 *
 * 作用：以 --no-sandbox 参数启动同目录的 Electron 主程序。
 * 原因：Chromium 沙箱在受限环境（AppContainer / 受限账户 / 部分远程会话）
 * 无法初始化，会在主进程脚本执行前直接崩溃（退出码 0x80000003），
 * 且无法从 JS 侧规避——必须在进程创建时带上 --no-sandbox。
 *
 * 用法：本程序与 zy-editor-core.exe（原 Electron 程序）放在同一目录。
 */
#define UNICODE
#define _UNICODE
#define WIN32_LEAN_AND_MEAN
#define _CRT_SECURE_NO_WARNINGS
#include <windows.h>
#include <stdio.h>
#include <shellapi.h>

int APIENTRY wWinMain(HINSTANCE hInst, HINSTANCE hPrev, LPWSTR lpCmd, int nShow)
{
    WCHAR **argv;
    int argc = 0;
    (void)hInst; (void)hPrev; (void)lpCmd; (void)nShow;
    argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    if (!argv) return 1;
    WCHAR self[MAX_PATH];
    WCHAR dir[MAX_PATH];
    WCHAR core[MAX_PATH];
    WCHAR cmd[32768];
    WCHAR *slash;
    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    DWORD code = 0;
    int i;
    BOOL 已带参数 = FALSE;

    if (!GetModuleFileNameW(NULL, self, MAX_PATH)) {
        MessageBoxW(NULL, L"无法获取自身路径。", L"中语编辑器", MB_ICONERROR);
        return 1;
    }

    wcscpy(dir, self);
    slash = wcsrchr(dir, L'\\');
    if (slash) *slash = 0;

    /* 真实主程序：同目录 zy-editor-core.exe */
    wcscpy(core, dir);
    wcscat(core, L"\\zy-editor-core.exe");
    if (GetFileAttributesW(core) == INVALID_FILE_ATTRIBUTES) {
        MessageBoxW(NULL,
            L"找不到 zy-editor-core.exe。\n\n请确保它与本程序在同一目录。"
            L"\n（重新运行构建脚本可自动生成完整目录）",
            L"中语编辑器", MB_ICONERROR);
        return 1;
    }

    /* 拼命令行：核心程序 + --no-sandbox + 原有参数 */
    wcscpy(cmd, L"\"");
    wcscat(cmd, core);
    wcscat(cmd, L"\"");
    for (i = 1; i < argc; i++) {
        if (wcscmp(argv[i], L"--no-sandbox") == 0) 已带参数 = TRUE;
    }
    if (!已带参数) wcscat(cmd, L" --no-sandbox");
    for (i = 1; i < argc; i++) {
        wcscat(cmd, L" \"");
        wcscat(cmd, argv[i]);
        wcscat(cmd, L"\"");
    }

    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    ZeroMemory(&pi, sizeof(pi));

    if (!CreateProcessW(core, cmd, NULL, NULL, TRUE, 0, NULL, dir, &si, &pi)) {
        WCHAR msg[512];
        wsprintfW(msg, L"启动失败（错误码 %lu）。", GetLastError());
        MessageBoxW(NULL, msg, L"中语编辑器", MB_ICONERROR);
        return 1;
    }

    WaitForSingleObject(pi.hProcess, INFINITE);
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);
    LocalFree(argv);
    return (int)code;
}
