from datetime import datetime
from typing import Protocol
from uuid import UUID


class FieldRepository(Protocol):
    """Field report storage (RFC 0005). Membership: {'operation': {id, name}, 'team': {id, name, role}}."""

    def create_operation(self, operation_id: UUID, name: str, now: datetime, expires: datetime,
                         team_name: str, code_hash: bytes, token_hash: bytes) -> UUID:
        """Create the operation, its command team and the creator's session; return the team id."""
        ...

    def team_by_code(self, code_hash: bytes) -> dict | None:
        """Membership of the team with this code, if its operation is still open."""
        ...

    def add_session(self, token_hash: bytes, team_id: UUID, now: datetime) -> None: ...

    def session(self, token_hash: bytes, now: datetime) -> dict | None:
        """Membership of this session, if its operation is still open; marks the session as used now."""
        ...

    def add_team(self, operation_id: UUID, name: str, role: str, code_hash: bytes) -> UUID: ...

    def teams(self, operation_id: UUID) -> list[dict]:
        """Teams of the operation, command first, without codes."""
        ...

    def rotate_code(self, operation_id: UUID, team_id: UUID, code_hash: bytes) -> dict | None:
        """Give the team a new code and end its sessions; None when the team is not in this operation."""
        ...

    def save_points(self, operation_id: UUID, team_id: UUID, may_move_any: bool, points: list[dict],
                    now: datetime, expires: datetime) -> dict:
        """{point id: None (stored, or older than what is stored) | 'forbidden' | 'limit'}.
        A point keeps its team and type; a newer phone time moves it. Any stored item pushes the deletion date."""
        ...

    def save_reports(self, operation_id: UUID, team_id: UUID, reports: list[dict],
                     now: datetime, expires: datetime) -> dict:
        """{report id: None (stored now or before) | 'point_not_found'}. Reports are only added, never changed."""
        ...

    def changes(self, operation_id: UUID, since: datetime | None) -> dict:
        """{'points': [...], 'reports': [...]} received after `since` (all when None), in the API format."""
        ...

    def report_session(self, token_hash: bytes, now: datetime) -> dict | None:
        """Like session, also for a closed operation; 'operation' adds 'created' and 'closed' (ISO or None)."""
        ...

    def close_operation(self, operation_id: UUID, now: datetime, expires: datetime) -> None:
        """Close it: deletion date set to `expires`, only the command's sessions stay (for the report)."""
        ...
