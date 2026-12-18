"""The five tools the agent may call, and their registry.

A tool is a plain function fn(root, **args) -> str, where root is the
working copy. A tool may raise: the harness turns the exception into
an error result for the model to read. tool_specs() is what the model
is told about the tools; parse_args() checks what it sends back.
"""
import json
import os
import subprocess
import sys
from dataclasses import dataclass
from typing import Callable

SAFE_ENV = ("PATH", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR")
MAX_HITS = 50        # search results returned at most
TAIL_CHARS = 2000    # how much test output the model gets to see


def list_dir(root, path="."):
    entries = sorted((root / path).iterdir())
    return "\n".join(p.name + "/" * p.is_dir() for p in entries)


def read_file(root, path, start=1, limit=200):
    lines = (root / path).read_text().splitlines()
    window = lines[start - 1:start - 1 + limit]
    end = start + len(window) - 1
    head = f"# {path} lines {start}-{end} of {len(lines)}"
    return "\n".join([head] + window)


def write_file(root, path, content):
    target = root / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content)
    return f"wrote {len(content)} characters to {path}"


def search(root, text, path="."):
    hits = []
    for file in sorted((root / path).rglob("*")):
        try:
            lines = file.read_text().splitlines()
        except (OSError, UnicodeDecodeError):
            continue  # a directory or a binary file
        name = file.relative_to(root).as_posix()
        hits += [f"{name}:{n}: {line.strip()}"
                 for n, line in enumerate(lines, 1) if text in line]
    return "\n".join(hits[:MAX_HITS]) or "no matches"


def run_tests(root):
    # The tests execute code the model wrote. Give that code a
    # scrubbed environment so it cannot read the harness's secrets.
    env = {k: v for k, v in os.environ.items() if k in SAFE_ENV}
    cmd = [sys.executable, "-B", "-m", "unittest", "discover",
           "-s", "tests"]
    proc = subprocess.run(cmd, cwd=root, env=env, timeout=120,
                          capture_output=True, text=True)
    tail = (proc.stdout + proc.stderr)[-TAIL_CHARS:]
    return f"exit code {proc.returncode}\n{tail}"


@dataclass
class Tool:
    name: str
    description: str
    params: dict          # JSON Schema properties of the arguments
    required: tuple
    fn: Callable          # fn(root, **args) -> str
    writes: bool = False  # has a side effect: goes through the ledger


STR, INT = {"type": "string"}, {"type": "integer"}
TOOLS = {tool.name: tool for tool in (
    Tool("list_dir",
         "List the entries of a directory in the working copy.",
         {"path": STR}, (), list_dir),
    Tool("read_file",
         "Read a text file. start (1-based) and limit select a "
         "window of lines; the first line of the result says which.",
         {"path": STR, "start": INT, "limit": INT}, ("path",),
         read_file),
    Tool("write_file",
         "Create a file or replace its whole content.",
         {"path": STR, "content": STR}, ("path", "content"),
         write_file, writes=True),
    Tool("search",
         "Find lines containing an exact substring in the files "
         "under path. Returns file:line: text, 50 lines at most.",
         {"text": STR, "path": STR}, ("text",), search),
    Tool("run_tests",
         "Run the unit tests. Returns the exit code (0 means all "
         "passed) and the tail of the output.",
         {}, (), run_tests),
)}


def tool_specs(tools):
    """The JSON-schema descriptions sent to the model on every call."""
    return [{"name": t.name, "description": t.description,
             "parameters": {"type": "object", "properties": t.params,
                            "required": list(t.required),
                            "additionalProperties": False}}
            for t in tools.values()]


def parse_args(call, tools):
    """Return (args, None), or (None, error). Never raises."""
    tool, args = tools.get(call.name), call.args
    if tool is None:
        return None, f"unknown tool {call.name!r}"
    if isinstance(args, str):
        try:
            args = json.loads(args)
        except ValueError as exc:
            return None, f"arguments are not valid JSON ({exc})"
    if not isinstance(args, dict):
        return None, "arguments must be a JSON object"
    for name in tool.required:
        if name not in args:
            return None, f"missing argument {name!r}"
    for name, value in args.items():
        kind = tool.params.get(name, {}).get("type")
        if type(value) is not {"string": str, "integer": int}.get(kind):
            return None, f"argument {name!r} is unknown or mistyped"
    return args, None
