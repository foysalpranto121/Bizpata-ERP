"""The dashboard's Seed Lots & QC panel, and the snapshot the hybrid web demo syncs from."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentActor, DbSession, optional_day, require
from app.schemas.common import ERROR_RESPONSES
from app.schemas.qc import QcOverview, QcSnapshot
from app.services import qc as qc_service
from app.services.actor import Actor

router = APIRouter(prefix="/api/qc", tags=["QC dashboard"], responses=ERROR_RESPONSES)


@router.get("/overview", response_model=QcOverview, summary="Seed Lots & QC figures for the dashboard")
def overview(
    actor: Annotated[Actor, Depends(require("stock.view", "purchasing.view"))],
    db: DbSession,
    date: Annotated[str | None, Query(description="The dashboard day (YYYY-MM-DD); defaults to today, never later.")] = None,
) -> QcOverview:
    """Lot counts by status, retests overdue and due soon, germination by crop, lots that need someone, and the newest tests."""
    return qc_service.overview(db, actor, optional_day(date, "date"))


@router.get("/snapshot", response_model=QcSnapshot, summary="Lot statuses, tests and lot changes, for syncing")
def snapshot(_: CurrentActor, db: DbSession) -> QcSnapshot:
    """
    Read by modules that keep their own copy of lot statuses (the web demo's other modules), so a
    stopped or recalled lot stops selling everywhere. Holds no supplier, cost or customer data.
    """
    return qc_service.snapshot(db)
