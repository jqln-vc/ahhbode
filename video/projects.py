"""Projects, saved as small files on this computer.

`project.json` is the open project, exactly where earlier versions of the editor keep it. `projects` holds a file for
every project, the open one included, and `open.json` says which one that is.
"""
import json
import os
import re
import threading
import time
import uuid

import extras

FOLDER = extras.DATA
LOCK = threading.RLock()


def path_of(name):
    return FOLDER / "projects" / f"{name}.json"


def read(path):
    """The content of a saved file, or None when it is missing or damaged."""
    try:
        found = json.loads(path.read_text(encoding="utf-8"))
        return found if isinstance(found, dict) else None
    except (OSError, ValueError):
        return None


def write(path, content):
    """Write beside the file and swap, so a crash never leaves half a project."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".new")
    part.write_text(json.dumps(content), encoding="utf-8")
    for tries_left in (3, 2, 1, 0):
        try:
            return os.replace(part, path)
        except PermissionError:  # on Windows, a virus scanner may hold the file for a moment
            if not tries_left:
                raise
            time.sleep(.1)


def valid(name):
    return isinstance(name, str) and re.fullmatch(r"[0-9a-f]{10}", name) is not None


def open_id():
    found = (read(path_of("open")) or {}).get("id")
    return found if valid(found) else None


def current():
    """The open project with its id, or None on the first start."""
    with LOCK:
        name = open_id()
        project = read(FOLDER / "project.json") or (read(path_of(name)) if name else None)
        if project is None:
            return None
        if not name:  # saved by an earlier version, which knew only one project
            name = uuid.uuid4().hex[:10]
            write(path_of("open"), {"id": name})
        project["id"] = name
        if read(path_of(name)) != project:
            write(path_of(name), project)
        return project


def save(project):
    with LOCK:
        name = project.get("id")
        if not valid(name):
            name = open_id()
        if not name:
            name = uuid.uuid4().hex[:10]
            write(path_of("open"), {"id": name})
        project = {**project, "id": name}
        if name == open_id():
            write(FOLDER / "project.json", project)
        elif not path_of(name).exists():  # a late save of a project that was just removed
            return {"id": name}
        write(path_of(name), project)
        return {"id": name}


def everything():
    folder = FOLDER / "projects"
    found = [(path, read(path)) for path in folder.glob("*.json") if valid(path.stem)] if folder.exists() else []
    return sorted(((path, project) for path, project in found if project), key=lambda one: -one[0].stat().st_mtime)


def summary(path, project):
    segs = [s for s in project.get("segs") or [] if isinstance(s, dict)]
    first = segs[0] if segs else None
    return {"id": path.stem, "name": str(project.get("name") or "Untitled film"), "changed": path.stat().st_mtime,
            "seconds": sum(s["out"] - s["in"] for s in segs), "shorts": len(project.get("shorts") or []),
            "picture": first and {"m": first["m"], "at": first["in"] + min(2, (first["out"] - first["in"]) / 2)}}


def free_name(wish):
    """The wished name, with a number when another project already has it."""
    taken, name, number = {project.get("name") for _, project in everything()}, wish, 2
    while name in taken:
        name, number = f"{wish} {number}", number + 1
    return name


def switch(name, project):
    """Open a project. The one before stays in the list, unless nothing was ever put into it."""
    before = open_id()
    write(path_of("open"), {"id": name})
    write(FOLDER / "project.json", project)
    left = read(path_of(before)) if before and before != name else None
    if left and left.get("bin") == [] and not (left.get("segs") or left.get("shorts") or left.get("layers")):
        path_of(before).unlink(missing_ok=True)


def handle(body):
    """What the Projects window asks for."""
    with LOCK:
        current()
        wish, name = body.get("do"), body.get("id")
        if wish == "new":
            fresh = uuid.uuid4().hex[:10]
            project = {"id": fresh, "name": free_name("Untitled film"), "segs": [], "layers": [], "bin": []}
            write(path_of(fresh), project)
            switch(fresh, project)
        elif wish in ("open", "copy", "remove"):
            project = read(path_of(name)) if valid(name) else None
            if not project:
                raise ValueError("This project was not found.")
            if wish == "open":
                switch(name, {**project, "id": name})
            elif wish == "copy":
                fresh = uuid.uuid4().hex[:10]
                write(path_of(fresh), {**project, "id": fresh, "name": free_name(f"{project.get('name') or 'Untitled film'} copy")})
            elif name == open_id():
                raise ValueError("Open another project first, then remove this one.")
            else:
                path_of(name).unlink()
        return {"open": open_id(), "projects": [summary(*one) for one in everything()]}
