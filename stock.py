"""Free pictures and videos from Pexels. The person's own key stays in a file on this computer.

https://www.pexels.com/api/documentation/
"""
import json
import urllib.error
import urllib.parse
import urllib.request

import extras

API = "https://api.pexels.com/v1/"
HOSTS = ("images.pexels.com", "videos.pexels.com")
LARGEST = 500_000_000


def ask(address, key):
    request = urllib.request.Request(address, headers={"Authorization": key, "User-Agent": "video-editor"})
    try:
        with urllib.request.urlopen(request, timeout=20, context=extras.secure()) as answer:
            return json.load(answer)
    except urllib.error.HTTPError as error:
        error.close()
        raise RuntimeError({401: "Pexels did not accept this key.", 403: "Pexels did not accept this key.",
                            429: "The hourly limit of Pexels is used up. Try again later."}.get(error.code, "Pexels did not answer."))
    except OSError:
        raise RuntimeError("Pexels could not be reached. Check the internet connection.")


def search(words, kind, key):
    """Results as {id, small, file, by, link}."""
    query = urllib.parse.urlencode({"query": words, "per_page": 24})
    if kind == "videos":
        found = []
        for item in ask(f"{API}videos/search?{query}", key)["videos"]:
            files = [f for f in item["video_files"] if f.get("width") and f.get("file_type") == "video/mp4"]
            if files:  # the smallest file that is still Full HD, or else the largest one
                files.sort(key=lambda f: f["width"] * f["height"])
                best = next((f for f in files if max(f["width"], f["height"]) >= 1920), files[-1])
                found.append({"id": item["id"], "small": item["image"], "file": best["link"], "by": item["user"]["name"], "link": item["url"]})
        return found
    return [{"id": p["id"], "small": p["src"]["medium"], "file": p["src"]["large2x"], "by": p["photographer"], "link": p["url"]}
            for p in ask(f"{API}search?{query}", key)["photos"]]


def download(address, out, progress):
    where = urllib.parse.urlparse(address)
    if where.scheme != "https" or where.hostname not in HOSTS:
        raise ValueError("Only files from Pexels can be downloaded here.")
    request = urllib.request.Request(address, headers={"User-Agent": "video-editor"})
    with urllib.request.urlopen(request, timeout=30, context=extras.secure()) as answer, open(out, "wb") as handle:
        size, done = int(answer.headers.get("Content-Length") or 0), 0
        while block := answer.read(1 << 20):
            done += len(block)
            if done > LARGEST:
                raise ValueError("This file is too large.")
            handle.write(block)
            if size:
                progress(min(1, done / size))
