"""
Loads the demo business into an empty database.

The dataset (data/demo_dataset.json) is written by the web app (web/scripts/export-demo-dataset.ts)
from the same seeded records its in-browser demo server uses, so a lot, bag, batch or customer has
the same ID on both sides of the hybrid demo. Every date in the file is shifted by
(today − anchorDate), and document numbers that carry the year follow the shift, so the data is
as fresh as the day it is loaded: "retest due in 4 days" stays true.

Everything is written in one transaction: a failed seed leaves the database empty.
"""

import json
import logging
import re
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import func, insert, select
from sqlalchemy.orm import Session

from app.core.clock import today as business_today
from app.core.clock import utcnow
from app.core.config import get_settings
from app.core.security import hash_password
from app.models import (
    AppMeta,
    Area,
    Bag,
    BagMovement,
    BatchMovement,
    ChangeLog,
    Crop,
    Customer,
    Invoice,
    InvoiceAllocation,
    Item,
    Lot,
    LotArrival,
    LotStatusEvent,
    PackBatch,
    QualityTest,
    Role,
    RoleAssignment,
    RolePermission,
    SellingName,
    Staff,
    Supplier,
    Variety,
    WarehouseLocation,
)

logger = logging.getLogger("bizpata.seed")

DATASET_PATH = Path(__file__).parent / "data" / "demo_dataset.json"

#: Document prefix → the kind of move, for the stock ledgers.
DOC_TYPES = {
    "GR": "receipt",
    "PJ": "packing",
    "RP": "repack",
    "ADJ": "adjustment",
    "INV": "sale",
    "RET": "return",
    "RS": "resticker",
}

_YEAR_DOC = re.compile(r"^([A-Z]+)-(\d{4})-")


def renumber(text: str, from_year: int, to_year: int) -> str:
    """GR-2026-0007 → GR-2027-0007 when the data moves into a new year (the demo numbers by the running year)."""
    if from_year == to_year:
        return text
    match = _YEAR_DOC.match(text)
    if not match or int(match.group(2)) != from_year:
        return text
    return f"{match.group(1)}-{to_year}-{text[match.end() :]}"


def doc_type(doc_no: str) -> str:
    return DOC_TYPES.get(doc_no.split("-", 1)[0], "other")


@dataclass
class SeedReport:
    anchor_date: date
    loaded_for: date
    shifted_days: int
    counts: dict[str, int] = field(default_factory=dict)


class _Rebase:
    def __init__(self, anchor: date, today: date) -> None:
        self.delta = today - anchor
        self.from_year = anchor.year
        self.to_year = today.year

    def day(self, value: str | None) -> date | None:
        return None if value is None else date.fromisoformat(value) + self.delta

    def moment(self, value: str) -> datetime:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(UTC) + self.delta

    def doc(self, value: str) -> str:
        return renumber(value, self.from_year, self.to_year)


def load_dataset(path: Path = DATASET_PATH) -> dict[str, Any]:
    with path.open(encoding="utf-8") as handle:
        data = json.load(handle)
    if data.get("version") != 1:
        raise ValueError(f"Unsupported dataset version {data.get('version')!r} in {path}")
    return data


def is_empty(db: Session) -> bool:
    return not db.scalar(select(func.count()).select_from(Staff))


def _bulk(db: Session, model: type, rows: list[dict[str, Any]], counts: dict[str, int]) -> None:
    if rows:
        db.execute(insert(model), rows)
    counts[model.__tablename__] = len(rows)


