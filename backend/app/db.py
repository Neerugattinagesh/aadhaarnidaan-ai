"""PostgreSQL + TimescaleDB tables. District rows are relational; monthly update counts are a hypertable."""
from datetime import date

from sqlalchemy import JSON, Boolean, Date, Float, Integer, String, create_engine, text
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from . import config


class Base(DeclarativeBase):
    pass


class District(Base):
    __tablename__ = "districts"
    key: Mapped[str] = mapped_column(String(160), primary_key=True)
    file: Mapped[str] = mapped_column(String(180), index=True)
    state: Mapped[str] = mapped_column(String(80), index=True)
    district: Mapped[str] = mapped_column(String(100), index=True)
    tier: Mapped[str | None] = mapped_column(String(12), index=True, nullable=True)
    dcri: Mapped[float | None] = mapped_column(Float, nullable=True)
    rank: Mapped[int | None] = mapped_column(Integer, nullable=True)
    population_2025_est: Mapped[int | None] = mapped_column(Integer, nullable=True)
    centres: Mapped[int | None] = mapped_column(Integer, nullable=True)
    lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    lon: Mapped[float | None] = mapped_column(Float, nullable=True)
    # The index row exactly as the pipeline wrote it, and a flat table of every numeric/text field
    # (index + MBU + socio-economic + migration + NFHS) used for ranking and comparing.
    index_row: Mapped[dict] = mapped_column(JSON)
    flat: Mapped[dict] = mapped_column(JSON)


class MonthlyUpdate(Base):
    """One row per district per month. On PostgreSQL this becomes a TimescaleDB hypertable on `month`."""
    __tablename__ = "monthly_updates"
    district_key: Mapped[str] = mapped_column(String(160), primary_key=True)
    month: Mapped[date] = mapped_column(Date, primary_key=True)
    total: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bio: Mapped[int | None] = mapped_column(Integer, nullable=True)
    demo: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bio_5_17: Mapped[int | None] = mapped_column(Integer, nullable=True)
    demo_5_17: Mapped[int | None] = mapped_column(Integer, nullable=True)
    partial: Mapped[bool] = mapped_column(Boolean, default=False)


class Recommendation(Base):
    __tablename__ = "recommendations"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    district_key: Mapped[str] = mapped_column(String(160), index=True)
    code: Mapped[str] = mapped_column(String(60))
    title: Mapped[str] = mapped_column(String(300))
    priority: Mapped[int | None] = mapped_column(Integer, nullable=True)
    evidence_strength: Mapped[str | None] = mapped_column(String(20), nullable=True)


_engine = None
_Session = None


def engine():
    global _engine, _Session
    if _engine is None:
        kw = {"connect_args": {"check_same_thread": False}} if config.DATABASE_URL.startswith("sqlite") else {"pool_pre_ping": True}
        _engine = create_engine(config.DATABASE_URL, **kw)
        _Session = sessionmaker(_engine, expire_on_commit=False)
    return _engine


def session() -> Session:
    engine()
    return _Session()  # type: ignore[misc]


def reset_engine() -> None:
    """Used by tests to point at a fresh database."""
    global _engine, _Session
    _engine = _Session = None


def init_db() -> dict:
    eng = engine()
    Base.metadata.create_all(eng)
    info = {"dialect": eng.dialect.name, "timescale": False}
    if eng.dialect.name == "postgresql":
        with eng.begin() as c:
            try:
                c.execute(text("CREATE EXTENSION IF NOT EXISTS timescaledb"))
                c.execute(text("SELECT create_hypertable('monthly_updates','month', if_not_exists => TRUE, migrate_data => TRUE)"))
                info["timescale"] = True
            except Exception as e:  # plain PostgreSQL without the extension still works
                info["timescale_error"] = str(e)[:160]
    return info
