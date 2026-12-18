"""Runtime configuration, read from SHORTLINK_* environment variables."""
import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Config:
    db_path: str = ":memory:"
    base_url: str = "http://sho.rt"
    code_length: int = 6
    default_ttl: int = 0        # seconds; 0 means links never expire
    max_url_length: int = 2048
    admin_token: str = ""       # required by DELETE /links/{code}


def from_env(environ=None):
    """Build a Config from the environment. Unset variables keep the
    defaults, except the database, which defaults to a file."""
    env = os.environ if environ is None else environ
    return Config(
        db_path=env.get("SHORTLINK_DB", "shortlink.db"),
        base_url=env.get("SHORTLINK_BASE_URL", Config.base_url),
        code_length=int(
            env.get("SHORTLINK_CODE_LENGTH", Config.code_length)),
        default_ttl=int(
            env.get("SHORTLINK_DEFAULT_TTL", Config.default_ttl)),
        max_url_length=int(
            env.get("SHORTLINK_MAX_URL_LENGTH", Config.max_url_length)),
        admin_token=env.get("SHORTLINK_ADMIN_TOKEN", ""),
    )
