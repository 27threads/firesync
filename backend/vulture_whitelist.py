"""Public entry points used by tests and future HTTP composition.

Vulture excludes tests, so it cannot see these callers. This file is read only
by static analysis; it is not part of the installed backend package.
"""
from backend.adapters.outbound.postgres.history import PostgresHistoryRepository
from backend.application.calendar import CalendarService
from backend.adapters.inbound.http.app import create_app

PostgresHistoryRepository  # Instantiated in PostGIS integration tests.
CalendarService.calculate  # Called by application, unit and integration tests.
create_app  # Uvicorn --factory entry point, also used by TestClient.
itersize  # noqa: F821 - psycopg reads it: rows per fetch of the export's server-side cursor.
guard  # noqa: F821 - FastAPI middleware registration calls this closure.
health  # noqa: F821 - FastAPI GET /health registration calls this closure.
export  # noqa: F821 - FastAPI POST /export registration calls this closure.
join_operation  # noqa: F821 - FastAPI POST /ops/entrar registration calls this closure (RFC 0005).
list_teams  # noqa: F821 - FastAPI GET /ops/{id}/equipes registration calls this closure (RFC 0005).
operation_state  # noqa: F821 - FastAPI GET /ops/{id}/estado registration calls this closure (RFC 0005).
sync_queue  # noqa: F821 - FastAPI POST /ops/{id}/lote registration calls this closure (RFC 0005).
report_pdf  # noqa: F821 - FastAPI GET /ops/{id}/relatorio.pdf registration calls this closure (RFC 0005).
report_csv  # noqa: F821 - FastAPI GET /ops/{id}/relatorio.csv registration calls this closure (RFC 0005).
email_report  # noqa: F821 - FastAPI POST /ops/{id}/relatorio/email registration calls this closure (RFC 0005).
close_operation  # noqa: F821 - FastAPI POST /ops/{id}/encerrar registration calls this closure (RFC 0005).
