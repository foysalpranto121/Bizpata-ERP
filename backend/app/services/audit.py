"""
The audit trail (FR-PLT-05, 06). Callers add rows inside their own transaction, so a change
and its log line are saved together or not at all. Refused requests are logged too.
"""

from sqlalchemy.orm import Session

from app.core.errors import forbidden
from app.models import ActivityLog, ChangeLog
from app.services.actor import Actor


def log_change(
    db: Session,
    actor: Actor | None,
    *,
    entity_type: str,
    entity_id: str,
    label: str,
    field: str,
    before: object,
    after: object,
    reason: str,
) -> ChangeLog:
    row = ChangeLog(
        actor_id=actor.id if actor else None,
        actor_name=actor.name if actor else "system",
        entity_type=entity_type,
        entity_id=entity_id,
        entity_label=label,
        field=field,
        before_value="—" if before in (None, "") else str(before),
        after_value="—" if after in (None, "") else str(after),
        reason=reason,
    )
    db.add(row)
    return row


def log_activity(
    db: Session,
    actor: Actor | None,
    action: str,
    target: str,
    *,
    refused: bool = False,
    actor_name: str | None = None,
    ip: str | None = None,
) -> ActivityLog:
    row = ActivityLog(
        actor_id=actor.id if actor else None,
        actor_name=actor.name if actor else (actor_name or "unknown"),
        action=action,
        target=target[:500],
        ip_address=actor.ip if actor else ip,
        refused=refused,
    )
    db.add(row)
    return row


def ensure_permission(db: Session, actor: Actor, *permissions: str, action: str, target: str) -> None:
    """Returns when the actor holds any of the permissions; otherwise logs the refusal and raises 403."""
    if actor.can_any(*permissions):
        return
    needed = " or ".join(permissions)
    log_activity(db, actor, action, f"Refused: {target} needs {needed}", refused=True)
    db.commit()
    raise forbidden(needed)
