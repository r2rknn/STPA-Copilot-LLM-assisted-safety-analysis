# -*- coding: utf-8 -*-
"""Score generated UCAs with Ollama without accepting or rejecting them."""

import json
import os
import time

import requests
from dotenv import load_dotenv

from app.llm_config import get_model_name
from app.schemas.stpa import UnsafeControlAction
from app.services.llm_metrics_service import record_llm_call, tracked

load_dotenv(override=True)


def environment_integer(name: str, default: int) -> int:
    try:
        return max(0, int(os.getenv(name, str(default))))
    except (TypeError, ValueError):
        return default


OLLAMA_NATIVE_URL = os.getenv(
    "OLLAMA_NATIVE_URL",
    "http://127.0.0.1:11434",
).rstrip("/")
MAX_UCAS_TO_SCORE = environment_integer("MAX_UCAS_TO_SCORE", 0)


def normalize_integer(value, default: int = 3) -> int:
    try:
        result = int(value)
    except (TypeError, ValueError):
        result = default
    return max(1, min(5, result))


def derive_priority(severity: int, likelihood: int) -> str:
    risk_score = severity * likelihood
    if risk_score >= 20:
        return "Critical"
    if risk_score >= 12:
        return "High"
    if risk_score >= 6:
        return "Medium"
    return "Low"


def evaluate_uca_with_llm(uca: UnsafeControlAction) -> dict:
    """Returns severity, likelihood, and rationale for one UCA."""
    related_hazards = getattr(uca, "related_hazards", None) or []
    hazard_text = "; ".join(
        f"{hazard.id}: {hazard.description}"
        for hazard in related_hazards
    ) or (
        f"{uca.related_hazard_id or 'Not specified'}: "
        f"{uca.related_hazard_description or 'Not specified'}"
    )

    prompt = f"""
Score this Unsafe Control Action for prioritization.

Do not validate, accept, reject, filter, rewrite, or reclassify the UCA.
Treat the supplied UCA, context, type, and hazard relationship as the analysis
input. Assess only:

- severity: potential consequence if the associated hazard occurs;
- likelihood: relative plausibility of the unsafe control relationship;
- reasoning: concise explanation of the scores and uncertainty.

Return exactly one JSON object:
{{
  "severity": 1,
  "likelihood": 1,
  "reasoning": "Concise scoring rationale"
}}

Severity and likelihood must be integers from 1 to 5.
Use lower scores when evidence is weak or the relationship is uncertain.
Do not invent components, failures, interlocks, thresholds, or behavior.

UCA ID: {uca.id}
Source controller: {getattr(uca, 'source_controller_name', None) or 'Not specified'}
Control action: {uca.control_action_name}
UCA type: {getattr(uca.uca_type, 'value', uca.uca_type)}
Mission phase: {uca.mission_phase_name or 'Not specified'}
Context: {getattr(uca, 'refined_context', None) or getattr(uca, 'context_hint', None) or 'Not specified'}
Description: {uca.refined_description or uca.description}
Unsafe relationship: {getattr(uca, 'unsafe_relationship', None) or 'Not specified'}
Timing reference: {getattr(uca, 'timing_reference', None) or 'Not specified'}
Termination condition: {getattr(uca, 'termination_condition', None) or 'Not specified'}
Duration subtype: {getattr(getattr(uca, 'duration_subtype', None), 'value', getattr(uca, 'duration_subtype', None)) or 'Not specified'}
Related hazards: {hazard_text}
"""

    started = time.perf_counter()
    response = requests.post(
        f"{OLLAMA_NATIVE_URL}/api/chat",
        json={
            "model": get_model_name(),
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "You score STPA UCAs for prioritization. "
                        "Do not validate or reject them. Return only JSON."
                    ),
                },
                {"role": "user", "content": prompt},
            ],
            "think": False,
            "format": "json",
            "stream": False,
            "options": {"temperature": 0, "num_predict": 256},
        },
        timeout=300,
    )
    response.raise_for_status()

    response_data = response.json()
    record_llm_call(
        f"UCA scoring {uca.id}",
        response_data,
        time.perf_counter() - started,
        False,
    )
    content = response_data.get("message", {}).get("content", "")
    if not content:
        raise ValueError(f"Ollama returned no scoring content for {uca.id}.")

    result = json.loads(content)
    if not isinstance(result, dict):
        raise ValueError(f"Ollama returned non-object scoring JSON for {uca.id}.")
    return result


def score_uca_with_llm(uca: UnsafeControlAction) -> UnsafeControlAction:
    """Scores a generated UCA without changing its review status."""
    if not str(uca.description or "").strip():
        print(f"Skipping LLM scoring for {uca.id}: no candidate description.")
        return uca
    try:
        result = evaluate_uca_with_llm(uca)
        severity = normalize_integer(result.get("severity"), default=3)
        likelihood = normalize_integer(result.get("likelihood"), default=3)
        reasoning = str(result.get("reasoning") or "").strip()

        uca.llm_severity = severity
        uca.llm_likelihood = likelihood
        uca.llm_reasoning = reasoning or "No LLM scoring rationale was returned."
        uca.relevance_score = round((severity * likelihood) / 25, 2)
        uca.priority = derive_priority(severity, likelihood)
        uca.filter_reason = (
            f"LLM scoring completed; severity={severity}, "
            f"likelihood={likelihood}. {uca.llm_reasoning}"
        )
    except Exception as error:
        print(f"LLM scoring failed for {uca.id}: {error}")
        uca.llm_severity = None
        uca.llm_likelihood = None
        uca.llm_reasoning = "LLM scoring was unavailable."
        if not uca.priority:
            uca.priority = "Medium"
        if uca.relevance_score <= 0:
            uca.relevance_score = 0.5
        uca.filter_reason = f"LLM scoring unavailable: {error}"

    return uca


@tracked("UCA scoring")
def score_ucas_with_llm(
    ucas: list[UnsafeControlAction],
) -> list[UnsafeControlAction]:
    """Scores all UCAs by default; a positive environment limit caps calls."""
    score_limit = (
        len(ucas)
        if MAX_UCAS_TO_SCORE <= 0
        else min(len(ucas), MAX_UCAS_TO_SCORE)
    )
    for uca in ucas[:score_limit]:
        score_uca_with_llm(uca)

    print(f"LLM-scored UCAs: {score_limit}/{len(ucas)}; none rejected")
    return ucas
