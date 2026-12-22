"""Music made on this computer by ACE-Step 1.5 (MIT license), a separate program the person starts themselves.

It answers on this computer only: https://github.com/ace-step/ACE-Step-1.5/blob/main/docs/en/API.md
"""
import json
import os
import time
import urllib.error
import urllib.request

ADDRESS = os.environ.get("EDITOR_ACE_STEP", "http://127.0.0.1:8001")
_direct = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # this computer is never reached through a proxy


def _call(path, body=None, timeout=30):
    request = urllib.request.Request(ADDRESS + path, json.dumps(body).encode() if body is not None else None, {"Content-Type": "application/json"})
    try:
        with _direct.open(request, timeout=timeout) as answer:
            return answer.read()
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"ACE-Step refused the request ({error.code}).")
    except OSError:
        raise RuntimeError("ACE-Step does not answer. Start it and try again.")


def running():
    try:
        _call("/health", timeout=2)
        return True
    except RuntimeError:
        return False


def make(words, seconds, out, progress=lambda part: None, wait=2):
    """Ask for one piece without singing, wait for it, and save it as an MP3 file."""
    task = json.loads(_call("/release_task", {"prompt": words, "lyrics": "[Instrumental]", "audio_duration": max(10, min(600, seconds)),
                                              "batch_size": 1, "audio_format": "mp3"}))["data"]["task_id"]
    began = time.monotonic()
    while True:
        state = json.loads(_call("/query_result", {"task_id_list": [task]}))["data"][0]
        if state["status"] == 2:
            raise RuntimeError("ACE-Step could not make this piece. Its own window shows why.")
        if state["status"] == 1:
            break
        spent = time.monotonic() - began
        if spent > 1800:
            raise RuntimeError("ACE-Step took too long.")
        progress(0.95 * spent / (spent + 40))  # it does not say how far it is
        time.sleep(wait)
    file = json.loads(state["result"])[0]["file"]
    if not file.startswith("/v1/audio?"):
        raise RuntimeError("ACE-Step gave an answer that is not understood.")
    out.write_bytes(_call(file, timeout=120))
    return out
