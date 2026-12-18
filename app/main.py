# -*- coding: utf-8 -*-
"""
Created on Mon May 11 16:25:24 2026

@author: eeikahei
"""

from pydantic import BaseModel, Field
from typing import Optional
from fastapi.middleware.cors import CORSMiddleware

from fastapi import (
    FastAPI,
    File,
    HTTPException,
    UploadFile,
)

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


from app.schemas.stpa import (
    ControlStructure,
    FullSTPAReport,
    HazardReference,
    Hazard,
    Loss,
    LossScenario,
    ReviewItemRequest,
    SafetyConstraint,
    STPAProject,
    STPASummary,
    SystemConstraint,
    UnsafeControlAction,
    UCAType,
)

from app.services.pdf_extraction_service import (
    extract_system_from_pdf,
)

from app.services.db_service import (
    save_report,
    load_report,
    list_reports,
    update_report,
)

from app.services.review_service import (
    delete_uca,
    update_review_status,
    get_review_summary,
)

from app.services.report_service import (
    environment_flag,
    generate_full_stpa_report,
)
from app.services.uca_service import (
    generate_unsafe_control_actions,
)

from app.services.staged_extraction_service import (
    extract_control_structure_staged,
    extract_losses,
    extract_hazards,
    extract_system_constraints,
)

from app.services.export_service import (
    export_report_to_json,
    export_report_to_markdown,
)

from app.services.validation_service import (
    validate_control_structure,
)

from app.services.uca_scoring_service import (
    score_ucas_with_llm,
)
from app.services.llm_metrics_service import tracked
from app.services.uca_similarity_service import reject_similar_ucas
from app.services.loss_scenario_service import (
    generate_loss_scenarios,
)
from app.services.loss_scenario_refinement_service import (
    refine_loss_scenarios_with_llm,)

class ReviewUpdateRequest(BaseModel):
    item_id: str
    status: str
    reviewer: Optional[str] = None
    comment: Optional[str] = None

class LossScenarioGenerationRequest(BaseModel):
    regenerate: bool = False
    refine_scenarios: bool = True

class HazardCreateRequest(BaseModel):
    name: Optional[str] = None
    description: str
    affected_component: Optional[str] = None
    related_losses: list[str] = Field(default_factory=list)

class LossCreateRequest(BaseModel):
    name: Optional[str] = None
    description: str

class LossUpdateRequest(BaseModel):
    name: Optional[str] = None
    description: str

class HazardUpdateRequest(BaseModel):
    name: Optional[str] = None
    description: str
    affected_component: Optional[str] = None
    related_losses: list[str] = Field(default_factory=list)

class UcaUpdateRequest(BaseModel):
    control_action_id: str
    related_hazard_ids: list[str] = Field(default_factory=list)
    mission_phase_id: Optional[str] = None
    uca_type: UCAType
    description: str
    priority: str = "Medium"

class LossScenarioUpdateRequest(BaseModel):
    scenario_category: str
    scenario_description: str
    possible_causes: list[str] = Field(default_factory=list)
    suggested_mitigations: list[str] = Field(default_factory=list)
    priority: str = "Medium"

class ManualProjectCreateRequest(BaseModel):
    project: STPAProject
    control_structure: ControlStructure

class ManualArtifactCreateRequest(BaseModel):
    artifact_type: str
    data: dict

@app.get("/test-cors")
def test_cors():
    return {"message": "cors works"}


@app.get("/")
def root():
    return {
        "message": "STPA AI backend is running"
    }


@app.post("/projects/manual")
def create_manual_project(request: ManualProjectCreateRequest):
    """Create and persist a report from user-authored STPA artifacts."""
    project = request.project
    control_structure = request.control_structure
    validation_issues = validate_control_structure(control_structure)
    report = FullSTPAReport(
        project_id=project.id,
        project_name=project.name,
        system_description=project.system_description,
        losses=project.losses,
        hazards=project.hazards,
        control_structure=control_structure,
        validation_issues=validation_issues,
        summary=STPASummary(
            total_mission_phases=len(control_structure.mission_phases),
            total_controllers=len(control_structure.controllers),
            total_controlled_processes=len(control_structure.controlled_processes),
            total_control_actions=len(control_structure.control_actions),
            total_feedback_paths=len(control_structure.feedback),
            total_validation_issues=len(validation_issues),
            total_system_constraints=0,
            minimum_priority="Low",
        ),
    )
    report_id = save_report(report)
    return {"report_id": report_id, "report": report.model_dump(mode="json")}


@app.post("/projects/generate-full-analysis")
def generate_full_analysis(
    project: STPAProject,
    minimum_priority: str = "Medium"
):
    report = generate_full_stpa_report(
    project,
    minimum_priority
    )

    report_id = save_report(report)

    return {
        "report_id": report_id,
        "report": report
    }


@app.put("/projects/{report_id}/control-structure")
def update_control_structure(report_id: str, control_structure: ControlStructure):
    """Replace a saved report's control structure with a validated manual edit."""
    data = load_report(report_id)
    if not data:
        raise HTTPException(status_code=404, detail="Report not found.")

    report = FullSTPAReport.model_validate(data)
    def action_signature(action):
        target_type = getattr(action.target_type, "value", action.target_type)
        return (
            str(action.name),
            str(action.source_controller),
            str(target_type),
            str(action.target_id),
        )

    previous_actions = {
        str(action.id): action_signature(action)
        for action in report.control_structure.control_actions
    }
    new_actions = {
        str(action.id): action_signature(action)
        for action in control_structure.control_actions
    }
    invalidated_action_ids = {
        action_id
        for action_id, signature in previous_actions.items()
        if new_actions.get(action_id) != signature
    }
    for uca_id in {
        str(uca.id)
        for uca in _all_report_ucas(report)
        if str(uca.control_action_id) in invalidated_action_ids
    }:
        delete_uca(report, uca_id)

    report.control_structure = control_structure
    phase_ids = {str(phase.id) for phase in control_structure.mission_phases}
    for uca in _all_report_ucas(report):
        if uca.mission_phase_id and str(uca.mission_phase_id) not in phase_ids:
            uca.mission_phase_id = None
            uca.mission_phase_name = None
    for artifact in [*report.safety_constraints, *report.loss_scenarios]:
        if artifact.mission_phase_id and str(artifact.mission_phase_id) not in phase_ids:
            artifact.mission_phase_id = None
            artifact.mission_phase_name = None
    report.validation_issues = validate_control_structure(control_structure)
    report.summary.total_mission_phases = len(control_structure.mission_phases)
    report.summary.total_controllers = len(control_structure.controllers)
    report.summary.total_controlled_processes = len(
        control_structure.controlled_processes
    )
    report.summary.total_control_actions = len(control_structure.control_actions)
    report.summary.total_feedback_paths = len(control_structure.feedback)
    report.summary.total_validation_issues = len(report.validation_issues)
    _refresh_uca_summary(report)
    updated_report = report.model_dump(mode="json")
    update_report(report_id, updated_report)
    return {"report_id": report_id, "report": updated_report}


