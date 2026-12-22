"""The Windows "Open" window, shown by a short separate process. Prints the chosen paths as JSON."""
import ctypes
import json
import sys
from ctypes import wintypes


class OpenFileName(ctypes.Structure):
    _fields_ = [
        ("lStructSize", wintypes.DWORD), ("hwndOwner", wintypes.HWND), ("hInstance", wintypes.HINSTANCE),
        ("lpstrFilter", ctypes.c_void_p), ("lpstrCustomFilter", ctypes.c_void_p), ("nMaxCustFilter", wintypes.DWORD),
        ("nFilterIndex", wintypes.DWORD), ("lpstrFile", ctypes.c_void_p), ("nMaxFile", wintypes.DWORD),
        ("lpstrFileTitle", ctypes.c_void_p), ("nMaxFileTitle", wintypes.DWORD), ("lpstrInitialDir", wintypes.LPCWSTR),
        ("lpstrTitle", wintypes.LPCWSTR), ("Flags", wintypes.DWORD), ("nFileOffset", wintypes.WORD),
        ("nFileExtension", wintypes.WORD), ("lpstrDefExt", wintypes.LPCWSTR), ("lCustData", ctypes.c_void_p),
        ("lpfnHook", ctypes.c_void_p), ("lpTemplateName", wintypes.LPCWSTR), ("pvReserved", ctypes.c_void_p),
        ("dwReserved", wintypes.DWORD), ("FlagsEx", wintypes.DWORD)]


def split(raw):
    """Windows returns one full path, or a folder followed by several names, separated by zeros."""
    parts = raw.split("\0\0")[0].split("\0")
    if len(parts) < 2:
        return [p for p in parts if p]
    return [parts[0].rstrip("\\") + "\\" + name for name in parts[1:]]


def choose(kinds):
    user = ctypes.windll.user32
    ctypes.windll.shcore.SetProcessDpiAwareness(1)
    user.CreateWindowExW.restype = wintypes.HWND
    user.CreateWindowExW.argtypes = [wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD, *[ctypes.c_int] * 4,
                                     wintypes.HWND, wintypes.HMENU, wintypes.HINSTANCE, ctypes.c_void_p]
    owner = user.CreateWindowExW(0x8, "STATIC", "", 0x80000000, 0, 0, 0, 0, None, None, None, None)  # topmost, never shown
    pattern = ";".join("*" + k for k in kinds)
    filters = ctypes.create_unicode_buffer(f"Videos\0{pattern}\0All files\0*.*\0")
    names = ctypes.create_unicode_buffer(65536)
    ask = OpenFileName(lStructSize=ctypes.sizeof(OpenFileName), hwndOwner=owner, lpstrFilter=ctypes.addressof(filters),
                       nFilterIndex=1, lpstrFile=ctypes.addressof(names), nMaxFile=len(names), lpstrTitle="Choose recordings",
                       Flags=0x80000 | 0x200 | 0x1000 | 0x800 | 0x8 | 0x4)  # explorer, several, must exist, keep folder, no read-only box
    if ctypes.windll.comdlg32.GetOpenFileNameW(ctypes.byref(ask)):
        return split(names[:])
    problem = ctypes.windll.comdlg32.CommDlgExtendedError()
    if problem:
        sys.exit(f"The file window failed with code {problem}.")
    return []


if __name__ == "__main__":
    print(json.dumps(choose(sys.argv[1:])))