def seed_database(
    db: Session,
    dataset: dict[str, Any] | None = None,
    *,
    today: date | None = None,
    password: str | None = None,
) -> SeedReport:
    data = dataset or load_dataset()
    anchor = date.fromisoformat(data["anchorDate"])
    day = today or business_today()
    shift = _Rebase(anchor, day)
    secret = password if password is not None else get_settings().seed_demo_password
    counts: dict[str, int] = {}

    # ---------------------------------------------------------------- people and roles
    _bulk(db, Role, [{"id": r["id"], "name": r["name"]} for r in data["roles"]], counts)
    _bulk(db, RolePermission, [{"role_id": r["id"], "permission": p} for r in data["roles"] for p in r["permissions"]], counts)
    _bulk(
        db,
        Staff,
        [
            {
                "id": s["id"],
                "login": s["login"],
                "full_name": s["name"],
                "phone": s["phone"],
                "post": s["post"],
                "location": s["location"],
                "password_hash": hash_password(secret),
                "is_active": s["active"],
            }
            for s in data["staff"]
        ],
        counts,
    )
    _bulk(
        db,
        RoleAssignment,
        [
            {"id": a["id"], "staff_id": a["staffId"], "role_id": a["roleId"], "valid_from": shift.day(a["from"]), "valid_to": shift.day(a["to"])}
            for a in data["roleAssignments"]
        ],
        counts,
    )

    # ---------------------------------------------------------------- masters
    areas = sorted(data["areas"], key=lambda a: a["level"] != "division")  # parents first
    _bulk(
        db, Area, [{"id": a["id"], "level": a["level"], "name": a["name"], "name_bn": a["nameBn"], "parent_id": a["parentId"]} for a in areas], counts
    )
    _bulk(db, Supplier, [{"id": s["id"], "name": s["name"]} for s in data["suppliers"]], counts)
    _bulk(db, Crop, [{"id": c["id"], "name": c["name"], "name_bn": c["nameBn"]} for c in data["crops"]], counts)
    _bulk(
        db,
        Variety,
        [
            {"id": v["id"], "crop_id": v["cropId"], "name": v["name"], "supplier_code": v["code"], "supplier_id": v["supplierId"]}
            for v in data["varieties"]
        ],
        counts,
    )
    _bulk(db, SellingName, [{"id": n["id"], "crop_id": n["cropId"], "name": n["name"]} for n in data["sellingNames"]], counts)
    _bulk(
        db,
        Item,
        [
            {
                "id": i["id"],
                "code": i["code"],
                "selling_name_id": i["sellingNameId"],
                "pack_size_g": i["packSize"],
                "mrp_poisha": i["mrp"],
                "is_active": i["active"],
            }
            for i in data["items"]
        ],
        counts,
    )
    _bulk(
        db,
        WarehouseLocation,
        [{"id": loc["id"], "code": loc["code"], "name": loc["name"], "kind": loc["kind"], "is_active": loc["active"]} for loc in data["locations"]],
        counts,
    )
    _bulk(
        db,
        Customer,
        [
            {
                "id": c["id"],
                "code": c["code"],
                "name": c["name"],
                "phone": c["phone"],
                "category": c["category"],
                "status": c["status"],
                "district_id": c["districtId"],
            }
            for c in data["customers"]
        ],
        counts,
    )

    # ---------------------------------------------------------------- lots, bags, batches and their ledgers
    status_changes = [c for c in data["lotChanges"] if c["field"] == "status"]
    last_change = {c["lotId"]: c for c in sorted(status_changes, key=lambda c: c["at"])}
    _bulk(
        db,
        Lot,
        [
            {
                "id": lot["id"],
                "lot_no": lot["lotNo"],
                "variety_id": lot["varietyId"],
                "status": lot["status"],
                "status_note": lot["statusNote"],
                "status_changed_at": shift.moment(last_change[lot["id"]]["at"]) if lot["id"] in last_change else None,
                "status_changed_by": last_change[lot["id"]]["who"] if lot["id"] in last_change else None,
                "row_version": 1,
            }
            for lot in data["lots"]
        ],
        counts,
    )
    _bulk(
        db,
        LotArrival,
        [
            {"id": a["id"], "lot_id": a["lotId"], "receipt_no": shift.doc(a["receiptNo"]), "received_on": shift.day(a["date"])}
            for a in data["arrivals"]
        ],
        counts,
    )
    bags = sorted(data["bags"], key=lambda b: b["parentBagId"] is not None)  # split bags after their parents
    _bulk(
        db,
        Bag,
        [
            {
                "id": b["id"],
                "bag_no": b["bagNo"],
                "lot_id": b["lotId"],
                "arrival_id": b["arrivalId"],
                "location_id": b["locationId"],
                "received_mg": b["receivedMg"],
                "parent_bag_id": b["parentBagId"],
            }
            for b in bags
        ],
        counts,
    )
    _bulk(
        db,
        BagMovement,
        [
            {
                "bag_id": m["bagId"],
                "delta_mg": m["mg"],
                "doc_type": doc_type(m["doc"]),
                "doc_no": shift.doc(m["doc"]),
                "moved_on": shift.day(m["date"]),
            }
            for m in data["bagMovements"]
            if m["mg"] != 0
        ],
        counts,
    )
    _bulk(
        db,
        PackBatch,
        [
            {
                "id": b["id"],
                "batch_no": shift.doc(b["number"]),
                "item_id": b["itemId"],
                "lot_id": b["lotId"],
                "packed_on": shift.day(b["packedOn"]),
                "packets_made": b["made"],
                "cost_per_kg_poisha": b["costPerKg"],
            }
            for b in data["batches"]
        ],
        counts,
    )
    _bulk(
        db,
        BatchMovement,
        [
            {
                "batch_id": m["batchId"],
                "delta_packets": m["packets"],
                "doc_type": doc_type(m["doc"]),
                "doc_no": shift.doc(m["doc"]),
                "moved_on": shift.day(m["date"]),
            }
            for m in data["batchMovements"]
            if m["packets"] != 0
        ],
        counts,
    )

    # ---------------------------------------------------------------- quality tests
    # Recorded at noon Dhaka on the test day; the file's order breaks ties between same-day tests.
    tests = []
    for index, t in enumerate(data["qualityTests"]):
        tested_on = shift.day(t["testedOn"])
        assert tested_on is not None
        recorded = datetime.combine(tested_on, time(6, 0), tzinfo=UTC) + timedelta(seconds=index)
        tests.append(
            {
                "id": t["id"],
                "lot_id": t["lotId"],
                "germination_bp": round(t["germinationPct"] * 100),
                "purity_bp": round(t["purityPct"] * 100),
                "moisture_bp": round(t["moisturePct"] * 100),
                "tested_on": tested_on,
                "retest_on": shift.day(t["retestOn"]),
                "tester": t["tester"],
                "note": t["note"],
                "created_at": recorded,
            }
        )
    _bulk(db, QualityTest, tests, counts)

    # ---------------------------------------------------------------- sales trace for recall
    _bulk(
        db,
        Invoice,
        [
            {
                "id": i["id"],
                "invoice_no": shift.doc(i["number"]),
                "invoice_date": shift.day(i["date"]),
                "customer_id": i["customerId"],
                "sales_officer": i["officer"],
            }
            for i in data["invoices"]
        ],
        counts,
    )
    _bulk(
        db,
        InvoiceAllocation,
        [
            {
                "invoice_id": a["invoiceId"],
                "line_ref": a["lineId"],
                "item_id": a["itemId"],
                "batch_id": a["batchId"],
                "packets": a["packets"],
                "via_alias": a["viaAlias"],
            }
            for a in data["invoiceAllocations"]
        ],
        counts,
    )

    # ---------------------------------------------------------------- history
    staff_by_name = {s["name"]: s["id"] for s in data["staff"]}
    lot_numbers = {lot["id"]: lot["lotNo"] for lot in data["lots"]}
    _bulk(
        db,
        ChangeLog,
        [
            {
                "occurred_at": shift.moment(c["at"]),
                "actor_id": staff_by_name.get(c["who"]),
                "actor_name": c["who"],
                "entity_type": "lot",
                "entity_id": c["lotId"],
                "entity_label": f"Lot {lot_numbers[c['lotId']]}",
                "field": c["field"],
                "before_value": c["before"],
                "after_value": c["after"],
                "reason": c["why"],
            }
            for c in data["lotChanges"]
        ],
        counts,
    )
    _bulk(
        db,
        LotStatusEvent,
        [
            {
                "lot_id": c["lotId"],
                "from_status": c["before"],
                "to_status": c["after"],
                "note": c["why"],
                "actor_id": staff_by_name.get(c["who"]),
                "actor_name": c["who"],
                "occurred_at": shift.moment(c["at"]),
            }
            for c in status_changes
            if c["before"] != c["after"]
        ],
        counts,
    )

    now = utcnow().isoformat()
    for key, value in {
        "dataset_version": str(data["version"]),
        "dataset_anchor_date": anchor.isoformat(),
        "data_anchor_date": day.isoformat(),
        "seeded_at": now,
    }.items():
        db.merge(AppMeta(key=key, value=value))
    db.commit()

    report = SeedReport(anchor_date=anchor, loaded_for=day, shifted_days=shift.delta.days, counts=counts)
    logger.info(
        "Seeded the demo dataset: %s lots, %s bags, %s tests, %s invoices (dates shifted %+d days).",
        counts.get("lots"),
        counts.get("bags"),
        counts.get("quality_tests"),
        counts.get("invoices"),
        report.shifted_days,
    )
    return report


def seed_if_empty(db: Session) -> SeedReport | None:
    if not is_empty(db):
        return None
    return seed_database(db)
