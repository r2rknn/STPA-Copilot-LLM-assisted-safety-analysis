import json
from uuid import uuid4

from app.database import SessionLocal
from app.models import ReportDB

from app.schemas.stpa import FullSTPAReport


def save_report(report: FullSTPAReport):
    """
    Save STPA report into SQLite.
    """

    db = SessionLocal()

    try:
        report_id = str(uuid4())

        if hasattr(report, "model_dump"):
            data = report.model_dump()
        else:
            data = report.dict()

        db_report = ReportDB(
            id=report_id,
            project_id=report.project_id,
            project_name=report.project_name,
            report_json=json.dumps(data)
        )

        db.add(db_report)
        db.commit()

        return report_id

    finally:
        db.close()


def load_report(report_id: str):
    """
    Load report from database.
    """

    db = SessionLocal()

    try:
        db_report = db.query(ReportDB).filter(
            ReportDB.id == report_id
        ).first()

        if not db_report:
            return None

        data = json.loads(db_report.report_json)

        return data

    finally:
        db.close()


def list_reports():
    """Return saved report metadata for the project picker."""
    db = SessionLocal()

    try:
        reports = db.query(ReportDB).order_by(
            ReportDB.project_name,
            ReportDB.id,
        ).all()
        return [
            {
                "report_id": report.id,
                "project_id": report.project_id,
                "project_name": report.project_name,
            }
            for report in reports
        ]
    finally:
        db.close()


def update_report(report_id: str, updated_data: dict):
    """
    Update stored report JSON.
    """

    db = SessionLocal()

    try:
        db_report = db.query(ReportDB).filter(
            ReportDB.id == report_id
        ).first()

        if not db_report:
            return None

        db_report.report_json = json.dumps(updated_data)

        db.commit()

        return True

    finally:
        db.close()