"""Deterministic checkers, one per graded issue.

Each module check_NNN.py exposes

    check(repo_dir, log_path=None) -> (passed: bool, detail: str)

repo_dir is a patched copy of shortlink. The checker imports the
patched package in a fresh interpreter, so nothing leaks between runs.
log_path is an optional run log (JSONL); only check_019 reads it.
"""
import importlib
from pathlib import Path

HERE = Path(__file__).resolve().parent


def available():
    """Issue ids that have a checker, in order."""
    return sorted(int(p.stem[-3:]) for p in HERE.glob("check_[0-9]*.py"))


def load(issue_id):
    """Return the check function for an issue, or None."""
    if issue_id not in available():
        return None
    module = importlib.import_module(f"{__name__}.check_{issue_id:03d}")
    return module.check
