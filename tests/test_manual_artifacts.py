from app import main
from app.schemas.stpa import (
    ControlAction,
    ControlActionTargetType,
    ControlledProcess,
    ControlStructure,
    Controller,
    FullSTPAReport,
    Hazard,
    Loss,
    STPASummary,
    UnsafeControlAction,
)


def make_report():
    structure = ControlStructure(
        controllers=[Controller(id="C-1", name="Controller")],
        controlled_processes=[
            ControlledProcess(
                id="P-1",
                name="Process",
                source_controller_id=["C-1"],
            )
        ],
        control_actions=[
            ControlAction(
                id="CA-1",
                name="Set speed",
                source_controller="C-1",
                target_type=ControlActionTargetType.CONTROLLED_PROCESS,
                target_id="P-1",
            )
        ],
    )
    return FullSTPAReport(
        project_id="project-1",
        project_name="Manual test",
        system_description="System description",
        control_structure=structure,
        losses=[Loss(id="L-1", description="Loss of control")],
        hazards=[
            Hazard(
                id="H-1",
                description="The process operates unsafely.",
                related_losses=["L-1"],
            )
        ],
        summary=STPASummary(),
    )


def test_manual_project_creates_a_standard_saved_report(monkeypatch):
    report_id = "report-1"
    monkeypatch.setattr(main, "save_report", lambda report: report_id)

    result = main.create_manual_project(
        main.ManualProjectCreateRequest(
            project={
                "id": "project-1",
                "name": "Manual project",
                "system_description": "User-authored system",
            },
            control_structure={
                "controllers": [{"id": "C-1", "name": "Controller"}],
                "controlled_processes": [{"id": "P-1", "name": "Process"}],
                "control_actions": [{
                    "id": "CA-1",
                    "name": "Set speed",
                    "source_controller": "C-1",
                    "target_type": "controlled_process",
                    "target_id": "P-1",
                }],
            },
        )
    )

    assert result["report_id"] == report_id
    assert result["report"]["project_name"] == "Manual project"
    assert result["report"]["control_structure"]["control_actions"][0]["id"] == "CA-1"


def test_manual_artifacts_use_report_collections_and_uca_links(monkeypatch):
    current = {"report": make_report().model_dump(mode="json")}

    def save(report_id, data):
        current["report"] = data
        return True

    monkeypatch.setattr(main, "load_report", lambda report_id: current["report"])
    monkeypatch.setattr(main, "update_report", save)

    main.create_manual_artifact(
        "report-1",
        main.ManualArtifactCreateRequest(
            artifact_type="uca",
            data={
                "control_action_id": "CA-1",
                "related_hazard_id": "H-1",
                "uca_type": "Not Provided",
                "description": "Speed command is omitted.",
            },
        ),
    )
    uca = current["report"]["unsafe_control_actions"][0]
    assert uca["id"] == "UCA-1"
    assert uca["control_action_id"] == "CA-1"
    assert uca["related_hazards"][0]["id"] == "H-1"
    assert uca["candidate_validation_status"] == "accepted"
    assert uca["review_status"] == "Pending"

    main.create_manual_artifact(
        "report-1",
        main.ManualArtifactCreateRequest(
            artifact_type="safety_constraint",
            data={"source_uca_id": "UCA-1", "constraint_text": "The controller must issue speed commands."},
        ),
    )
    main.create_manual_artifact(
        "report-1",
        main.ManualArtifactCreateRequest(
            artifact_type="system_constraint",
            data={"description": "The system must remain controllable.", "related_hazards": ["H-1"]},
        ),
    )
    main.create_manual_artifact(
        "report-1",
        main.ManualArtifactCreateRequest(
            artifact_type="loss_scenario",
            data={
                "source_uca_id": "UCA-1",
                "scenario_category": "Controller failure",
                "scenario_description": "The process accelerates after the command is omitted.",
            },
        ),
    )

    report = FullSTPAReport.model_validate(current["report"])
    assert report.safety_constraints[0].source_uca_id == "UCA-1"
    assert report.system_constraints[0].related_hazards == ["H-1"]
    assert report.loss_scenarios[0].source_uca_id == "UCA-1"
    assert report.loss_scenarios[0].related_loss_ids == ["L-1"]
    assert report.summary.total_ucas == 1
    assert report.summary.total_safety_constraints == 1
    assert report.summary.total_system_constraints == 1
    assert report.summary.total_loss_scenarios == 1


def test_editing_control_structure_removes_artifacts_for_changed_actions(monkeypatch):
    report = make_report()
    uca = UnsafeControlAction(
        id="UCA-1",
        control_action_id="CA-1",
        control_action_name="Set speed",
        uca_type="Not Provided",
        description="Speed command is omitted.",
    )
    report.unsafe_control_actions = [uca]
    report.safety_constraints = []
    current = {"report": report.model_dump(mode="json")}
    monkeypatch.setattr(main, "load_report", lambda report_id: current["report"])
    monkeypatch.setattr(
        main,
        "update_report",
        lambda report_id, data: current.update(report=data),
    )

    structure = report.control_structure.model_copy(
        update={
            "control_actions": [
                report.control_structure.control_actions[0].model_copy(
                    update={"name": "Set a different speed"}
                )
            ]
        }
    )
    result = main.update_control_structure("report-1", structure)

    assert result["report"]["control_structure"]["control_actions"][0]["name"] == "Set a different speed"
    assert result["report"]["unsafe_control_actions"] == []
