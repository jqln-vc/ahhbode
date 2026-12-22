"""The shortcut "Ahhbode Video", and the editor's own place in the taskbar.

The shortcut lies in the folder that was cloned, so it goes away with it. Windows lets only the person pin a program.
The window belongs to Edge or Chrome. Windows groups it with the shortcut because both carry the same ID, and it uses
the command, name, and icon written on the window when the person pins it from the taskbar.
https://learn.microsoft.com/windows/win32/shell/appids
"""
import ctypes
import hashlib
import os
import subprocess
import uuid
from ctypes import POINTER, c_int, c_uint32, c_ushort, c_void_p, c_wchar_p, cast, pointer
from pathlib import Path

import first_run

ROOT = Path(__file__).resolve().parent
NAME = "Ahhbode Video"
PLACE = (ROOT.parent if (ROOT.parent / ".git").exists() else ROOT) / f"{NAME}.lnk"
PROGRAM, WORDS = first_run.TOOLS / "python" / "pythonw.exe", subprocess.list2cmdline([str(ROOT / "desktop.py"), "--update"])
ICON = ROOT / "web" / "icon.ico"
# A shortcut holds the whole path. A moved folder gets another ID, so its window does not join a pin that no longer works.
ID = "Ahhbode.Video." + hashlib.sha256(os.path.normcase(ROOT).encode()).hexdigest()[:12]
COMMAND, ICON_PLACE, TITLE, IDENTITY = 2, 3, 4, 5  # numbers of System.AppUserModel properties in Propkey.h


class Guid(ctypes.Structure):
    _fields_ = [("raw", ctypes.c_ubyte * 16)]

    def __init__(self, text):
        super().__init__((ctypes.c_ubyte * 16)(*uuid.UUID(text).bytes_le))


class Key(ctypes.Structure):
    _fields_ = [("group", Guid), ("number", c_uint32)]


class Value(ctypes.Structure):  # PROPVARIANT with a text
    _fields_ = [("kind", c_ushort), ("spare", c_ushort * 3), ("text", c_wchar_p), ("more", c_void_p)]


LINK, LINK_FACE = "00021401-0000-0000-c000-000000000046", "000214f9-0000-0000-c000-000000000046"
FILE_FACE, STORE_FACE = "0000010b-0000-0000-c000-000000000046", "886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"
APP = "9f4c2855-9f79-4b39-a8d0-e1d42de1d5f3"


def call(thing, number, *words):
    """Call a function of a Windows object by its place in the object's table. An error becomes an OSError."""
    table = cast(thing, POINTER(POINTER(c_void_p))).contents
    return ctypes.WINFUNCTYPE(ctypes.HRESULT, c_void_p, *map(type, words))(table[number])(thing, *words)


def face(thing, kind):
    found = c_void_p()
    call(thing, 0, pointer(Guid(kind)), pointer(found))
    return found


def let_go(*things):
    for thing in things:
        if thing:
            call(thing, 2)


def write(store, number, text):
    call(store, 6, pointer(Key(Guid(APP), number)), pointer(Value(kind=31, text=text)))  # 31: VT_LPWSTR


def read(store, number):
    value = Value()
    call(store, 5, pointer(Key(Guid(APP), number)), pointer(value))
    text = value.text if value.kind == 31 else None
    ctypes.windll.ole32.PropVariantClear(pointer(value))
    return text


def make():
    """Write the shortcut. At every start, so it is right again after the folder was moved."""
    ctypes.windll.ole32.CoInitialize(None)
    link, file, store = c_void_p(), None, None
    create = ctypes.WINFUNCTYPE(ctypes.HRESULT, POINTER(Guid), c_void_p, c_uint32, POINTER(Guid), POINTER(c_void_p))
    create(("CoCreateInstance", ctypes.windll.ole32))(pointer(Guid(LINK)), None, 1, pointer(Guid(LINK_FACE)), pointer(link))
    try:
        call(link, 20, c_wchar_p(str(PROGRAM)))
        call(link, 11, c_wchar_p(WORDS))
        call(link, 9, c_wchar_p(str(ROOT)))
        call(link, 17, c_wchar_p(str(ICON)), c_int(0))
        call(link, 7, c_wchar_p("Gets the newest version and opens the video editor"))
        store = face(link, STORE_FACE)
        write(store, IDENTITY, ID)
        call(store, 7)
        file = face(link, FILE_FACE)
        call(file, 6, c_wchar_p(str(PLACE)), c_int(1))
    finally:
        let_go(file, store, link)


def store_of(window):
    store = c_void_p()
    get = ctypes.WINFUNCTYPE(ctypes.HRESULT, c_void_p, POINTER(Guid), POINTER(c_void_p))(("SHGetPropertyStoreForWindow", ctypes.windll.shell32))
    get(window, pointer(Guid(STORE_FACE)), pointer(store))
    return store


def windows_of(processes):
    """The browser windows of these processes."""
    user, found = ctypes.windll.user32, []

    @ctypes.WINFUNCTYPE(ctypes.c_bool, c_void_p, c_void_p)
    def each(window, _):
        owner, kind = c_uint32(), ctypes.create_unicode_buffer(40)
        user.GetWindowThreadProcessId(c_void_p(window), pointer(owner))
        if owner.value in processes and user.IsWindowVisible(c_void_p(window)):
            user.GetClassNameW(c_void_p(window), kind, 40)
            if kind.value == "Chrome_WidgetWin_1":
                found.append(window)
        return True
    user.EnumWindows(each, None)
    return found


def mark(processes):
    """Give the windows the editor's ID. The browser writes its own when a window opens, so this is asked again and again."""
    for window in windows_of(processes):
        try:
            store = store_of(window)
        except OSError:  # closed in the meantime
            continue
        try:
            if read(store, IDENTITY) != ID:
                write(store, COMMAND, f'"{PROGRAM}" {WORDS}')
                write(store, TITLE, NAME)
                write(store, ICON_PLACE, f"{ICON},0")
                write(store, IDENTITY, ID)  # last, because the taskbar looks at the others when this one changes
        except OSError:
            pass
        finally:
            let_go(store)
