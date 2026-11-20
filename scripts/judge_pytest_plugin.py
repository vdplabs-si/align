"""Judge-owned pytest plugin (loaded by scripts/verify.mjs with `-p judge_pytest_plugin`).

Counts passing `assert` statements per test (pytest's assertion-pass hook) and records the count as a
JUnit property, so the judge can refuse tests that assert nothing. Protected: changes need owner review.
"""

from typing import Any

import pytest

_counts: dict[str, int] = {}


def pytest_assertion_pass(item: pytest.Item, lineno: int, orig: str, expl: str) -> None:
    _counts[item.nodeid] = _counts.get(item.nodeid, 0) + 1


@pytest.hookimpl(tryfirst=True)
def pytest_runtest_makereport(item: pytest.Item, call: Any) -> None:
    if call.when == "call":
        item.user_properties.append(("assertions", str(_counts.get(item.nodeid, 0))))
