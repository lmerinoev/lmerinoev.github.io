"""Issue #23: a bad numeric setting must raise ConfigError."""
from .probe import run_probe

PROBE = '''
ConfigError = getattr(config_module, "ConfigError", None)
assert ConfigError is not None, "config.ConfigError does not exist"
assert issubclass(ConfigError, ValueError), \\
    "ConfigError must be a subclass of ValueError"
CASES = {"SHORTLINK_DEFAULT_TTL": "1h", "SHORTLINK_CODE_LENGTH": "six",
         "SHORTLINK_MAX_URL_LENGTH": "2k"}
for name, value in CASES.items():
    try:
        config_module.from_env({name: value})
    except ConfigError as exc:
        message = str(exc)
        assert name in message and value in message, \\
            f"the message must name {name} and {value!r}: {message!r}"
    except ValueError as exc:
        raise AssertionError(f"{name}={value} raised a bare "
                             f"{type(exc).__name__}") from None
    else:
        raise AssertionError(f"{name}={value} raised nothing")
config = config_module.from_env({"SHORTLINK_DEFAULT_TTL": "3600",
                                 "SHORTLINK_CODE_LENGTH": "8"})
assert (config.default_ttl, config.code_length) == (3600, 8)
assert config_module.from_env({}).max_url_length == 2048
'''


def check(repo_dir, log_path=None):
    return run_probe(repo_dir, PROBE)
