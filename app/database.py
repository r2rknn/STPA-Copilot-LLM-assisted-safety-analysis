from sqlalchemy import create_engine
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker

DATABASE_URL = "sqlite:///./stpa.db"

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False}
)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

Base = declarative_base()


def ensure_database_tables() -> None:
    """Create any registered SQLAlchemy tables that do not exist yet."""
    # Import the models after Base is defined so their metadata is registered
    # before create_all() runs.
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=engine)


ensure_database_tables()