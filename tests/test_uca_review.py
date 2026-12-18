import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import main
from app.schemas.stpa import (
    ControlStructure,
    FullSTPAReport,
    Hazard,
    ReviewItemRequest,
    STPASummary,
    UnsafeControlAction,
)
from app.services.review_service import get_review_summary, update_review_status


def make_uca(uca_id):
    return UnsafeControlAction(
        id=uca_id,
        control_action_id="CA-1",
        control_action_name="Hold",
        uca_type="Not Provided",
        description="Unsafe action",
    )


def make_report(**collections):
    return FullSTPAReport(
        project_id="project-1",
        project_name="Test",
        system_description="System",
        control_structure=ControlStructure(),
        summary=STPASummary(),
        **collections,
    )


@pytest.mark.parametrize(
    "collection",
    [
        "unsafe_control_actions",
        "unsupported_uca_candidates",
        "failed_uca_candidates",
        "unattempted_uca_candidates",
        "rejected_uca_candidates",
    ],
)
def test_review_candidate_collections_and_clear_comment(collection):
    report = make_report(**{collection: [make_uca("UCA-1")]})
    item = update_review_status(report, "UCA-1", "Needs Human Input", "Reviewer", "Clarify")
    assert (item.review_status, item.reviewed_by, item.review_comment) == (
        "Needs Human Input", "Reviewer", "Clarify"
    )
    update_review_status(report, "UCA-1", "Approved")
    assert item.review_comment == "Clarify"
    update_review_status(report, "UCA-1", "Rejected", comment="")
    assert item.review_comment is None


def test_review_updates_duplicate_uca_copies_and_summary():
    report = make_report(
        unsafe_control_actions=[make_uca("UCA-1"), make_uca("UCA-2")],
        rejected_uca_candidates=[make_uca("UCA-1")],
    )
    update_review_status(report, "UCA-1", "Requires attention", comment="Check")
    assert report.rejected_uca_candidates[0].review_status == "Requires attention"
    assert report.rejected_uca_candidates[0].review_comment == "Check"
    assert get_review_summary(report)["UCA"] == {
        "Pending": 1, "Approve": 0, "Requires attention": 1, "Decline": 0
    }


def test_review_endpoint_persists_status_and_refreshes_pending_summary(monkeypatch):
    report = make_report(unsafe_control_actions=[make_uca("UCA-1")])
    stored = {"report": report.model_dump(mode="json")}
    monkeypatch.setattr(main, "load_report", lambda report_id: stored["report"])

    def save(report_id, data):
        stored["report"] = data
        return True

    monkeypatch.setattr(main, "update_report", save)
    client = TestClient(main.app)
    for status in ("Approve", "Requires attention", "Decline"):
        response = client.post("/projects/review-item", json={
            "report_id": "report-1",
            "item_id": "UCA-1",
            "status": status,
            "comment": "Review notes",
        })
        assert response.status_code == 200
        loaded = FullSTPAReport.model_validate(stored["report"])
        assert loaded.unsafe_control_actions[0].review_status == status
        assert loaded.unsafe_control_actions[0].review_comment == "Review notes"
        assert loaded.summary.pending_uca_candidates == 0
        assert response.json()["report"]["unsafe_control_actions"][0]["review_status"] == status


def test_review_endpoint_reports_invalid_review_and_missing_report(monkeypatch):
    report = make_report(hazards=[Hazard(id="H-1", description="Hazard")])
    monkeypatch.setattr(main, "load_report", lambda report_id: report.model_dump(mode="json"))
    request = ReviewItemRequest(
        report_id="report-1", item_id="H-1", status="Requires attention",
    )
    with pytest.raises(HTTPException) as error:
        main.review_item_by_id(request)
    assert error.value.status_code == 400
    monkeypatch.setattr(main, "load_report", lambda report_id: None)
    with pytest.raises(HTTPException) as error:
        main.review_item_by_id(request)
    assert error.value.status_code == 404
