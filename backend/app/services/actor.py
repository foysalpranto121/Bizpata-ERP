"""Who is asking: the logged-in person, their current permissions and their language."""

from dataclasses import dataclass, field
from typing import Literal

Lang = Literal["en", "bn"]
ALL_PERMISSIONS = "*"


@dataclass(frozen=True)
class Actor:
    id: str
    name: str
    post: str
    location: str
    permissions: frozenset[str] = field(default_factory=frozenset)
    lang: Lang = "en"
    ip: str | None = None

    def can(self, permission: str) -> bool:
        return ALL_PERMISSIONS in self.permissions or permission in self.permissions

    def can_any(self, *permissions: str) -> bool:
        return any(self.can(permission) for permission in permissions)

    # Field-level privacy rules (NFR-SEC-02, FR-PLT-08), in one place.
    @property
    def sees_suppliers(self) -> bool:
        return self.can("purchasing.view_suppliers")

    @property
    def sees_costs(self) -> bool:
        return self.can("purchasing.view_costs")

    @property
    def sees_full_numbers(self) -> bool:
        return self.can("masters.full_numbers")
