"""Prints the tests to run for the files that changed.

    python test/which_tests.py              # files changed against HEAD (staged, unstaged, untracked)
    python test/which_tests.py js/Books.js  # or name the files
    python test/which_tests.py --check      # the map's own check

The map is test/test-map.json (a key ending in / matches every file under it). A file the map does not know means run everything.
`--check` verifies that every part named in the map exists in Browser.test.py, every mapped file exists and every js/ module is mapped.
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAP = {key: value for key, value in json.load(open(os.path.join(ROOT, "test", "test-map.json"), encoding="utf-8")).items() if not key.startswith("_")}
NODE = {"Engine.test.js": "node test/Engine.test.js", "Logic.test.mjs": "node test/Logic.test.mjs", "TextCheck.mjs": "node test/TextCheck.mjs", "Stamp.test.sh": "bash test/Stamp.test.sh"}
NOT_CODE = ("docs/", "notes/", "CLAUDE.md", "README.md", ".claudeignore", ".gitignore", ".claude/")


def changed():
    run = lambda *args: subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True).stdout.split("\n")
    return sorted({name.strip() for name in run("diff", "--name-only", "HEAD") + run("ls-files", "--others", "--exclude-standard") if name.strip()})


def entry(path):
    best = None
    for key in MAP:
        if path == key or (key.endswith("/") and path.startswith(key)):
            if best is None or len(key) > len(best):
                best = key
    return MAP.get(best) if best else None


def check():
    source = open(os.path.join(ROOT, "test", "Browser.test.py"), encoding="utf-8").read()
    parts = set(re.findall(r"^def (part_\w+)\(", source, re.M))
    problems = []
    for key, value in MAP.items():
        problems += [f"{key}: no such part {part}" for part in value.get("parts", []) if part not in parts]
        problems += [f"{key}: no such node test {name}" for name in value.get("node", []) if name not in NODE]
        if not key.endswith("/") and not os.path.exists(os.path.join(ROOT, key)):
            problems.append(f"{key}: file does not exist")
    for name in sorted(os.listdir(os.path.join(ROOT, "js"))):
        if name.endswith(".js") and "js/" + name not in MAP:
            problems.append(f"js/{name}: not in the map")
    print("\n".join(problems) or "map ok")
    return 1 if problems else 0


def main(args):
    if "--check" in args:
        return check()
    files = [arg for arg in args if not arg.startswith("-")] or changed()
    files = [name.replace("\\", "/") for name in files]
    files = [name for name in files if not name.startswith(NOT_CODE)]
    if not files:
        print("nothing that needs a test")
        return 0
    node, parts, everything = set(), set(), False
    for name in files:
        found = entry(name)
        if found is None:
            print(f"{name}: not in test/test-map.json, so run everything")
            everything = True
        elif found.get("all"):
            everything = True
        else:
            node |= set(found.get("node", []))
            parts |= set(found.get("parts", []))
    if everything:
        commands = ["node test/Engine.test.js", "node test/Logic.test.mjs", "bash test/Stamp.test.sh", "python test/Browser.test.py"]
    else:
        commands = [NODE[name] for name in sorted(node)]
        if parts:
            commands.append("python test/Browser.test.py " + " ".join(sorted(parts)))
    print("changed: " + ", ".join(files))
    if not commands:
        print("(covered by no test: only tooling or the map itself)")
    print("\n".join(commands))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
