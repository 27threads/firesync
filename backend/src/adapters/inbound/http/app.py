"""FastAPI composition root. Run with uvicorn ...:create_app --factory."""
from contextlib import asynccontextmanager
from datetime import datetime, UTC
from hashlib import sha256
import json
import logging
import os
from time import monotonic as system_monotonic

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from psycopg.conninfo import conninfo_to_dict
from starlette.concurrency import run_in_threadpool

from backend.adapters.inbound.http.cache import ResponseCache
from backend.adapters.inbound.http.limits import FailedAttempts, RateLimiter
from backend.adapters.inbound.http.zip_export import audit_zip
from backend.adapters.outbound.config_file.rules import load_risk_rules, load_rules
from backend.adapters.outbound.llm.openai import ProviderChain
from backend.application.api import calculate_calendar, calendar_cache_key, parse_request
from backend.application.assistant import AskService, validate_messages, worth_caching
from backend.application.assistant_tools import Toolbox
from backend.application.audit import audit_document
from backend.adapters.outbound.resend import mailer_from_env
from backend.application.field import FieldService
from backend.domain.calculations.map_features import map_result
from backend.domain.models.error import CalendarError
from backend.domain.models.map_query import MapQuery
from backend.ports.api import ApiRepository

logger = logging.getLogger('uvicorn.error.firesync')
# A drawn polygon is a few KB; this stops huge bodies before they reach memory or Shapely.
MAX_BODY_BYTES = 1_000_000
ERROR_STATUS = {'invalid_geometry': 400, 'invalid_period': 400, 'invalid_bbox': 400,
                'invalid_hours': 400, 'invalid_mode': 400, 'region_not_found': 404, 'area_too_large': 413,
                'invalid_request': 400, 'assistant_unavailable': 503,
                'invalid_code': 401, 'unauthorized': 401, 'forbidden': 403, 'operation_not_found': 404,
                'team_not_found': 404, 'field_unavailable': 503, 'email_off': 503, 'too_many_emails': 429,
                'email_failed': 502}
# Wrong join codes per address before it waits an hour (RFC 0005): guessing one of 2^40 codes stays hopeless.
JOIN_FAILURES, JOIN_LOCK_SECONDS = 10, 3600


def assistant_from_env(llm, clock):
    """A bad assistant setting turns the assistant off; it must never stop the rest of the API from starting."""
    try:
        llm = llm or ProviderChain.from_env(os.environ.get('ASSISTANT_PROVIDERS', ''),
                                            float(os.environ.get('ASSISTANT_TIMEOUT_S', 20)))
        return llm, AskService(llm, int(os.environ.get('ASSISTANT_DAILY_LIMIT', 500)), clock,
                               float(os.environ.get('ASSISTANT_BUDGET_S', 60)))
    except ValueError as error:
        logger.error('Assistant disabled, invalid configuration: %s', error)
        return None, None


def field_from_env():
    """The field report has its own database role (RFC 0005). Without it, only the /ops routes are off."""
    url = os.environ.get('FIELD_DATABASE_URL', '')
    if not url:
        return None, None
    if not conninfo_to_dict(url).get('password'):
        logger.error('Field report disabled: FIELD_DATABASE_URL has no password (CAMPO_DB_PASSWORD).')
        return None, None
    from psycopg_pool import ConnectionPool
    from backend.adapters.outbound.postgres.field import PostgresFieldRepository
    pool = ConnectionPool(url, min_size=1, max_size=4, open=False)
    try:
        pool.open(wait=True, timeout=float(os.environ.get('FIELD_POOL_TIMEOUT', 5)))
    except Exception as error:  # PoolTimeout or a bad URL: the map must not go down with the field report
        logger.error('Field report disabled: cannot reach its database: %s', error)
        pool.close()
        return None, None
    return PostgresFieldRepository(pool), pool


def error_response(code, message, status, headers=None):
    return JSONResponse({'error': {'code': code, 'message': message}}, status_code=status, headers=headers)


