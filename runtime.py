"""Download and verify the CPU inference runtime outside the tracked files."""
import hashlib
import platform
import shutil
import tarfile
import urllib.request
import zipfile
from pathlib import Path

CACHE = Path(".runtime")
MODEL = CACHE / "qwen.gguf"
WINDOWS = platform.system() == "Windows"


def download(url, path, digest):
    if not path.exists():
        with urllib.request.urlopen(url, timeout=90) as response, path.with_suffix(".part").open("wb") as target:
            shutil.copyfileobj(response, target, 1024 * 1024)
        Path(target.name).replace(path)
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            path.unlink()
            raise ValueError(f"Hash invalide pour {path}")


def prepare():
    CACHE.mkdir(exist_ok=True)
    suffix, digest = (
        ("win-cpu-x64.zip", "c7ee71f4940a26950bfe70136f8d7a1c3c477f263d324c970a7b4f94a0d91b8f")
        if WINDOWS else
        ("ubuntu-x64.tar.gz", "02257198428307c0b9b143e0216745d4c03d65ace41f3833c06ac8560d3e7e2a")
    )
    archive = CACHE / suffix
    download("https://github.com/ggml-org/llama.cpp/releases/download/b13377/llama-b13377-bin-" + suffix, archive, digest)
    if WINDOWS:
        with zipfile.ZipFile(archive) as package:
            package.extractall(CACHE)
    else:
        with tarfile.open(archive) as package:
            package.extractall(CACHE, filter="data")
    download("https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q8_0.gguf",
             MODEL, "061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a")
    return next(CACHE.rglob("llama-server.exe" if WINDOWS else "llama-server"))


if __name__ == "__main__":
    print(prepare())
