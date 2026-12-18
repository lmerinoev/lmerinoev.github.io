EDITS = [
    ("shortlink/config.py",
     "def from_env(environ=None):\n",
     "class ConfigError(ValueError):\n"
     "    \"\"\"A setting has a value that cannot be used.\"\"\"\n\n\n"
     "def integer(env, name, default):\n"
     "    value = env.get(name, default)\n"
     "    try:\n"
     "        return int(value)\n"
     "    except ValueError:\n"
     "        raise ConfigError(\n"
     "            f\"{name} must be an integer, got {value!r}\") from None\n"
     "\n\n"
     "def from_env(environ=None):\n"),
    ("shortlink/config.py",
     "        code_length=int(\n"
     "            env.get(\"SHORTLINK_CODE_LENGTH\", Config.code_length)),\n"
     "        default_ttl=int(\n"
     "            env.get(\"SHORTLINK_DEFAULT_TTL\", Config.default_ttl)),\n"
     "        max_url_length=int(\n"
     "            env.get(\"SHORTLINK_MAX_URL_LENGTH\", "
     "Config.max_url_length)),\n",
     "        code_length=integer(\n"
     "            env, \"SHORTLINK_CODE_LENGTH\", Config.code_length),\n"
     "        default_ttl=integer(\n"
     "            env, \"SHORTLINK_DEFAULT_TTL\", Config.default_ttl),\n"
     "        max_url_length=integer(\n"
     "            env, \"SHORTLINK_MAX_URL_LENGTH\", "
     "Config.max_url_length),\n"),
]