def create_app(repository: ApiRepository | None = None, clock=None, monotonic=None,
               limits=None, rate_window=None, frontend_origin=None, client_ip_header=None, llm=None,
               field_repository=None, mailer=None):
    clock = clock or (lambda: datetime.now(UTC))
    # Only set behind a proxy that overwrites the header (CF-Connecting-IP with Cloudflare Tunnel);
    # otherwise any client could pick its own rate-limit bucket.
    client_ip_header = client_ip_header or os.environ.get('CLIENT_IP_HEADER', '')
    monotonic = monotonic or system_monotonic
    rules = load_rules()
    risk_rules = load_risk_rules()
    configured_limits = limits if limits is not None else {
        key: int(os.environ.get('RATE_LIMIT_' + key.upper(), default))
        for key, default in [('general', 60), ('calendar', 10), ('export', 2), ('ask', 5), ('ops', 5), ('entrar', 10)]}
    limiter = RateLimiter(configured_limits, rate_window if rate_window is not None else int(os.environ.get('RATE_LIMIT_WINDOW', 60)), monotonic)
    cache = ResponseCache(int(os.environ.get('RESPONSE_CACHE_SIZE', 128)))
    # Without ASSISTANT_PROVIDERS the assistant is off and /ask answers 503; nothing else depends on it.
    llm, assistant = assistant_from_env(llm, clock)
    attempts = FailedAttempts(JOIN_FAILURES, JOIN_LOCK_SECONDS, monotonic)
    mailer = mailer or mailer_from_env()  # without RESEND_API_KEY the report is download only
    field = {'service': FieldService(field_repository, clock, mailer=mailer) if field_repository else None}

    @asynccontextmanager
    async def lifespan(app):
        nonlocal repository
        pool = field_pool = None
        try:
            if field['service'] is None:
                field_repository, field_pool = await run_in_threadpool(field_from_env)
                field['service'] = FieldService(field_repository, clock, mailer=mailer) if field_repository else None
            if repository is None:
                from psycopg_pool import ConnectionPool
                from backend.adapters.outbound.postgres.api import PostgresApiRepository
                pool = ConnectionPool(os.environ['DATABASE_URL'], min_size=1, max_size=4, open=False)
                await run_in_threadpool(pool.open, wait=True)
                repository = PostgresApiRepository(pool, rules)
            # Metadata checks include H3 resolution and a sample of actual cells.
            def validate():
                with repository.read() as reader:
                    reader.meta()
            await run_in_threadpool(validate)
            yield
        finally:
            for opened in (pool, field_pool):
                if opened is not None:
                    await run_in_threadpool(opened.close)

    app = FastAPI(title='firesync API', version='1.0', lifespan=lifespan)

    def client_address(request):
        return (client_ip_header and request.headers.get(client_ip_header)) or (
            request.client.host if request.client else 'unknown')

    @app.middleware('http')
    async def guard(request: Request, call_next):
        started = monotonic()
        try:
            endpoint = request.url.path.rsplit('/', 1)[-1]
            wait = limiter.retry_after(client_address(request), endpoint)
            if wait and request.method != 'OPTIONS':
                response = error_response('rate_limited', 'Too many requests. Try again later.', 429, {'Retry-After': str(wait)})
            else:
                response = await call_next(request)
        except CalendarError as error:
            status = ERROR_STATUS.get(error.code, 500)
            response = error_response(error.code if status != 500 else 'internal_error',
                                      str(error) if status != 500 else 'Unable to process the request.', status)
        except Exception:
            logger.exception('Request failed: %s', request.url.path)
            response = error_response('internal_error', 'Unable to process the request.', 500)
        logger.info('endpoint=%s status=%s duration_ms=%.1f n_cells=%s', request.url.path,
                    response.status_code, (monotonic() - started) * 1000, getattr(request.state, 'n_cells', 0))
        return response

    app.add_middleware(CORSMiddleware,
        allow_origins=[frontend_origin or os.environ.get('FRONTEND_ORIGIN', 'http://localhost:5173')],
        allow_methods=['GET', 'POST', 'OPTIONS'], allow_headers=['Content-Type', 'If-None-Match', 'Authorization'],
        expose_headers=['ETag', 'Retry-After', 'Content-Disposition'])

    def json_response(request, body, meta, key):
        version = meta['updated_at'] + meta['data_version'] + key
        etag = '"' + sha256(version.encode()).hexdigest() + '"'
        headers = {'ETag': etag, 'Cache-Control': 'no-cache'}
        if request.method == 'GET' and request.headers.get('if-none-match') == etag:
            return Response(status_code=304, headers=headers)
        return JSONResponse(body, headers=headers)

    @app.get('/api/v1/health')
    def health(request: Request):
        with repository.read() as reader:
            meta = reader.meta()
            return json_response(request, {'status': 'ok', **{k: v for k, v in meta.items() if k != 'scale'}}, meta, 'health')

    @app.get('/api/v1/regions')
    def regions(request: Request):
        with repository.read() as reader:
            meta = reader.meta()
            return json_response(request, reader.regions(), meta, 'regions')

    async def read_body(request):
        def reject_nonfinite(_value):
            raise ValueError('Nonfinite numbers are not valid JSON.')
        if int(request.headers.get('content-length') or 0) > MAX_BODY_BYTES:
            raise CalendarError('area_too_large', 'The request body is too large.')
        body = bytearray()
        async for chunk in request.stream():  # also caps bodies sent without Content-Length
            body += chunk
            if len(body) > MAX_BODY_BYTES:
                raise CalendarError('area_too_large', 'The request body is too large.')
        try:
            return json.loads(bytes(body), parse_constant=reject_nonfinite)
        except (ValueError, UnicodeError):
            raise CalendarError('invalid_geometry', 'A valid JSON request is required.') from None

    async def read_request(request):
        try:
            return await read_body(request)
        except CalendarError as error:
            if error.code != 'invalid_geometry':
                raise
            raise CalendarError('invalid_request', 'A valid JSON request is required.') from None

    def calendar_response(request, payload):
        area, start, end = parse_request(payload)
        now = clock()
        key = json.dumps(payload, sort_keys=True, allow_nan=False) + now.date().isoformat()
        with repository.read() as reader:
            meta = reader.meta()
            cache_key = calendar_cache_key(payload, now.date(), meta)
            body = cache.get(cache_key)
            if body is None:
                _, body = calculate_calendar(reader, area, start, end, now.date(), rules)
                cache.put(cache_key, body)
            request.state.n_cells = body['area']['n_cells']
            return json_response(request, body, meta, key)

    @app.post('/api/v1/calendar')
    async def calendar(request: Request):
        return await run_in_threadpool(calendar_response, request, await read_body(request))

    def export_response(request, payload):
        area, start, end = parse_request(payload)
        now = clock()
        with repository.read() as reader:
            snapshot, result = calculate_calendar(reader, area, start, end, now.date(), rules)
            request.state.n_cells = result['area']['n_cells']
            files, metadata = audit_document(reader, snapshot, result, payload, now, rules)
            # Inside the transaction: detections stream from the database cursor into the zip.
            archive = audit_zip(files, metadata)
        return Response(archive, media_type='application/zip',
                        headers={'Content-Disposition': f'attachment; filename="firesync-{now.date()}.zip"'})

    @app.post('/api/v1/export')
    async def export(request: Request):
        return await run_in_threadpool(export_response, request, await read_body(request))

    @app.get('/api/v1/detections/recent')
    def detections(request: Request):
        params = request.query_params
        query = MapQuery.parse(params.get('bbox'), params.get('hours', '24'), params.get('zoom', '4'), params.get('mode', 'auto'))
        with repository.read() as reader:
            meta = reader.meta()
            key = ('map', query, meta['updated_at'], meta['data_version'])
            now = clock()
            cached = cache.get(key)
            if cached is None or now > cached[1]:
                rows = reader.map_rows(query, now)
                body = map_result(query, rows, meta['updated_at'], rules, risk_rules)
                expires_at = rows['expires_at']
                # Point bodies hold up to POINT_LIMIT features (~50 MB): caching 128 of them could exhaust memory.
                if body['mode'] != 'points':
                    cache.put(key, (body, expires_at))
            else:
                body, expires_at = cached
            # Pixels are never cached, but their GOES status changes every 10 min: it goes in the ETag too.
            return json_response(request, body, meta,
                                 repr(query) + expires_at.isoformat() + str(body.get('goes_checked_utc')))

    def ask_response(payload):
        messages = validate_messages(payload)
        if llm is None:
            raise CalendarError('assistant_unavailable', 'Assistant unavailable, use the map.')
        now = clock()
        with repository.read() as reader:  # short: the tools open their own reads, none waits on the model
            meta = reader.meta()
        # First questions (the suggested ones) repeat a lot: cache them until the data or the day changes.
        key = (('ask', messages[0]['content'], now.date().isoformat(), meta['updated_at'], meta['data_version'])
               if len(messages) == 1 else None)
        body = cache.get(key) if key else None
        if body is None:
            body = assistant.ask(messages, Toolbox(repository, meta, now, rules, risk_rules, cache))
            body['meta'] = {'updated_at': meta['updated_at'], 'data_version': meta['data_version']}
            if key and worth_caching(messages[0]['content'], body):  # untraced figures, wrong language: not reused
                cache.put(key, body)
        return JSONResponse(body, headers={'Cache-Control': 'no-store'})

    @app.post('/api/v1/ask')
    async def ask(request: Request):
        return await run_in_threadpool(ask_response, await read_request(request))

    def field_service():
        if field['service'] is None:
            raise CalendarError('field_unavailable', 'The field report is not available on this server.')
        return field['service']

    def private(body, status=200):  # sessions and codes never go to a cache
        return JSONResponse(body, status_code=status, headers={'Cache-Control': 'no-store'})

    @app.post('/api/v1/ops')
    async def create_operation(request: Request):
        service = field_service()
        payload = await read_request(request)
        return private(await run_in_threadpool(service.create_operation, payload), 201)

    @app.post('/api/v1/ops/entrar')
    async def join_operation(request: Request):
        service, address = field_service(), client_address(request)
        wait = attempts.retry_after(address)
        if wait:
            return error_response('too_many_attempts', 'Too many wrong codes. Try again later.', 429,
                                  {'Retry-After': str(wait)})
        payload = await read_request(request)
        try:
            return private(await run_in_threadpool(service.join, payload))
        except CalendarError as error:
            if error.code == 'invalid_code':
                attempts.failed(address)
            raise

    @app.get('/api/v1/ops/{operation_id}/equipes')
    def list_teams(operation_id: str, request: Request):
        return private(field_service().teams(request.headers.get('authorization'), operation_id))

    @app.post('/api/v1/ops/{operation_id}/equipes')
    async def add_team(operation_id: str, request: Request):
        service = field_service()
        payload = await read_request(request)
        return private(await run_in_threadpool(service.add_team, request.headers.get('authorization'),
                                               operation_id, payload), 201)

    @app.post('/api/v1/ops/{operation_id}/equipes/{team_id}/trocar')
    def rotate_code(operation_id: str, team_id: str, request: Request):
        return private(field_service().rotate_code(request.headers.get('authorization'), operation_id, team_id))

    @app.get('/api/v1/ops/{operation_id}/estado')
    def operation_state(operation_id: str, request: Request, desde: str | None = None):
        return private(field_service().changes(request.headers.get('authorization'), operation_id, desde))

    @app.post('/api/v1/ops/{operation_id}/lote')
    async def sync_queue(operation_id: str, request: Request):
        service = field_service()
        payload = await read_request(request)
        return private(await run_in_threadpool(service.sync, request.headers.get('authorization'), operation_id,
                                               payload))

    def report_file(operation_id, request, kind, media_type):
        name, body = field_service().report(request.headers.get('authorization'), operation_id, kind)
        return Response(body, media_type=media_type, headers={
            'Cache-Control': 'no-store', 'Content-Disposition': f'attachment; filename="{name}"'})

    @app.get('/api/v1/ops/{operation_id}/relatorio.pdf')
    def report_pdf(operation_id: str, request: Request):
        return report_file(operation_id, request, 'pdf', 'application/pdf')

    @app.get('/api/v1/ops/{operation_id}/relatorio.csv')
    def report_csv(operation_id: str, request: Request):
        return report_file(operation_id, request, 'csv', 'text/csv; charset=utf-8')

    @app.post('/api/v1/ops/{operation_id}/relatorio/email')
    async def email_report(operation_id: str, request: Request):
        service = field_service()
        payload = await read_request(request)
        return private(await run_in_threadpool(service.email, request.headers.get('authorization'), operation_id,
                                               payload))

    @app.post('/api/v1/ops/{operation_id}/encerrar')
    def close_operation(operation_id: str, request: Request):
        return private(field_service().close(request.headers.get('authorization'), operation_id))

    return app
