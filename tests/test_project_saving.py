from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.models import ReportDB
from app.services import db_service


def test_list_reports_returns_saved_project_metadata_in_name_order(monkeypatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
    )
    ReportDB.metadata.create_all(bind=engine)
    test_session = sessionmaker(bind=engine)

    with test_session() as db:
        db.add_all(
            [
                ReportDB(
                    id="report-b",
                    project_id="project-b",
                    project_name="Beta",
                    report_json="{}",
                ),
                ReportDB(
                    id="report-a",
                    project_id="project-a",
                    project_name="Alpha",
                    report_json="{}",
                ),
            ]
        )
        db.commit()

    monkeypatch.setattr(db_service, "SessionLocal", test_session)

    assert db_service.list_reports() == [
        {
            "report_id": "report-a",
            "project_id": "project-a",
            "project_name": "Alpha",
        },
        {
            "report_id": "report-b",
            "project_id": "project-b",
            "project_name": "Beta",
        },
    ]
