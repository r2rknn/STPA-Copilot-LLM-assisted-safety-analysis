# -*- coding: utf-8 -*-
"""LLM-based UCA candidate generation that fits the existing STPA report pipeline."""

import json
from typing import Any, cast

from app.prompts.uca_llm_candidate_prompt import UCA_LLM_CANDIDATE_PROMPT
from app.schemas.stpa import (
    ControlAction,
    ControlActionTargetType,
    ControlStructure,
    Hazard,
    HazardReference,
    MissionPhase,
    RefinementStatus,
    UnsafeControlAction,
    UCAType,
)
from app.services.llm_json_service import (
    ask_llm_for_json,
    get_env_temperature,
    get_uca_model_name,
)
from app.services.llm_metrics_service import tracked

DEFAULT_UCA_TEMPERATURE = 0.9


def normalize_uca_type(value: Any) -> UCAType:
    text = " ".join(str(value or "").strip().lower().split())
    mapping = {
        "provided": UCAType.PROVIDED,
        "not provided": UCAType.NOT_PROVIDED,
        "wrong timing or order": UCAType.WRONG_TIMING,
        "wrong timing": UCAType.WRONG_TIMING,
        "applied too long or stopped too soon": UCAType.APPLIED_TOO_LONG,
        "applied too long": UCAType.APPLIED_TOO_LONG,
        "stopped too soon": UCAType.APPLIED_TOO_LONG,
    }
    if text not in mapping:
        raise ValueError(f"Unsupported UCA type: {value!r}")
    return mapping[text]


def normalize_duration_subtype(value: Any) -> str | None:
    text = " ".join(str(value or "").strip().lower().split())
    if not text or text.lower() == "null":
        return None
    aliases = {
        "applied too long": "applied_too_long",
        "applied_too_long": "applied_too_long",
        "stopped too soon": "stopped_too_soon",
        "stopped_too_soon": "stopped_too_soon",
    }
    return aliases.get(text)


def match_phase_id(mission_phases: list[MissionPhase], phase_id: Any) -> MissionPhase | None:
    if not phase_id:
        return None
    for phase in mission_phases:
        if str(phase.id) == str(phase_id):
            return phase
    return None


def llm_candidate_to_uca(
    candidate: dict[str, Any],
    control_structure: ControlStructure,
    source_hazards: list[Hazard] | None = None,
) -> UnsafeControlAction:
    action_id = str(candidate.get("control_action_id") or "")
    action = next(
        (
            item
            for item in control_structure.control_actions
            if str(item.id) == action_id
        ),
        None,
    )
    if action is None:
        raise ValueError(f"Unknown control action id in LLM candidate: {action_id}")

    target_type_enum = action.target_type
    target_collection = (
        control_structure.controllers
        if target_type_enum == ControlActionTargetType.CONTROLLER
        else control_structure.controlled_processes
    )
    target_name = next(
        (item.name for item in target_collection if str(item.id) == str(action.target_id)),
        str(action.target_id),
    )
    source_controller_name = next(
        (
            item.name
            for item in control_structure.controllers
            if str(item.id) == str(action.source_controller)
        ),
        str(action.source_controller),
    )

    phase = match_phase_id(control_structure.mission_phases, candidate.get("mission_phase_id"))
    hazard_ids = candidate.get("hazard_ids") or []
    hazard_descriptions = candidate.get("hazard_descriptions") or []
    hazards_by_id = {str(item.id): item for item in source_hazards or []}
    hazard_references: list[HazardReference] = []
    for index, hazard_id in enumerate(hazard_ids):
        source_hazard = hazards_by_id.get(str(hazard_id))
        description = str(getattr(source_hazard, "description", "") or "")
        if not description and index < len(hazard_descriptions):
            description = str(hazard_descriptions[index] or "")
        hazard_references.append(HazardReference(id=str(hazard_id), description=description))

    if not hazard_references and candidate.get("hazard_id"):
        hazard_references = [HazardReference(id=str(candidate.get("hazard_id")), description=str(candidate.get("hazard_description") or ""))]

    uca_type = normalize_uca_type(candidate.get("uca_type"))
    raw_context_details = candidate.get("context_details")
    context_details: dict[str, Any] = (
        cast(dict[str, Any], raw_context_details)
        if isinstance(raw_context_details, dict)
        else {}
    )
    timing_reference = context_details.get(
        "timing_reference", candidate.get("timing_reference")
    )
    termination_condition = context_details.get(
        "termination_condition", candidate.get("termination_condition")
    )
    duration_subtype = context_details.get(
        "duration_subtype", candidate.get("duration_subtype")
    )
    description = str(candidate.get("description") or "").strip()
    if not description:
        description = f"{source_controller_name} provides '{action.name}' in an unsafe context."

    first_hazard = hazard_references[0] if hazard_references else HazardReference(id="unknown", description="")
    return UnsafeControlAction(
        id=str(candidate.get("id") or "UCA-NEW"),
        control_action_id=str(action.id),
        control_action_name=str(action.name),
        source_controller_id=str(action.source_controller),
        source_controller_name=source_controller_name,
        target_type=target_type_enum,
        target_id=str(action.target_id),
        target_name=target_name,
        target_process_id=str(action.target_id) if target_type_enum == ControlActionTargetType.CONTROLLED_PROCESS else None,
        target_process_name=target_name if target_type_enum == ControlActionTargetType.CONTROLLED_PROCESS else None,
        uca_type=uca_type,
        mission_phase_id=str(phase.id) if phase else None,
        mission_phase_name=phase.name if phase else None,
        related_hazards=hazard_references,
        related_hazard_id=str(first_hazard.id),
        related_hazard_description=first_hazard.description,
        description=description,
        context_hint=str(candidate.get("context_hint") or "").strip(),
        candidate_context_key=str(
            candidate.get("candidate_context_key") or candidate.get("context_hint") or ""
        ).strip(),
        unsafe_relationship=candidate.get("unsafe_relationship"),
        timing_reference=timing_reference,
        termination_condition=termination_condition,
        duration_subtype=normalize_duration_subtype(duration_subtype),
        priority="Medium",
        filter_reason=(
            candidate.get("reasoning") or candidate.get("association_reasoning")
        ),
        refined_context=None,
        refined_description=None,
        refinement_rationale=None,
        refinement_status=RefinementStatus.PROVISIONAL,
        refinement_error=None,
    )


