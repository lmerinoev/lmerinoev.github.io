"""The 30 shortlink issues, their checkers and reference patches."""
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SERVICE = ROOT.parent / "shortlink"   # the clean checkout
IGNORE = shutil.ignore_patterns("__pycache__", "*.pyc", "*.db")


def load_issues():
    """Return {id: issue} from issues.json."""
    issues = json.loads((ROOT / "issues.json").read_text())
    return {issue["id"]: issue for issue in issues}


def fresh_copy(dest):
    """Copy the clean shortlink checkout to dest and return dest."""
    shutil.copytree(SERVICE, dest, ignore=IGNORE)
    return Path(dest)
