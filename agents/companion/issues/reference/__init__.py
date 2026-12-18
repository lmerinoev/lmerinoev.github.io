"""Reference patches: one known-good fix per graded issue.

Each module ref_NNN.py defines EDITS, a list of (path, old, new)
string replacements against the clean checkout, and optionally
NEW_FILES, a dict of {path: content}. They exist so that every
checker can be tested both ways: it fails on the clean checkout and
passes once the reference patch is applied.
"""
import difflib
import importlib
from pathlib import Path

HERE = Path(__file__).resolve().parent


def available():
    """Issue ids that have a reference patch, in order."""
    return sorted(int(p.stem[-3:]) for p in HERE.glob("ref_[0-9]*.py"))


def load(issue_id):
    return importlib.import_module(f"{__name__}.ref_{issue_id:03d}")


def patched_files(repo_dir, issue_id):
    """Return {path: new content} without touching the disk.

    Raises ValueError when an `old` string does not occur exactly
    once, which means the checkout is not the one the patch expects.
    """
    ref = load(issue_id)
    files = dict(getattr(ref, "NEW_FILES", {}))
    for path, old, new in ref.EDITS:
        text = files.get(path)
        if text is None:
            text = (Path(repo_dir) / path).read_text()
        if text.count(old) != 1:
            raise ValueError(
                f"ref_{issue_id:03d}: expected one match in {path}, "
                f"found {text.count(old)}")
        files[path] = text.replace(old, new)
    return files


def apply(repo_dir, issue_id):
    """Apply the reference patch for issue_id to repo_dir."""
    for path, content in patched_files(repo_dir, issue_id).items():
        target = Path(repo_dir) / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content)


def diff(repo_dir, issue_id):
    """The reference patch as a unified diff against repo_dir."""
    chunks = []
    for path, new in sorted(patched_files(repo_dir, issue_id).items()):
        target = Path(repo_dir) / path
        old = target.read_text() if target.exists() else ""
        chunks += difflib.unified_diff(
            old.splitlines(keepends=True), new.splitlines(keepends=True),
            f"a/{path}", f"b/{path}")
    return "".join(chunks)
