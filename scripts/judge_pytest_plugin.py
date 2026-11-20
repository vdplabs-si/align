"""Judge-owned pytest plugin, loaded by scripts/verify.mjs with `-p judge_pytest_plugin`.

Counts passing `assert` statements per test (pytest's assertion-pass hook) and writes them,
HMAC-signed, to a file the judge names. The key and path are removed from the environment
before any test module is imported, and nothing is written into the JUnit report, so test
code cannot forge counts there. Protected: changes need owner review.
"""

import hashlib
import hmac
import json
import os
from typing import Any

import pytest

_counts: dict[str, int] = {}
_settings: dict[str, bytes | str] = {}


def pytest_configure(config: pytest.Config) -> None:
    _settings["key"] = os.environ.pop("ALIGN_JUDGE_KEY", "").encode()
    _settings["out"] = os.environ.pop("ALIGN_JUDGE_OUT", "")


def pytest_assertion_pass(item: pytest.Item, lineno: int, orig: str, expl: str) -> None:
    _counts[item.nodeid] = _counts.get(item.nodeid, 0) + 1


def pytest_sessionfinish(session: Any, exitstatus: int) -> None:
    out = _settings.get("out")
    key = _settings.get("key")
    if not isinstance(out, str) or not out or not isinstance(key, bytes):
        return
    body = json.dumps(_counts, sort_keys=True)
    sig = hmac.new(key, body.encode(), hashlib.sha256).hexdigest()
    with open(out, "w", encoding="utf-8") as fh:
        json.dump({"counts": body, "sig": sig}, fh)
