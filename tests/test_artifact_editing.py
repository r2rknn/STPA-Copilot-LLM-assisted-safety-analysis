from app import main
from app.schemas.stpa import (
    ControlAction,
    ControlActionTargetType,
    ControlledProcess,
    ControlStructure,
    Controller,
    FullSTPAReport,
    Hazard,
    HazardReference,
    Loss,
    LossScenario,
    MissionPhase,
    SafetyConstraint,
    STPASummary,
    UnsafeControlAction,
)


def make_report():
    return FullSTPAReport(
        project_id="project-1",
        project_name="Edit test",
        system_description="System",
        control_structure=ControlStructure(
            mission_phases=[MissionPhase(id="MP-1", name="Cruise")],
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
        ),
        losses=[Loss(id="L-1", description="Original loss")],
        hazards=[
            Hazard(
                id="H-1",
                name="Hazard one",
                description="Original hazard",
                related_losses=["L-1"],
            )
        ],
        unsafe_control_actions=[
            UnsafeControlAction(
                id="UCA-1",
                control_action_id="CA-1",
                control_action_name="Set speed",
                uca_type="Not Provided",
                mission_phase_id="MP-1",
                mission_phase_name="Cruise",
                related_hazards=[
                    HazardReference(
                        id="H-1",
                        name="Hazard one",
                        description="Original hazard",
                    )
                ],
                related_hazard_id="H-1",
                related_hazard_description="Original hazard",
                description="Original unsafe action",
            )
        ],
        safety_constraints=[
            SafetyConstraint(
                id="SC-1",
                source_uca_id="UCA-1",
                source_uca_description="Original unsafe action",
                control_action_id="CA-1",
                control_action_name="Set speed",
                mission_phase_id="MP-1",
                mission_phase_name="Cruise",
                related_hazard_id="H-1",
                related_hazard_description="Original hazard",
                constraint_text="Original constraint",
            )
        ],
        loss_scenarios=[
            LossScenario(
                id="LS-1",
                source_uca_id="UCA-1",
                source_uca_description="Original unsafe action",
                control_action_id="CA-1",
                control_action_name="Set speed",
                mission_phase_id="MP-1",
                mission_phase_name="Cruise",
                related_hazard_id="H-1",
                related_hazard_description="Original hazard",
                related_loss_ids=["L-1"],
                related_loss_descriptions=["Original loss"],
                scenario_category="Controller failure",
                scenario_description="Original scenario",
                suggested_mitigations=["Original mitigation"],
                refined_scenario_description="Refined scenario",
                refined_suggested_mitigations=["Refined mitigation"],
            )
        ],
        summary=STPASummary(),
    )


def mock_report_storage(monkeypatch, report):
    stored = {"report": report.model_dump(mode="json")}
    monkeypatch.setattr(main, "load_report", lambda report_id: stored["report"])
    monkeypatch.setattr(
        main,
        "update_report",
        lambda report_id, data: stored.update(report=data),
    )
    return stored


def test_edit_loss_refreshes_scenario_loss_descriptions(monkeypatch):
    stored = mock_report_storage(monkeypatch, make_report())

    main.update_loss(
        "report-1",
        "L-1",
        main.LossUpdateRequest(name="Updated loss", description="Updated description"),
    )

    assert stored["report"]["losses"][0]["description"] == "Updated description"
    assert stored["report"]["loss_scenarios"][0]["related_loss_descriptions"] == [
        "Updated description"
    ]


def test_edit_hazard_refreshes_uca_and_scenario_references(monkeypatch):
    stored = mock_report_storage(monkeypatch, make_report())

    main.update_hazard(
        "report-1",
        "H-1",
        main.HazardUpdateRequest(
            name="Updated hazard",
            description="Updated hazard description",
            affected_component="Pump",
            related_losses=[],
        ),
    )

    updated = FullSTPAReport.model_validate(stored["report"])
    assert updated.hazards[0].name == "Updated hazard"
    assert updated.unsafe_control_actions[0].related_hazards[0].description == "Updated hazard description"
    assert updated.safety_constraints[0].related_hazard_description == "Updated hazard description"
    assert updated.loss_scenarios[0].related_hazard_description == "Updated hazard description"
    assert updated.loss_scenarios[0].related_loss_ids == []


def test_edit_uca_refreshes_derived_artifact_links(monkeypatch):
    stored = mock_report_storage(monkeypatch, make_report())

    main.update_uca(
        "report-1",
        "UCA-1",
        main.UcaUpdateRequest(
            control_action_id="CA-1",
            related_hazard_ids=["H-1"],
            mission_phase_id=None,
            uca_type="Provided",
            description="Edited unsafe action",
            priority="High",
        ),
    )

    updated = FullSTPAReport.model_validate(stored["report"])
    uca = updated.unsafe_control_actions[0]
    assert (uca.description, uca.uca_type.value, uca.priority) == (
        "Edited unsafe action",
        "Provided",
        "High",
    )
    assert uca.mission_phase_id is None
    assert updated.safety_constraints[0].source_uca_description == "Edited unsafe action"
    assert updated.safety_constraints[0].mission_phase_id is None
    assert updated.loss_scenarios[0].source_uca_description == "Edited unsafe action"
    assert updated.loss_scenarios[0].mission_phase_id is None


def test_edit_scenario_replaces_refined_text_and_mitigations(monkeypatch):
    stored = mock_report_storage(monkeypatch, make_report())

    main.update_loss_scenario(
        "report-1",
        "LS-1",
        main.LossScenarioUpdateRequest(
            scenario_category="Human error",
            scenario_description="Edited scenario",
            possible_causes=["Late response"],
            suggested_mitigations=["Add an alarm", "Test the alarm"],
            priority="High",
        ),
    )

    scenario = FullSTPAReport.model_validate(stored["report"]).loss_scenarios[0]
    assert scenario.scenario_category == "Human error"
    assert scenario.scenario_description == "Edited scenario"
    assert scenario.possible_causes == ["Late response"]
    assert scenario.suggested_mitigations == ["Add an alarm", "Test the alarm"]
    assert scenario.refined_scenario_description is None
    assert scenario.refined_suggested_mitigations is None