def build_llm_uca_candidate_plan(
    system_description: str,
    control_structure: ControlStructure,
    hazards: list[Hazard],
    max_candidates: int = 10,
) -> list[dict[str, Any]]:
    payload = {
        "SYSTEM_DESCRIPTION": system_description,
        "MISSION_PHASES": [
            {"id": phase.id, "name": phase.name, "description": phase.description}
            for phase in control_structure.mission_phases
        ],
        "CONTROL_ACTIONS": [
            {
                "id": action.id,
                "name": action.name,
                "source_controller": action.source_controller,
                "source_controller_name": next(
                    (
                        controller.name
                        for controller in control_structure.controllers
                        if str(controller.id) == str(action.source_controller)
                    ),
                    str(action.source_controller),
                ),
                "source_controller_logic": next(
                    (
                        controller.logic
                        for controller in control_structure.controllers
                        if str(controller.id) == str(action.source_controller)
                    ),
                    None,
                ),
                "target_type": action.target_type.value,
                "target_id": action.target_id,
                "description": action.description,
            }
            for action in control_structure.control_actions
        ],
        "HAZARDS": [
            {"id": hazard.id, "name": hazard.name, "description": hazard.description}
            for hazard in hazards
        ],
    }

    prompt = UCA_LLM_CANDIDATE_PROMPT.replace("{{SYSTEM_DESCRIPTION}}", str(system_description))
    prompt = prompt.replace("{{MISSION_PHASES}}", json.dumps(payload["MISSION_PHASES"], ensure_ascii=False, indent=2))
    prompt = prompt.replace("{{CONTROL_ACTIONS}}", json.dumps(payload["CONTROL_ACTIONS"], ensure_ascii=False, indent=2))
    prompt = prompt.replace("{{HAZARDS}}", json.dumps(payload["HAZARDS"], ensure_ascii=False, indent=2))

    result = ask_llm_for_json(
        system_prompt=(
            "Analyze the system description and produce UCA candidates "
            "in valid JSON. Reject safe and intended actions."
        ),
        user_content=prompt,
        debug_label="UCA candidate generation",
        thinking=True,
        temperature=get_env_temperature(
            "UCA_LLM_TEMPERATURE", DEFAULT_UCA_TEMPERATURE
        ),
        model=get_uca_model_name(),
    )

    items = []
    if isinstance(result, dict):
        items = result.get("ucas") or result.get("items") or []
    if not isinstance(items, list):
        return []

    valid: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        try:
            candidate = dict(item)
            candidate["uca_type"] = str(candidate.get("uca_type") or "")
            normalize_uca_type(candidate["uca_type"])
            valid.append(candidate)
        except Exception:
            continue

    if max_candidates > 0:
        return valid[:max_candidates]
    return valid


def generate_llm_ucs(
    system_description: str,
    control_structure: ControlStructure,
    hazards: list[Hazard],
) -> list[UnsafeControlAction]:
    candidates = build_llm_uca_candidate_plan(
        system_description=system_description,
        control_structure=control_structure,
        hazards=hazards,
        max_candidates=10,
    )
    known_action_ids = {
        str(action.id) for action in control_structure.control_actions
    }
    ucas: list[UnsafeControlAction] = []
    invalid_action_ids: list[str] = []
    for candidate in candidates:
        action_id = str(candidate.get("control_action_id") or "")
        if action_id not in known_action_ids:
            invalid_action_ids.append(action_id or "<missing>")
            continue
        ucas.append(llm_candidate_to_uca(candidate, control_structure, hazards))

    if invalid_action_ids:
        print(
            f"Skipped {len(invalid_action_ids)} LLM UCA candidate(s) with "
            "unknown control action IDs: "
            f"{', '.join(sorted(set(invalid_action_ids)))}"
        )

    dedup: dict[tuple[str, str, str], UnsafeControlAction] = {}
    for uca in ucas:
        key = (
            str(uca.control_action_id),
            str(uca.uca_type),
            str(uca.candidate_context_key or uca.context_hint or uca.description),
        )
        if key not in dedup:
            dedup[key] = uca
    return list(dedup.values())


# Backwards-compatible entry point expected by the app

@tracked("UCA generation")
def generate_unsafe_control_actions(
    system_description: str,
    control_structure: ControlStructure,
    hazards: list[Hazard],
) -> list[UnsafeControlAction]:
    return generate_llm_ucs(system_description, control_structure, hazards)
