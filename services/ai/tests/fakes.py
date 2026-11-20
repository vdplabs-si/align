"""Test doubles for the model adapter."""

import json
from collections.abc import Callable
from typing import Any

from align_ai.models import Prompt

Output = str | Callable[[Prompt], str]


def envelope(prompt: Prompt, **overrides: Any) -> str:
    body: dict[str, Any] = {
        "role": prompt.role.value,
        "agreement_version": prompt.agreement_version,
        "findings": [
            {
                "requirement_id": "req-1",
                "result": "matched",
                "evidence_refs": ["ev-1"],
                "reason": "Visible in photo.",
            }
        ],
        "summary": "Appears to match the agreed promise.",
        "confidence": 0.9,
        "prompt_version": prompt.prompt_version,
    }
    body.update(overrides)
    return json.dumps(body)


class ScriptedModel:
    """Returns scripted outputs in order and records every prompt and repair call."""

    model_id = "test-scripted"

    def __init__(self, *outputs: Output) -> None:
        self.outputs = list(outputs)
        self.prompts: list[Prompt] = []
        self.repairs = 0

    def _next(self, prompt: Prompt) -> str:
        self.prompts.append(prompt)
        out = self.outputs.pop(0)
        return out(prompt) if callable(out) else out

    def complete(self, prompt: Prompt) -> str:
        return self._next(prompt)

    def repair(self, prompt: Prompt, bad_output: str, error: str) -> str:
        self.repairs += 1
        return self._next(prompt)
