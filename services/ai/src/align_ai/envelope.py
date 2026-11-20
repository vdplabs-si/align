"""Required AI output envelope (PRD §5.2). Unknown fields are stripped, not trusted."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from align_ai.roles import Role

#: Evidence and version references are opaque ids. Paths, URLs and free text are
#: rejected.
OpaqueId = Annotated[
    str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$")
]

FindingResult = Literal["matched", "mismatch", "unmet", "unverified"]


class Finding(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    requirement_id: OpaqueId
    result: FindingResult
    evidence_refs: tuple[OpaqueId, ...] = ()
    reason: Annotated[str, StringConstraints(max_length=280)]


class Envelope(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    role: Role
    agreement_version: OpaqueId
    findings: tuple[Finding, ...]
    summary: Annotated[str, StringConstraints(max_length=500)]
    confidence: Annotated[float, Field(ge=0.0, le=1.0)]
    prompt_version: OpaqueId


ENVELOPE_FIELDS = frozenset(Envelope.model_fields)
FINDING_FIELDS = frozenset(Finding.model_fields)