def _next_manual_id(collection: list, prefix: str) -> str:
    used_ids = {str(item.id) for item in collection}
    numbers = [
        int(item_id[len(prefix) + 1:])
        for item_id in used_ids
        if item_id.startswith(f"{prefix}-")
        and item_id[len(prefix) + 1:].isdigit()
    ]
    next_number = max(numbers, default=0) + 1
    while f"{prefix}-{next_number}" in used_ids:
        next_number += 1
    return f"{prefix}-{next_number}"


@app.post("/projects/{report_id}/artifacts")
def create_manual_artifact(report_id: str, request: ManualArtifactCreateRequest):
    """Create a user-authored STPA artifact in the report's standard collection."""
    data = load_report(report_id)
    if not data:
        raise HTTPException(status_code=404, detail="Report not found.")

    report = FullSTPAReport.model_validate(data)
    artifact_type = request.artifact_type.strip().lower()
    values = request.data

    try:
        if artifact_type == "uca":
            action = next(
                (
                    item
                    for item in report.control_structure.control_actions
                    if str(item.id) == str(values.get("control_action_id", ""))
                ),
                None,
            )
            if action is None:
                raise HTTPException(status_code=422, detail="Select a valid control action.")
            hazard = next(
                (
                    item
                    for item in report.hazards
                    if str(item.id) == str(values.get("related_hazard_id", ""))
                ),
                None,
            )
            if hazard is None:
                raise HTTPException(status_code=422, detail="Select a valid hazard.")
            phase = next(
                (
                    item
                    for item in report.control_structure.mission_phases
                    if str(item.id) == str(values.get("mission_phase_id", ""))
                ),
                None,
            ) if values.get("mission_phase_id") else None
            if values.get("mission_phase_id") and phase is None:
                raise HTTPException(status_code=422, detail="Select a valid mission phase.")

            source = next(
                item for item in report.control_structure.controllers
                if str(item.id) == str(action.source_controller)
            )
            target_collection = (
                report.control_structure.controllers
                if str(getattr(action.target_type, "value", action.target_type)) == "controller"
                else report.control_structure.controlled_processes
            )
            target = next(
                item for item in target_collection
                if str(item.id) == str(action.target_id)
            )
            description = str(values.get("description", "")).strip()
            if not description:
                raise HTTPException(status_code=422, detail="UCA description is required.")
            uca = UnsafeControlAction(
                id=_next_manual_id(_all_report_ucas(report), "UCA"),
                control_action_id=action.id,
                control_action_name=action.name,
                source_controller_id=source.id,
                source_controller_name=source.name,
                target_type=action.target_type,
                target_id=action.target_id,
                target_name=target.name,
                target_process_id=(
                    action.target_id
                    if str(getattr(action.target_type, "value", action.target_type))
                    == "controlled_process"
                    else None
                ),
                target_process_name=(
                    target.name
                    if str(getattr(action.target_type, "value", action.target_type))
                    == "controlled_process"
                    else None
                ),
                uca_type=values.get("uca_type"),
                mission_phase_id=phase.id if phase else None,
                mission_phase_name=phase.name if phase else None,
                related_hazards=[
                    HazardReference(
                        id=hazard.id,
                        name=hazard.name,
                        description=hazard.description,
                    )
                ],
                related_hazard_id=hazard.id,
                related_hazard_description=hazard.description,
                description=description,
                priority=values.get("priority") or "Medium",
                candidate_valid=True,
                candidate_validation_status="accepted",
            )
            report.unsafe_control_actions.append(uca)
            _refresh_uca_summary(report)
        elif artifact_type == "safety_constraint":
            uca = next(
                (
                    item
                    for item in _all_report_ucas(report)
                    if str(item.id) == str(values.get("source_uca_id", ""))
                ),
                None,
            )
            if uca is None:
                raise HTTPException(status_code=422, detail="Select a valid UCA.")
            description = str(values.get("constraint_text", "")).strip()
            if not description:
                raise HTTPException(
                    status_code=422, detail="Safety constraint text is required."
                )
            report.safety_constraints.append(
                SafetyConstraint(
                    id=_next_manual_id(report.safety_constraints, "SC"),
                    source_uca_id=uca.id,
                    source_uca_description=uca.description,
                    control_action_id=uca.control_action_id,
                    control_action_name=uca.control_action_name,
                    mission_phase_id=uca.mission_phase_id,
                    mission_phase_name=uca.mission_phase_name,
                    related_hazard_id=uca.related_hazard_id,
                    related_hazard_description=uca.related_hazard_description,
                    constraint_text=description,
                    rationale=str(values.get("rationale", "")).strip() or None,
                    priority=values.get("priority") or "Medium",
                )
            )
            report.summary.total_safety_constraints = len(report.safety_constraints)
        elif artifact_type == "system_constraint":
            description = str(values.get("description", "")).strip()
            if not description:
                raise HTTPException(
                    status_code=422, detail="System constraint text is required."
                )
            related_hazards = list(
                dict.fromkeys(map(str, values.get("related_hazards", [])))
            )
            known_hazards = {str(item.id) for item in report.hazards}
            unknown_hazards = set(related_hazards) - known_hazards
            if unknown_hazards:
                raise HTTPException(
                    status_code=422,
                    detail=f"Unknown hazard IDs: {', '.join(sorted(unknown_hazards))}",
                )
            if not related_hazards:
                raise HTTPException(
                    status_code=422,
                    detail="Select at least one related hazard.",
                )
            report.system_constraints.append(
                SystemConstraint(
                    id=_next_manual_id(report.system_constraints, "SSC"),
                    description=description,
                    related_hazards=related_hazards,
                )
            )
            report.summary.total_system_constraints = len(report.system_constraints)
        elif artifact_type == "loss_scenario":
            uca = next(
                (
                    item
                    for item in _all_report_ucas(report)
                    if str(item.id) == str(values.get("source_uca_id", ""))
                ),
                None,
            )
            if uca is None:
                raise HTTPException(status_code=422, detail="Select a valid UCA.")
            description = str(values.get("scenario_description", "")).strip()
            category = str(values.get("scenario_category", "")).strip()
            if not description or not category:
                raise HTTPException(
                    status_code=422,
                    detail="Scenario category and description are required.",
                )
            related_loss_ids = []
            related_loss_descriptions = []
            if uca.related_hazard_id:
                hazard = next(
                    (
                        item
                        for item in report.hazards
                        if str(item.id) == str(uca.related_hazard_id)
                    ),
                    None,
                )
                if hazard:
                    related_loss_ids = list(map(str, hazard.related_losses))
                    loss_descriptions = {
                        str(item.id): item.description for item in report.losses
                    }
                    related_loss_descriptions = [
                        loss_descriptions[loss_id]
                        for loss_id in related_loss_ids
                        if loss_id in loss_descriptions
                    ]
            report.loss_scenarios.append(
                LossScenario(
                    id=_next_manual_id(report.loss_scenarios, "LS"),
                    source_uca_id=uca.id,
                    source_uca_description=uca.description,
                    control_action_id=uca.control_action_id,
                    control_action_name=uca.control_action_name,
                    mission_phase_id=uca.mission_phase_id,
                    mission_phase_name=uca.mission_phase_name,
                    related_hazard_id=uca.related_hazard_id,
                    related_hazard_description=uca.related_hazard_description,
                    related_loss_ids=related_loss_ids,
                    related_loss_descriptions=related_loss_descriptions,
                    scenario_category=category,
                    scenario_description=description,
                    possible_causes=values.get("possible_causes") or [],
                    suggested_mitigations=values.get("suggested_mitigations") or [],
                    priority=values.get("priority") or "Medium",
                )
            )
            report.summary.total_loss_scenarios = len(report.loss_scenarios)
        else:
            raise HTTPException(
                status_code=422,
                detail="Artifact type must be uca, safety_constraint, system_constraint, or loss_scenario.",
            )
    except HTTPException:
        raise
    except (ValueError, TypeError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    updated_report = report.model_dump(mode="json")
    update_report(report_id, updated_report)
    return {"report_id": report_id, "report": updated_report}


@app.post("/projects/extract-losses")
def extract_project_losses(
    project: STPAProject
):
    """
    Extract unacceptable losses from the system description using the LLM.
    """

    losses = extract_losses(
        project.system_description
    )

    return {
        "project_id": project.id,
        "project_name": project.name,
        "losses": losses,
        "summary": {
            "total_losses": len(losses)
        }
    }

@app.post("/projects/extract-hazards")
def extract_project_hazards(
    project: STPAProject
):
    """
    Extract system-level hazards from the system description.

    If losses are provided in the request, those are used.
    If not, losses are extracted first.
    """

    if project.losses:
        losses = project.losses
    else:
        losses = extract_losses(
            project.system_description
        )

    hazards = extract_hazards(
        project.system_description,
        losses
    )
    try:
        system_constraints = extract_system_constraints(
            project.system_description,
            hazards,
        )
    except Exception as error:
        print("System constraint extraction failed.")
        print(error)
        system_constraints = []

    return {
        "project_id": project.id,
        "project_name": project.name,
        "losses": losses,
        "hazards": hazards,
        "system_constraints": system_constraints,
        "summary": {
            "total_losses": len(losses),
            "total_hazards": len(hazards),
            "total_system_constraints": len(system_constraints),
        }
    }

@app.post("/projects/export-full-analysis")
def export_full_analysis(
    project: STPAProject,
    minimum_priority: str = "Medium",
):
    """
    Generate a full STPA analysis and export it as JSON and Markdown.
    """

    report = generate_full_stpa_report(
        project,
        minimum_priority
    )

    json_path = export_report_to_json(
        report
    )

    markdown_path = export_report_to_markdown(
        report
    )

    return {
        "project_id": report.project_id,
        "project_name": report.project_name,
        "json_export": json_path,
        "markdown_export": markdown_path,
        "summary": report.summary
    }

@app.post("/projects/review-item")
def review_item_by_id(
    request: ReviewItemRequest
):

    data = load_report(
        request.report_id
    )

    if not data:
        raise HTTPException(status_code=404, detail="Report not found")

    try:
        report_obj = FullSTPAReport.model_validate(data)

    except AttributeError:
        report_obj = FullSTPAReport(**data)

    try:
        updated_item = update_review_status(
            report=report_obj,
            item_id=request.item_id,
            status=request.status,
            reviewer=request.reviewer,
            comment=request.comment,
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error

    report_obj.summary.pending_uca_candidates = sum(
        uca.review_status == "Pending" for uca in report_obj.unsafe_control_actions
    )

    if hasattr(report_obj, "model_dump"):
        updated_data = report_obj.model_dump()

    else:
        updated_data = report_obj.dict()

    if not update_report(request.report_id, updated_data):
        raise HTTPException(status_code=404, detail="Report not found")

    return {
        "updated_item": updated_item,
        "report_id": request.report_id,
        "report": updated_data,
    }



@app.post("/projects/review-summary")
def review_summary(
    project: STPAProject,
    minimum_priority: str = "Medium"
):
    """
    Generate a report and return review status summary.
    """

    report = generate_full_stpa_report(
        project,
        minimum_priority
    )

    return get_review_summary(report)

def _uca_signature(uca) -> tuple:
    return (
        str(uca.control_action_id),
        str(getattr(uca.uca_type, "value", uca.uca_type)),
        str(uca.mission_phase_id or ""),
        str(uca.candidate_context_key or uca.context_hint or "").strip().lower(),
        str(uca.timing_reference or "").strip().lower(),
        str(uca.termination_condition or "").strip().lower(),
        str(getattr(uca.duration_subtype, "value", uca.duration_subtype) or ""),
    )


def _all_report_ucas(report: FullSTPAReport) -> list:
    collections = (
        report.unsafe_control_actions,
        report.unsupported_uca_candidates,
        report.failed_uca_candidates,
        report.unattempted_uca_candidates,
        report.rejected_uca_candidates,
    )
    return [uca for collection in collections for uca in collection]


def _refresh_uca_summary(report: FullSTPAReport) -> None:
    candidates = _all_report_ucas(report)
    report.summary.total_uca_candidates = len(candidates)
    report.summary.total_ucas = len(report.unsafe_control_actions)
    report.summary.accepted_ucas = len(report.unsafe_control_actions)
    report.summary.rejected_uca_candidates = len(report.rejected_uca_candidates)
    report.summary.pending_uca_candidates = sum(
        str(getattr(uca.review_status, "value", uca.review_status)).casefold()
        == "pending"
        for uca in report.unsafe_control_actions
    )
    report.summary.refined_ucas = sum(
        bool(uca.refined_context and uca.refined_description)
        for uca in report.unsafe_control_actions
    )
    report.summary.provisional_ucas = sum(
        str(getattr(uca.refinement_status, "value", uca.refinement_status))
        in {"provisional", "selected"}
        for uca in candidates
    )
    report.summary.failed_uca_refinements = len(report.failed_uca_candidates)
    report.summary.unsupported_uca_refinements = len(
        report.unsupported_uca_candidates
    )
    report.summary.total_safety_constraints = len(report.safety_constraints)
    report.summary.total_loss_scenarios = len(report.loss_scenarios)


def _remove_hazards(report: FullSTPAReport, hazard_ids: set[str]) -> set[str]:
    hazard_ids = {str(hazard_id) for hazard_id in hazard_ids}
    if not hazard_ids:
        return set()

    report.hazards = [
        hazard for hazard in report.hazards if str(hazard.id) not in hazard_ids
    ]
    all_candidates = [
        *_all_report_ucas(report),
        *report.rejected_unsafe_control_actions,
    ]
    related_uca_ids = set()
    for uca in all_candidates:
        references = {
            str(getattr(reference, "id", ""))
            for reference in uca.related_hazards
        }
        if (
            references.intersection(hazard_ids)
            or str(uca.related_hazard_id or "") in hazard_ids
        ):
            related_uca_ids.add(str(uca.id))

    for uca_id in related_uca_ids:
        delete_uca(report, uca_id)

    report.safety_constraints = [
        item
        for item in report.safety_constraints
        if str(item.related_hazard_id or "") not in hazard_ids
    ]
    report.loss_scenarios = [
        item
        for item in report.loss_scenarios
        if str(item.related_hazard_id or "") not in hazard_ids
    ]

    retained_system_constraints = []
    for constraint in report.system_constraints:
        constraint.related_hazards = [
            related_id
            for related_id in constraint.related_hazards
            if str(related_id) not in hazard_ids
        ]
        if constraint.related_hazards:
            retained_system_constraints.append(constraint)
    report.system_constraints = retained_system_constraints
    report.summary.total_system_constraints = len(report.system_constraints)
    return related_uca_ids


@app.post("/projects/{report_id}/hazards")
def add_hazard(report_id: str, request: HazardCreateRequest):
    """Add a user-authored hazard to a saved report."""
    data = load_report(report_id)
    if not data:
        raise HTTPException(status_code=404, detail="Report not found.")

    description = request.description.strip()
    if not description:
        raise HTTPException(status_code=422, detail="Hazard description is required.")

    report = FullSTPAReport.model_validate(data)
    known_loss_ids = {str(loss.id) for loss in report.losses}
    related_loss_ids = list(dict.fromkeys(map(str, request.related_losses)))
    unknown_loss_ids = set(related_loss_ids) - known_loss_ids
    if unknown_loss_ids:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown related loss IDs: {', '.join(sorted(unknown_loss_ids))}",
        )

    used_numbers = {
        int(str(hazard.id).split("-", 1)[1])
        for hazard in report.hazards
        if str(hazard.id).startswith("H-")
        and str(hazard.id).split("-", 1)[1].isdigit()
    }
    next_number = max(used_numbers, default=0) + 1
    while f"H-{next_number}" in {str(hazard.id) for hazard in report.hazards}:
        next_number += 1

    report.hazards.append(
        Hazard(
            id=f"H-{next_number}",
            name=request.name.strip() or None if request.name else None,
            description=description,
            affected_component=(
                request.affected_component.strip() or None
                if request.affected_component
                else None
            ),
            related_losses=related_loss_ids,
        )
    )
    updated_report = report.model_dump(mode="json")
    update_report(report_id, updated_report)
    return {"report_id": report_id, "report": updated_report}


@app.put("/projects/{report_id}/hazards/{hazard_id}")
def update_hazard(
    report_id: str,
    hazard_id: str,
    request: HazardUpdateRequest,
):
    """Edit a hazard and refresh the report's embedded hazard references."""
    data = load_report(report_id)
    if not data:
        raise HTTPException(status_code=404, detail="Report not found.")

    report = FullSTPAReport.model_validate(data)
    hazard = next(
        (item for item in report.hazards if str(item.id) == str(hazard_id)),
        None,
    )
    if hazard is None:
        raise HTTPException(status_code=404, detail=f"Hazard {hazard_id} was not found.")
    description = request.description.strip()
    if not description:
        raise HTTPException(status_code=422, detail="Hazard description is required.")

    known_loss_ids = {str(loss.id) for loss in report.losses}
    related_loss_ids = list(dict.fromkeys(map(str, request.related_losses)))
    unknown_loss_ids = set(related_loss_ids) - known_loss_ids
    if unknown_loss_ids:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown related loss IDs: {', '.join(sorted(unknown_loss_ids))}",
        )

    hazard.name = request.name.strip() or None if request.name else None
    hazard.description = description
    hazard.affected_component = (
        request.affected_component.strip() or None
        if request.affected_component
        else None
    )
    hazard.related_losses = related_loss_ids

    hazard_id = str(hazard.id)
    for uca in _all_report_ucas(report):
        matching_refs = [
            reference for reference in uca.related_hazards
            if str(reference.id) == hazard_id
        ]
        for reference in matching_refs:
            reference.name = hazard.name
            reference.description = hazard.description
        if str(uca.related_hazard_id or "") == hazard_id:
            uca.related_hazard_description = hazard.description
            if not matching_refs:
                uca.related_hazards.append(
                    HazardReference(
                        id=hazard.id,
                        name=hazard.name,
                        description=hazard.description,
                    )
                )

    for item in [*report.safety_constraints, *report.loss_scenarios]:
        if str(item.related_hazard_id or "") == hazard_id:
            item.related_hazard_description = hazard.description
    loss_by_id = {str(loss.id): loss.description for loss in report.losses}
    for scenario in report.loss_scenarios:
        if str(scenario.related_hazard_id or "") == hazard_id:
            scenario.related_loss_ids = related_loss_ids
            scenario.related_loss_descriptions = [
                loss_by_id[loss_id] for loss_id in related_loss_ids
            ]

    updated_report = report.model_dump(mode="json")
    update_report(report_id, updated_report)
    return {"report_id": report_id, "report": updated_report}


