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
    (void)hInst; (void)hPrev; (void)nShow;
    WCHAR self[MAX_PATH];
    WCHAR dir[MAX_PATH];
    WCHAR core[MAX_PATH];
    WCHAR cmd[32768];
    WCHAR *slash;
    WCHAR *p;
    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    DWORD code = 0;
    BOOL hasNS = FALSE;

    if (!GetModuleFileNameW(NULL, self, MAX_PATH)) {
        MessageBoxW(NULL, L"\u65E0\u6CD5\u83B7\u53D6\u81EA\u8EAB\u8DEF\u5F84\u3002", L"\u4E2D\u8BED\u7F16\u8F91\u5668", MB_ICONERROR);
        return 1;
    }

    wcscpy(dir, self);
    slash = wcsrchr(dir, L'\\');
    if (slash) *slash = 0;

    wcscpy(core, dir);
    wcscat(core, L"\\zy-editor-core.exe");
    if (GetFileAttributesW(core) == INVALID_FILE_ATTRIBUTES) {
        MessageBoxW(NULL, L"\u627E\u4E0D\u5230 zy-editor-core.exe", L"\u4E2D\u8BED\u7F16\u8F91\u5668", MB_ICONERROR);
        return 1;
    }

    /* 拼命令行："core" + 原始参数 */
    wcscpy(cmd, L"\"");
    wcscat(cmd, core);
    wcscat(cmd, L"\"");

    p = lpCmd;
    while (*p == L' ' || *p == L'\t') p++;
    if (*p == L'\"') { p++; while (*p && *p != L'\"') p++; if (*p == L'\"') p++; }
    else { while (*p && *p != L' ' && *p != L'\t') p++; }
    while (*p == L' ' || *p == L'\t') p++;

    /* 逐个参数加引号转发，避免含空格的路径被拆开。 */
    {
        WCHAR 段[32768];
        int i = 0;
        while (TRUE) {
            if (*p == L'\0' || *p == L' ') {
                if (i > 0) {
                    段[i] = L'\0';
                    if (wcsstr(段, L"--no-sandbox")) hasNS = TRUE;
                    wcscat(cmd, L" \"");
                    wcscat(cmd, 段);
                    wcscat(cmd, L"\"");
                    i = 0;
                }
                if (*p == L'\0') break;
            } else if (i < 32767) {
                段[i++] = *p;
            }
            p++;
        }
    }

    if (!hasNS) wcscat(cmd, L" --no-sandbox");
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    ZeroMemory(&pi, sizeof(pi));
    SetEnvironmentVariableW(L"ELECTRON_RUN_AS_NODE", NULL);

    if (!CreateProcessW(core, cmd, NULL, NULL, FALSE, 0, NULL, dir, &si, &pi)) {
        WCHAR msg[512];
        wsprintfW(msg, L"\u542F\u52A8\u5931\u8D25\uFF08\u9519\u8BEF\u7801 %lu\uFF09\u3002", GetLastError());
        MessageBoxW(NULL, msg, L"\u4E2D\u8BED\u7F16\u8F91\u5668", MB_ICONERROR);
        return 1;
    }

    WaitForSingleObject(pi.hProcess, INFINITE);
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);
    return (int)code;
}
