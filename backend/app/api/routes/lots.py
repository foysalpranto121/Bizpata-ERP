"""Lots & bags (FR-PUR-02, FR-STK-01, 02, 06): the web app's /lots/lots screen and the lot drawer."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response

from app.api.deps import CSV_RESPONSE, DbSession, Paging, optional_text, require, wants_csv
from app.schemas.common import ERROR_RESPONSES, ErrorResponse, Page
from app.schemas.lots import BagOut, LotDetailOut, LotOut, LotStatusChange, LotStatusEventOut
from app.services import lots as lot_service
from app.services.actor import Actor

router = APIRouter(prefix="/api/stock", tags=["Lots & bags"], responses=ERROR_RESPONSES)

StockViewer = Annotated[Actor, Depends(require("stock.view"))]


@router.get("/lots", response_model=Page[LotOut], summary="List lots", responses=CSV_RESPONSE)
def list_lots(
    actor: StockViewer,
    db: DbSession,
    paging: Paging,
    q: Annotated[str | None, Query(description="Lot number, variety, crop (English or Bangla); supplier code for those who may see it.")] = None,
    crop_id: Annotated[str | None, Query(alias="cropId")] = None,
    variety_id: Annotated[str | None, Query(alias="varietyId")] = None,
    status: Annotated[str | None, Query(description="open, stopped, recalled, or retest_due (retest within 7 days or overdue).")] = None,
    format: Annotated[str | None, Query(alias="format", description="csv for the whole filtered list as a file.")] = None,
) -> Page[LotOut] | Response:
    """Lots with their newest test, bulk seed, packets left, arrivals and bags. Supplier names and codes are left out for officers."""
    filters = lot_service.LotFilters(q=q or "", crop_id=optional_text(crop_id), variety_id=optional_text(variety_id), status=optional_text(status))
    if wants_csv(format):
        return lot_service.export_lots(db, actor, filters)
    return lot_service.list_lots(db, actor, filters, paging)


@router.get("/lots/{lot_id}", response_model=LotDetailOut, summary="One lot with arrivals, bags, tests, batches and history")
def get_lot(lot_id: str, actor: StockViewer, db: DbSession) -> LotDetailOut:
    return lot_service.get_lot_detail(db, actor, lot_id)


@router.post(
    "/lots/{lot_id}/status",
    response_model=LotOut,
    summary="Stop, recall or reopen a lot",
    responses={409: {"model": ErrorResponse, "description": "Already in that status, a recalled lot being stopped, or a conflicting change."}},
)
def change_lot_status(lot_id: str, body: LotStatusChange, actor: StockViewer, db: DbSession) -> LotOut:
    """
    Needs purchasing.edit and a note of at least 3 characters. Stopping holds all packing and sale
    from the lot; recalling also lists every buyer on the recall screen. Each change is kept in the
    lot's history and the change log with who, when and why (FR-PLT-05).
    """
    return lot_service.change_lot_status(db, actor, lot_id, body)


@router.get("/lots/{lot_id}/status-history", response_model=list[LotStatusEventOut], summary="A lot's sale-status changes")
def lot_status_history(lot_id: str, _: StockViewer, db: DbSession) -> list[LotStatusEventOut]:
    return lot_service.status_history(db, lot_id)


@router.get("/bags", response_model=Page[BagOut], summary="List bulk bags", responses=CSV_RESPONSE)
def list_bags(
    actor: StockViewer,
    db: DbSession,
    paging: Paging,
    q: Annotated[str | None, Query(description="Bag number, lot number or variety.")] = None,
    lot_id: Annotated[str | None, Query(alias="lotId")] = None,
    location_id: Annotated[str | None, Query(alias="locationId")] = None,
    variety_id: Annotated[str | None, Query(alias="varietyId")] = None,
    with_stock: Annotated[str | None, Query(alias="withStock", description="1 for bags that still hold seed.")] = None,
    format: Annotated[str | None, Query(alias="format")] = None,
) -> Page[BagOut] | Response:
    """Bags with the seed left in each and their FIFO rank within the variety (1 = the next bag to take, FR-STK-02)."""
    filters = lot_service.BagFilters(
        q=q or "",
        lot_id=optional_text(lot_id),
        location_id=optional_text(location_id),
        variety_id=optional_text(variety_id),
        with_stock=with_stock == "1",
    )
    if wants_csv(format):
        return lot_service.export_bags(db, actor, filters)
    return lot_service.list_bags(db, actor, filters, paging)