@app.post("/projects/{report_id}/losses")
def add_loss(report_id: str, request: LossCreateRequest):
    """Add a user-authored loss to a saved report."""
    data = load_report(report_id)
    if not data:
        raise HTTPException(status_code=404, detail="Report not found.")

    description = request.description.strip()
    if not description:
        raise HTTPException(status_code=422, detail="Loss description is required.")

    report = FullSTPAReport.model_validate(data)
    used_numbers = {
        int(str(loss.id).split("-", 1)[1])
        for loss in report.losses
        if str(loss.id).startswith("L-")
        and str(loss.id).split("-", 1)[1].isdigit()
    }
    next_number = max(used_numbers, default=0) + 1
    while f"L-{next_number}" in {str(loss.id) for loss in report.losses}:
        next_number += 1

    report.losses.append(
        Loss(
            id=f"L-{next_number}",
            name=request.name.strip() or None if request.name else None,
            description=description,
        )
    )
    updated_report = report.model_dump(mode="json")
    update_report(report_id, updated_report)
    return {"report_id": report_id, "report": updated_report}


@app.put("/projects/{report_id}/losses/{loss_id}")
def update_loss(report_id: str, loss_id: str, request: LossUpdateRequest):
    """Edit a loss and refresh descriptions embedded in loss scenarios."""
    data = load_report(report_id)
    if not data:
        raise HTTPException(status_code=404, detail="Report not found.")

    report = FullSTPAReport.model_validate(data)
    loss = next(
        (item for item in report.losses if str(item.id) == str(loss_id)),
        None,
    )
    if loss is None:
        raise HTTPException(status_code=404, detail=f"Loss {loss_id} was not found.")
    description = request.description.strip()
    if not description:
        raise HTTPException(status_code=422, detail="Loss description is required.")

    loss.name = request.name.strip() or None if request.name else None
    loss.description = description
    loss_descriptions = {str(item.id): item.description for item in report.losses}
    for scenario in report.loss_scenarios:
        previous_descriptions = {
            str(related_id): previous_description
            for related_id, previous_description in zip(
                scenario.related_loss_ids,
                scenario.related_loss_descriptions,
            )
        }
        scenario.related_loss_descriptions = [
            loss_descriptions.get(str(related_id), previous_descriptions.get(str(related_id), ""))
            for related_id in scenario.related_loss_ids
        ]

    updated_report = report.model_dump(mode="json")
    update_report(report_id, updated_report)
    return {"report_id": report_id, "report": updated_report}


