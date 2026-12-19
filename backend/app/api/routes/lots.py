"""Lots & bags (FR-PUR-02, FR-STK-01, 02, 06): the web app's /lots/lots screen and the lot drawer."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response

from app.api.deps import CSV_RESPONSE, Blank, CsvFormat, DbSession, Flag, OptionalId, Paging, PurchasingEditor, SearchText, require
from app.schemas.common import ERROR_RESPONSES, ErrorResponse, Page
from app.schemas.lots import BagOut, LotDetailOut, LotListFilter, LotOut, LotStatusChange
from app.services import lots as lot_service
from app.services.actor import Actor

router = APIRouter(prefix="/api/stock", tags=["Lots & bags"], responses=ERROR_RESPONSES)

StockViewer = Annotated[Actor, Depends(require("stock.view"))]


@router.get("/lots", response_model=Page[LotOut], summary="List lots", responses=CSV_RESPONSE)
def list_lots(
    actor: StockViewer,
    db: DbSession,
    paging: Paging,
    q: Annotated[SearchText, Query(description="Lot number, variety, crop (English or Bangla); supplier code for those who may see it.")] = "",
    crop_id: Annotated[OptionalId, Query(alias="cropId")] = None,
    variety_id: Annotated[OptionalId, Query(alias="varietyId")] = None,
    status: Annotated[LotListFilter | None, Blank, Query(description="A sale status, or retest_due (retest within 7 days or overdue).")] = None,
    format: CsvFormat = None,
) -> Page[LotOut] | Response:
    """Lots with their newest test, bulk seed, packets left, arrivals and bags. Supplier names and codes are left out for officers."""
    filters = lot_service.LotFilters(q=q, crop_id=crop_id, variety_id=variety_id, status=status)
    if format == "csv":
        return lot_service.export_lots(db, actor, filters)
    return lot_service.list_lots(db, actor, filters, paging)


@router.get("/lots/{lot_id}", response_model=LotDetailOut, summary="One lot with arrivals, bags, tests, batches and history")
def get_lot(lot_id: str, actor: StockViewer, db: DbSession) -> LotDetailOut:
    return lot_service.get_lot_detail(db, actor, lot_id)


@router.post(
    "/lots/{lot_id}/status",
    response_model=LotOut,
    summary="Stop, recall or reopen a lot",
    dependencies=[Depends(require("stock.view"))],
    responses={409: {"model": ErrorResponse, "description": "Already in that status, a recalled lot being stopped, or a conflicting change."}},
)
def change_lot_status(lot_id: str, body: LotStatusChange, actor: PurchasingEditor, db: DbSession) -> LotOut:
    """
    Needs stock.view and purchasing.edit, and a note of at least 3 characters. Stopping holds all
    packing and sale from the lot; recalling also lists every buyer on the recall screen. Each
    change is kept in the lot's history and the change log with who, when and why (FR-PLT-05).
    """
    return lot_service.change_lot_status(db, actor, lot_id, body)


@router.get("/bags", response_model=Page[BagOut], summary="List bulk bags", responses=CSV_RESPONSE)
def list_bags(
    actor: StockViewer,
    db: DbSession,
    paging: Paging,
    q: Annotated[SearchText, Query(description="Bag number, lot number or variety.")] = "",
    lot_id: Annotated[OptionalId, Query(alias="lotId")] = None,
    location_id: Annotated[OptionalId, Query(alias="locationId")] = None,
    variety_id: Annotated[OptionalId, Query(alias="varietyId")] = None,
    with_stock: Annotated[Flag, Query(alias="withStock", description="Only bags that still hold seed.")] = False,
    format: CsvFormat = None,
) -> Page[BagOut] | Response:
    """Bags with the seed left in each and their FIFO rank within the variety (1 = the next bag to take, FR-STK-02)."""
    filters = lot_service.BagFilters(q=q, lot_id=lot_id, location_id=location_id, variety_id=variety_id, with_stock=with_stock)
    if format == "csv":
        return lot_service.export_bags(db, actor, filters)
    return lot_service.list_bags(db, actor, filters, paging)
