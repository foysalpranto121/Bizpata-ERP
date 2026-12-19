"""All tables, imported here so Alembic and the seeder see the whole schema."""

from app.models.audit import ActivityLog, AppMeta, ChangeLog
from app.models.identity import Role, RoleAssignment, RolePermission, Staff
from app.models.lots import Bag, BagMovement, BatchMovement, Lot, LotArrival, LotStatus, PackBatch
from app.models.masters import Area, Crop, Customer, Item, SellingName, Supplier, Variety, WarehouseLocation
from app.models.quality import QualityTest
from app.models.sales import Invoice, InvoiceAllocation

__all__ = [
    "ActivityLog",
    "AppMeta",
    "Area",
    "Bag",
    "BagMovement",
    "BatchMovement",
    "ChangeLog",
    "Crop",
    "Customer",
    "Invoice",
    "InvoiceAllocation",
    "Item",
    "Lot",
    "LotArrival",
    "LotStatus",
    "PackBatch",
    "QualityTest",
    "Role",
    "RoleAssignment",
    "RolePermission",
    "SellingName",
    "Staff",
    "Supplier",
    "Variety",
    "WarehouseLocation",
]