@app.delete("/projects/{report_id}/losses/{loss_id}")
def delete_loss(report_id: str, loss_id: str):
    """Delete a loss and clean up hazards and artifacts made orphaned by it."""
    data = load_report(report_id)
    if not data:
        raise HTTPException(status_code=404, detail="Report not found.")

    report = FullSTPAReport.model_validate(data)
    loss_id = str(loss_id)
    if not any(str(loss.id) == loss_id for loss in report.losses):
        raise HTTPException(
            status_code=404,
            detail=f"Loss {loss_id} was not found in the saved report.",
        )

    report.losses = [loss for loss in report.losses if str(loss.id) != loss_id]
    orphaned_hazard_ids = set()
    for hazard in report.hazards:
        original_related_loss_ids = [str(item) for item in hazard.related_losses]
        if loss_id not in original_related_loss_ids:
            continue
        hazard.related_losses = [
            related_id
            for related_id in original_related_loss_ids
            if related_id != loss_id
        ]
        if not hazard.related_losses:
            orphaned_hazard_ids.add(str(hazard.id))

    removed_scenarios = []
    retained_scenarios = []
    for scenario in report.loss_scenarios:
        related_ids = [str(item) for item in scenario.related_loss_ids]
        if loss_id not in related_ids:
            retained_scenarios.append(scenario)
            continue

        retained_indices = [
            index for index, related_id in enumerate(related_ids)
            if related_id != loss_id
        ]
        scenario.related_loss_ids = [related_ids[index] for index in retained_indices]
        if len(scenario.related_loss_descriptions) == len(related_ids):
            scenario.related_loss_descriptions = [
                scenario.related_loss_descriptions[index]
                for index in retained_indices
            ]
        if scenario.related_loss_ids:
            retained_scenarios.append(scenario)
        else:
            removed_scenarios.append(scenario)
    report.loss_scenarios = retained_scenarios

    deleted_uca_ids = _remove_hazards(report, orphaned_hazard_ids)
    _refresh_uca_summary(report)
    report.summary.total_loss_scenarios = len(report.loss_scenarios)
    updated_report = report.model_dump(mode="json")
    update_report(report_id, updated_report)
    return {
        "report_id": report_id,
        "deleted_loss_id": loss_id,
        "deleted_hazard_ids": sorted(orphaned_hazard_ids),
        "deleted_uca_ids": sorted(deleted_uca_ids),
        "deleted_loss_scenario_ids": sorted(
            str(scenario.id) for scenario in removed_scenarios
        ),
        "report": updated_report,
    }


