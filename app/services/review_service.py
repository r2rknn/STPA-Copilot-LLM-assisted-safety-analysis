from typing import Optional

from app.schemas.stpa import FullSTPAReport, UnsafeControlAction


def uca_collections(report: FullSTPAReport):
    return (
        report.unsafe_control_actions,
        report.unsupported_uca_candidates,
        report.failed_uca_candidates,
        report.unattempted_uca_candidates,
        report.rejected_uca_candidates,
        report.rejected_unsafe_control_actions,
    )


def find_item_by_id(
    report,
    item_id: str,
):
    """
    Finds a reviewable STPA artifact by ID.
    """

    reviewable_collections = [
        report.losses,
        report.hazards,
        *uca_collections(report),
        report.loss_scenarios,
    ]

    for collection in reviewable_collections:
        for item in collection:
            if str(item.id) == str(item_id):
                return item

    return None


def update_review_status(
    report: FullSTPAReport,
    item_id: str,
    status: str,
    reviewer: Optional[str] = None,
    comment: Optional[str] = None
):
    """
    Updates review status of a specific item.
    """

    valid_statuses = [
        "Pending",
        "Approve",
        "Requires attention",
        "Decline",
        "Approved",
        "Rejected",
        "Needs Human Input",
    ]

    if status not in valid_statuses:
        raise ValueError(
            f"Invalid status: {status}. Must be {valid_statuses}"
        )

    item = find_item_by_id(report, item_id)

    if not item:
        raise ValueError(
            f"Item not found: {item_id}"
        )

    uca_only_statuses = {
        "Approve",
        "Requires attention",
        "Decline",
        "Needs Human Input",
    }
    if status in uca_only_statuses and not isinstance(item, UnsafeControlAction):
        raise ValueError(f"{status} is only available for UCAs")

    items = [item]
    if isinstance(item, UnsafeControlAction):
        items = [
            uca
            for collection in uca_collections(report)
            for uca in collection
            if str(uca.id) == str(item_id)
        ]

    for current in items:
        current.review_status = status
        if reviewer:
            current.reviewed_by = reviewer
        if comment is not None:
            current.review_comment = comment or None

    return item


def get_review_summary(report: FullSTPAReport):
    """
    Returns summary of review status across all artifacts.
    """

    summary = {
        "Loss": {"Pending": 0, "Approved": 0, "Rejected": 0},
        "Hazard": {"Pending": 0, "Approved": 0, "Rejected": 0},
        "UCA": {"Pending": 0, "Approve": 0, "Requires attention": 0, "Decline": 0},
        "Scenario": {"Pending": 0, "Approved": 0, "Rejected": 0},
    }

    for loss in report.losses:
        summary["Loss"][loss.review_status] += 1

    for hazard in report.hazards:
        summary["Hazard"][hazard.review_status] += 1

    for uca in report.unsafe_control_actions:
        status = {
            "Approved": "Approve",
            "Needs Human Input": "Requires attention",
            "Rejected": "Decline",
        }.get(uca.review_status, uca.review_status)
        summary["UCA"][status] += 1

    for scenario in report.loss_scenarios:
        summary["Scenario"][scenario.review_status] += 1

    return summary

def delete_uca(report: FullSTPAReport, uca_id: str) -> bool:
    """Delete one UCA candidate and all artifacts derived from it."""
    uca_id = str(uca_id)
    deleted = False

    for collection_name in (
        "unsafe_control_actions",
        "unsupported_uca_candidates",
        "failed_uca_candidates",
        "unattempted_uca_candidates",
        "rejected_uca_candidates",
        "rejected_unsafe_control_actions",
    ):
        collection = getattr(report, collection_name, [])
        retained = [item for item in collection if str(item.id) != uca_id]
        deleted = deleted or len(retained) != len(collection)
        setattr(report, collection_name, retained)

    if not deleted:
        return False

    report.safety_constraints = [
        item
        for item in report.safety_constraints
        if str(item.source_uca_id) != uca_id
    ]
    report.loss_scenarios = [
        item
        for item in report.loss_scenarios
        if str(item.source_uca_id) != uca_id
    ]
    return True
