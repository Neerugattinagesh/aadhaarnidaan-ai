"""Celery workers: Redis is the broker. Beat runs the refresh jobs on a schedule."""
from celery import Celery
from celery.schedules import crontab

from . import config

celery = Celery("nidaan", broker=config.REDIS_URL, backend=config.REDIS_URL)
celery.conf.update(
    timezone="Asia/Kolkata",
    task_serializer="json",
    result_expires=3600,
    beat_schedule={
        "reseed-nightly": {"task": "nidaan.reseed", "schedule": crontab(hour=2, minute=30)},
        "weather-monthly": {"task": "nidaan.refresh_weather", "schedule": crontab(day_of_month=3, hour=3, minute=0)},
    },
)


@celery.task(name="nidaan.reseed")
def reseed() -> dict:
    """Reload PostgreSQL/TimescaleDB and MongoDB from the pipeline output, then clear the Redis cache."""
    from .seed import seed
    return seed()


@celery.task(name="nidaan.refresh_weather", autoretry_for=(Exception,), retry_backoff=60, max_retries=3)
def refresh_weather(limit: int | None = None) -> dict:
    """Fetch last month's rain and temperature (Open-Meteo ERA5, CC BY 4.0) for districts with coordinates.
    Stored in MongoDB collection `weather_latest`. The dashboard's weather panel still reads the pipeline's file."""
    from .weather import refresh
    return refresh(limit)