@app.delete("/projects/{report_id}/hazards/{hazard_id}")
def delete_hazard(report_id: str, hazard_id: str):
    """Delete a hazard and UCAs that reference it, including their artifacts."""
    data = load_report(report_id)
    if not data:
        raise HTTPException(status_code=404, detail="Report not found.")

    report = FullSTPAReport.model_validate(data)
    hazard_id = str(hazard_id)
    if not any(str(hazard.id) == hazard_id for hazard in report.hazards):
        raise HTTPException(
            status_code=404,
            detail=f"Hazard {hazard_id} was not found in the saved report.",
        )

    related_uca_ids = _remove_hazards(report, {hazard_id})
    _refresh_uca_summary(report)
    report.summary.total_system_constraints = len(report.system_constraints)
    updated_report = report.model_dump(mode="json")
    update_report(report_id, updated_report)
    return {
        "report_id": report_id,
        "deleted_hazard_id": hazard_id,
        "deleted_uca_ids": sorted(related_uca_ids),
        "report": updated_report,
    }


@app.put("/projects/{report_id}/ucas/{uca_id}")
def update_uca(report_id: str, uca_id: str, request: UcaUpdateRequest):
    """Edit a UCA and keep its linked constraints and scenarios in sync."""
    data = load_report(report_id)
    if not data:
        raise HTTPException(status_code=404, detail="Report not found.")

    report = FullSTPAReport.model_validate(data)
    matching_ucas = [
        item for item in _all_report_ucas(report)
        if str(item.id) == str(uca_id)
    ]
    if not matching_ucas:
        raise HTTPException(status_code=404, detail=f"UCA {uca_id} was not found.")
    description = request.description.strip()
    if not description:
        raise HTTPException(status_code=422, detail="UCA description is required.")

    action = next(
        (
            item
            for item in report.control_structure.control_actions
            if str(item.id) == str(request.control_action_id)
        ),
        None,
    )
    if action is None:
        raise HTTPException(status_code=422, detail="Select a valid control action.")
    related_hazard_ids = list(dict.fromkeys(map(str, request.related_hazard_ids)))
    hazards_by_id = {str(item.id): item for item in report.hazards}
    unknown_hazard_ids = set(related_hazard_ids) - set(hazards_by_id)
    if unknown_hazard_ids:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown hazard IDs: {', '.join(sorted(unknown_hazard_ids))}",
        )
    phase = next(
        (
            item for item in report.control_structure.mission_phases
            if str(item.id) == str(request.mission_phase_id)
        ),
        None,
    ) if request.mission_phase_id else None
    if request.mission_phase_id and phase is None:
        raise HTTPException(status_code=422, detail="Select a valid mission phase.")

    source = next(
        item for item in report.control_structure.controllers
        if str(item.id) == str(action.source_controller)
    )
    action_target_type = str(
        getattr(action.target_type, "value", action.target_type)
    )
    target_collection = (
        report.control_structure.controllers
        if action_target_type == "controller"
        else report.control_structure.controlled_processes
    )
    target = next(
        item for item in target_collection
        if str(item.id) == str(action.target_id)
    )
    references = [
        HazardReference(
            id=hazard.id,
            name=hazard.name,
            description=hazard.description,
        )
        for hazard in (hazards_by_id[hazard_id] for hazard_id in related_hazard_ids)
    ]
    primary_hazard = references[0] if references else None
    for uca in matching_ucas:
        if uca.refined_description:
            uca.refined_description = description
        else:
            uca.description = description
        uca.control_action_id = action.id
        uca.control_action_name = action.name
        uca.source_controller_id = source.id
        uca.source_controller_name = source.name
        uca.target_type = action.target_type
        uca.target_id = action.target_id
        uca.target_name = target.name
        uca.target_process_id = (
            action.target_id if action_target_type == "controlled_process" else None
        )
        uca.target_process_name = (
            target.name if action_target_type == "controlled_process" else None
        )
        uca.uca_type = request.uca_type
        uca.priority = request.priority.strip() or "Medium"
        uca.mission_phase_id = phase.id if phase else None
        uca.mission_phase_name = phase.name if phase else None
        uca.related_hazards = references
        uca.related_hazard_id = primary_hazard.id if primary_hazard else None
        uca.related_hazard_description = (
            primary_hazard.description if primary_hazard else None
        )

    for constraint in report.safety_constraints:
        if str(constraint.source_uca_id) != str(uca_id):
            continue
        constraint.source_uca_description = (
            matching_ucas[0].refined_description or matching_ucas[0].description
        )
        constraint.control_action_id = action.id
        constraint.control_action_name = action.name
        constraint.mission_phase_id = phase.id if phase else None
        constraint.mission_phase_name = phase.name if phase else None
        constraint.related_hazard_id = primary_hazard.id if primary_hazard else None
        constraint.related_hazard_description = (
            primary_hazard.description if primary_hazard else None
        )

    losses_by_id = {str(item.id): item.description for item in report.losses}
    for scenario in report.loss_scenarios:
        if str(scenario.source_uca_id) != str(uca_id):
            continue
        scenario.source_uca_description = (
            matching_ucas[0].refined_description or matching_ucas[0].description
        )
        scenario.control_action_id = action.id
        scenario.control_action_name = action.name
        scenario.mission_phase_id = phase.id if phase else None
        scenario.mission_phase_name = phase.name if phase else None
        scenario.related_hazard_id = primary_hazard.id if primary_hazard else None
        scenario.related_hazard_description = (
            primary_hazard.description if primary_hazard else None
        )
        related_loss_ids = (
            [
                str(loss_id)
                for loss_id in hazards_by_id[primary_hazard.id].related_losses
            ]
            if primary_hazard
            else []
        )
        scenario.related_loss_ids = related_loss_ids
        scenario.related_loss_descriptions = [
            losses_by_id[loss_id]
            for loss_id in related_loss_ids
            if loss_id in losses_by_id
        ]

    updated_report = report.model_dump(mode="json")
    update_report(report_id, updated_report)
    return {"report_id": report_id, "report": updated_report}


@app.post("/projects/{report_id}/control-actions/{control_action_id}/ucas")
@tracked("UCA generation request")
def generate_control_action_ucas(
    report_id: str,
    control_action_id: str,
    request: dict | None = None,
):
    """Generate candidate UCAs and optionally score them for one action."""
    data = load_report(report_id)
    if not data:
        raise HTTPException(status_code=404, detail="Report not found.")

    report = FullSTPAReport.model_validate(data)
    action = next(
        (
            item
            for item in report.control_structure.control_actions
            if str(item.id) == str(control_action_id)
        ),
        None,
    )
    if action is None:
        raise HTTPException(status_code=404, detail="Control action not found.")

    regenerate = bool((request or {}).get("regenerate", False))
    if regenerate:
        # Also removes the safety constraints and loss scenarios derived from them.
        for uca_id in {
            str(uca.id)
            for uca in _all_report_ucas(report)
            if str(uca.control_action_id) == str(control_action_id)
        }:
            delete_uca(report, uca_id)

    existing_signatures = {
        _uca_signature(uca)
        for uca in _all_report_ucas(report)
    }

    structure = report.control_structure.model_copy(
        update={"control_actions": [action]}
    )
    generated = generate_unsafe_control_actions(
        system_description=report.system_description,
        control_structure=structure,
        hazards=report.hazards,
    )
    new_ucas, _ = reject_similar_ucas(
        [
            uca
            for uca in generated
            if _uca_signature(uca) not in existing_signatures
        ],
        _all_report_ucas(report),
    )
    duplicate_count = len(generated) - len(new_ucas)

    used_numbers = {
        int(str(uca.id).split("-", 1)[1])
        for uca in _all_report_ucas(report)
        if str(uca.id).startswith("UCA-")
        and str(uca.id).split("-", 1)[1].isdigit()
    }
    next_number = max(used_numbers, default=0) + 1
    for uca in new_ucas:
        while next_number in used_numbers:
            next_number += 1
        uca.id = f"UCA-{next_number}"
        used_numbers.add(next_number)
        next_number += 1

    analysis_ucas = [
        uca for uca in new_ucas
        if getattr(
            getattr(uca, "candidate_validation_status", None),
            "value",
            getattr(uca, "candidate_validation_status", None),
        ) != "rejected"
    ]
    rejected_ucas = [uca for uca in new_ucas if uca not in analysis_ucas]

    if analysis_ucas and environment_flag("USE_LLM_UCA_SCORING", default=False):
        analysis_ucas = score_ucas_with_llm(analysis_ucas)

    report.unsafe_control_actions.extend(analysis_ucas)
    report.rejected_uca_candidates.extend(rejected_ucas)

    all_candidates = _all_report_ucas(report)
    report.summary.total_uca_candidates = len(all_candidates)
    report.summary.total_ucas = len(report.unsafe_control_actions)
    report.summary.accepted_ucas = len(report.unsafe_control_actions)
    report.summary.refined_ucas = sum(
        bool(uca.refined_context and uca.refined_description)
        for uca in report.unsafe_control_actions
    )
    report.summary.provisional_ucas = sum(
        str(getattr(uca.refinement_status, "value", uca.refinement_status))
        in {"provisional", "selected"}
        for uca in all_candidates
    )
    report.summary.pending_uca_candidates = sum(
        str(uca.review_status).casefold() == "pending"
        for uca in report.unsafe_control_actions
    )
    report.summary.rejected_uca_candidates = len(report.rejected_uca_candidates)
    report.summary.total_safety_constraints = len(report.safety_constraints)
    report.summary.total_loss_scenarios = len(report.loss_scenarios)
    report.summary.refinement_complete = True
    report.summary.failed_uca_refinements = len(report.failed_uca_candidates)
    if hasattr(report.summary, "unsupported_uca_refinements"):
        report.summary.unsupported_uca_refinements = len(
            report.unsupported_uca_candidates
        )

    update_report(report_id, report.model_dump(mode="json"))
    updated_report = load_report(report_id)
    return {
        "report_id": report_id,
        "control_action_id": control_action_id,
        "candidate_count": len(new_ucas),
        "duplicate_count": duplicate_count,
        "generated_count": len(analysis_ucas),
        "unsupported_count": 0,
        "failed_count": 0,
        "total_uca_count": len(report.unsafe_control_actions),
        "report": updated_report,
    }

@app.delete("/projects/{report_id}/ucas/{uca_id}")
def delete_uca_by_id(report_id: str, uca_id: str):
    """Permanently delete a UCA and all artifacts derived from it."""
    data = load_report(report_id)
    if not data:
        raise HTTPException(status_code=404, detail="Report not found.")

    report = FullSTPAReport.model_validate(data)
    if not delete_uca(report, uca_id):
        raise HTTPException(
            status_code=404,
            detail=f"UCA {uca_id} was not found in the saved report.",
        )

    report.summary.total_uca_candidates = len(_all_report_ucas(report))
    report.summary.total_ucas = len(report.unsafe_control_actions)
    report.summary.accepted_ucas = len(report.unsafe_control_actions)
    report.summary.refined_ucas = sum(
        bool(uca.refined_context and uca.refined_description)
        for uca in report.unsafe_control_actions
    )
    report.summary.provisional_ucas = sum(
        str(getattr(uca.refinement_status, "value", uca.refinement_status))
        in {"provisional", "selected"}
        for uca in _all_report_ucas(report)
    )
    report.summary.refinement_complete = True
    report.summary.failed_uca_refinements = len(report.failed_uca_candidates)
    report.summary.unsupported_uca_refinements = len(
        report.unsupported_uca_candidates
    )
    report.summary.total_safety_constraints = len(report.safety_constraints)
    report.summary.total_loss_scenarios = len(report.loss_scenarios)

    update_report(report_id, report.model_dump(mode="json"))
    return {
        "report_id": report_id,
        "deleted_uca_id": uca_id,
        "report": report,
    }

def assign_artifact_ids(
    existing: list,
    new_items: list,
    prefix: str,
) -> None:
    used_numbers = {
        int(
            str(item.id).split("-", 1)[1]
        )
        for item in existing
        if (
            str(item.id).startswith(
                f"{prefix}-"
            )
            and str(item.id)
            .split("-", 1)[1]
            .isdigit()
        )
    }

    next_number = (
        max(used_numbers, default=0)
        + 1
    )

    for item in new_items:
        while next_number in used_numbers:
            next_number += 1

        item.id = (
            f"{prefix}-{next_number}"
        )

        used_numbers.add(next_number)
        next_number += 1

@app.post(
    "/projects/{report_id}/generate-loss-scenarios"
)
def generate_loss_scenarios_for_report(
    report_id: str,
    request: LossScenarioGenerationRequest,
):
    data = load_report(report_id)

    if not data:
        raise HTTPException(
            status_code=404,
            detail="Report not found.",
        )

    report = FullSTPAReport.model_validate(
        data
    )

    ucas_by_id = {}
    for uca in _all_report_ucas(report):
        ucas_by_id.setdefault(str(uca.id), uca)
    ucas = list(ucas_by_id.values())

    if not ucas:
        raise HTTPException(
            status_code=400,
            detail="No generated UCAs are available.",
        )

    if request.regenerate:
        report.loss_scenarios = []

    existing_scenario_uca_ids = {
        str(item.source_uca_id)
        for item in report.loss_scenarios
    }

    scenario_ucas = [
        uca
        for uca in ucas
        if str(uca.id)
        not in existing_scenario_uca_ids
    ]

    new_scenarios = generate_loss_scenarios(
        ucas=scenario_ucas,
        hazards=report.hazards,
        losses=report.losses,
        minimum_priority="Unclassified",
    )

    assign_artifact_ids(
        existing=report.loss_scenarios,
        new_items=new_scenarios,
        prefix="LS",
    )

    if (
        request.refine_scenarios
        and new_scenarios
    ):
        refine_loss_scenarios_with_llm(
            system_description=(
                report.system_description
            ),
            scenarios=new_scenarios,
            ucas=scenario_ucas,
            max_scenarios=len(
                new_scenarios
            ),
        )

    report.loss_scenarios.extend(
        new_scenarios
    )

    report.summary.total_loss_scenarios = (
        len(report.loss_scenarios)
    )

    update_report(
        report_id,
        report.model_dump(mode="json"),
    )

    return {
        "report_id": report_id,
        "loss_scenario_count": len(
            new_scenarios
        ),
        "total_loss_scenarios": len(
            report.loss_scenarios
        ),
        "report": report,
    }


@app.put("/projects/{report_id}/loss-scenarios/{scenario_id}")
def update_loss_scenario(
    report_id: str,
    scenario_id: str,
    request: LossScenarioUpdateRequest,
):
    """Edit a loss scenario, including its user-authored mitigations."""
    data = load_report(report_id)
    if not data:
        raise HTTPException(status_code=404, detail="Report not found.")

    report = FullSTPAReport.model_validate(data)
    scenario = next(
        (item for item in report.loss_scenarios if str(item.id) == str(scenario_id)),
        None,
    )
    if scenario is None:
        raise HTTPException(
            status_code=404,
            detail=f"Loss scenario {scenario_id} was not found.",
        )
    category = request.scenario_category.strip()
    description = request.scenario_description.strip()
    if not category or not description:
        raise HTTPException(
            status_code=422,
            detail="Scenario category and description are required.",
        )

    scenario.scenario_category = category
    scenario.scenario_description = description
    scenario.possible_causes = [
        item.strip() for item in request.possible_causes if item.strip()
    ]
    scenario.suggested_mitigations = [
        item.strip() for item in request.suggested_mitigations if item.strip()
    ]
    scenario.priority = request.priority.strip() or "Medium"
    scenario.refined_scenario_description = None
    scenario.refined_possible_causes = None
    scenario.refined_suggested_mitigations = None
    scenario.refinement_rationale = None

    report.summary.total_loss_scenarios = len(report.loss_scenarios)
    updated_report = report.model_dump(mode="json")
    update_report(report_id, updated_report)
    return {"report_id": report_id, "report": updated_report}


@app.get("/projects")
def get_saved_projects():
    return list_reports()


@app.get("/projects/{report_id}")
def get_report(report_id: str):

    report = load_report(report_id)

    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    return report

MAX_UPLOAD_SIZE = 25 * 1024 * 1024


@app.post("/projects/extract-system-from-pdf")
async def extract_system_from_uploaded_pdf(
    file: UploadFile = File(...)
):
    """
    Uploads a PDF and extracts an STPA-oriented system description.
    """

    if file.content_type not in {
        "application/pdf",
        "application/x-pdf",
    }:
        raise HTTPException(
            status_code=415,
            detail="Only PDF files are supported.",
        )

    pdf_bytes = await file.read()

    if not pdf_bytes:
        raise HTTPException(
            status_code=400,
            detail="The uploaded PDF is empty.",
        )

    if len(pdf_bytes) > MAX_UPLOAD_SIZE:
        raise HTTPException(
            status_code=413,
            detail="The PDF exceeds the 25 MB upload limit.",
        )

    if not pdf_bytes.startswith(
        b"%PDF"
    ):
        raise HTTPException(
            status_code=400,
            detail="The uploaded file is not a valid PDF.",
        )

    try:
        extraction = extract_system_from_pdf(
            pdf_bytes
        )

        return {
            "filename": file.filename,
            "extraction": extraction,
        }

    except Exception as error:
        import traceback

        traceback.print_exc()

        raise HTTPException(
            status_code=500,
            detail=(
                "PDF system extraction failed: "
                f"{error}"
            ),
        ) from error

    finally:
        await file.close()

@app.post(
    "/projects/extract-control-structure"
)
def extract_project_control_structure(
    project: STPAProject,
):
    """
    Extract and persist the base STPA model with system constraints,
    but without generating UCAs, UCA-derived constraints, or scenarios.
    """
    try:
        control_structure = (
            extract_control_structure_staged(
                project.system_description
            )
        )

        validation_issues = (
            validate_control_structure(
                control_structure
            )
        )

        if project.losses:
            losses = project.losses
        else:
            losses = extract_losses(
                project.system_description
            )

        if project.hazards:
            hazards = project.hazards
        elif losses:
            hazards = extract_hazards(
                project.system_description,
                losses,
            )
        else:
            hazards = []

        try:
            system_constraints = extract_system_constraints(
                project.system_description,
                hazards,
            )
        except Exception as error:
            print("System constraint extraction failed.")
            print(error)
            system_constraints = []
            validation_issues.append(
                "Automatic system safety constraint extraction failed."
            )

        summary = STPASummary(
            total_mission_phases=len(
                control_structure.mission_phases
            ),
            total_controllers=len(
                control_structure.controllers
            ),
            total_controlled_processes=len(
                control_structure
                .controlled_processes
            ),
            total_control_actions=len(
                control_structure.control_actions
            ),
            total_feedback_paths=len(
                control_structure.feedback
            ),
            total_validation_issues=len(
                validation_issues
            ),
            total_uca_candidates=0,
            total_ucas=0,
            accepted_ucas=0,
            rejected_uca_candidates=0,
            pending_uca_candidates=0,
            refined_ucas=0,
            provisional_ucas=0,
            failed_uca_refinements=0,
            refinement_limit=0,
            refinement_complete=True,
            critical_priority_ucas=0,
            high_priority_ucas=0,
            medium_priority_ucas=0,
            low_priority_ucas=0,
            total_safety_constraints=0,
            total_system_constraints=len(system_constraints),
            total_loss_scenarios=0,
            minimum_priority="Low",
        )

        report = FullSTPAReport(
            project_id=project.id,
            project_name=project.name,
            system_description=(
                project.system_description
            ),
            losses=losses,
            hazards=hazards,
            control_structure=control_structure,
            validation_issues=validation_issues,
            unsafe_control_actions=[],
            unsupported_uca_candidates=[],
            failed_uca_candidates=[],
            unattempted_uca_candidates=[],
            rejected_uca_candidates=[],
            rejected_unsafe_control_actions=[],
            safety_constraints=[],
            system_constraints=system_constraints,
            loss_scenarios=[],
            summary=summary,
        )

        report_id = save_report(report)

        return {
            "report_id": report_id,
            "report": report,
        }

    except Exception as error:
        import traceback

        traceback.print_exc()

        raise HTTPException(
            status_code=500,
            detail=(
                "Control-structure extraction "
                f"failed: {error}"
            ),
        ) from error
