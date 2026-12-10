"""Operation report (RFC 0005, step 8): the CSV with every report, the ROI summary and the PDF."""
import csv
import re

from backend.domain.report import report_csv, report_pdf, roi_summary

OPERATION = {'id': '6f1e2d3c-0000-4000-8000-000000000001', 'name': 'Serra do Rio Preto',
             'created': '2026-12-10T12:00:00+00:00', 'closed': '2026-12-11T20:00:00+00:00'}
TEAMS = [{'id': 'c', 'name': 'Comando', 'role': 'command'}, {'id': 't3', 'name': 'Equipe 3', 'role': 'crew'}]
POINTS = [
    {'id': 'p1', 'team_id': 't3', 'type': 'team', 'name': None, 'lat': -15.7, 'lon': -47.9,
     'at': '2026-12-10T13:00:00+00:00', 'received_at': '2026-12-10T13:01:00+00:00'},
    {'id': 'p2', 'team_id': 'c', 'type': 'command', 'name': 'Base Norte', 'lat': -15.6, 'lon': -47.8,
     'at': '2026-12-10T12:10:00+00:00', 'received_at': '2026-12-10T12:11:00+00:00'},
    {'id': 'p3', 'team_id': 'c', 'type': 'planned_front', 'name': None, 'lat': -15.65, 'lon': -47.85,
     'at': '2026-12-10T12:20:00+00:00', 'received_at': '2026-12-10T12:21:00+00:00'},
]
REPORTS = [
    {'id': 'r1', 'point_id': 'p1', 'team_id': 't3', 'at': '2026-12-10T13:05:00+00:00', 'received_at': '-',
     'status': 'a_caminho'},
    {'id': 'r2', 'point_id': 'p1', 'team_id': 't3', 'at': '2026-12-10T14:02:00+00:00', 'received_at': '-',
     'status': 'em_combate', 'behavior': 'rapido', 'threatened': ['casas', 'estrada'], 'people': 9,
     'text': '=HYPERLINK("x") aceiro na face norte'},
    {'id': 'r3', 'point_id': 'p1', 'team_id': 't3', 'at': '2026-12-10T18:30:00+00:00', 'received_at': '-',
     'status': 'controlado', 'people': 12, 'vegetation': 'cerrado'},
    {'id': 'r4', 'point_id': 'p1', 'team_id': 't3', 'at': '2026-12-11T09:00:00+00:00', 'received_at': '-',
     'status': 'extinto', 'extinguished_by': 'aceiro', 'cause': 'queima_agricola', 'structures': ['cerca']},
]
DATA = {'points': POINTS, 'reports': REPORTS}


def test_the_csv_has_one_row_per_report_with_labels_and_brasilia_time():
    text = report_csv(TEAMS, DATA).decode('utf-8-sig')
    rows = list(csv.reader(text.splitlines(), delimiter=';'))
    header = rows[0]
    assert header[:5] == ['Hora (Brasília)', 'Hora (UTC)', 'Equipe', 'Ponto', 'Tipo do ponto']
    assert len(rows) == 5 and all(len(row) == len(header) for row in rows)
    second = dict(zip(header, rows[2]))
    assert second['Hora (Brasília)'] == '10/12/2026 11:02'
    assert second['Equipe'] == 'Equipe 3' and second['Ponto'] == 'Equipe' and second['Tipo do ponto'] == 'Equipe de combate'
    assert second['Status'] == 'Em combate' and second['Comportamento do fogo'] == 'Avançando rápido'
    assert second['O que está ameaçado'] == 'Casas, Estrada' and second['Pessoas no combate'] == '9'
    assert second['Comentário'].startswith("'=HYPERLINK")  # a spreadsheet must not run it
    assert dict(zip(header, rows[4]))['Estrutura atingida'] == 'Cerca'


def test_the_roi_summary_takes_the_first_time_of_each_status_and_the_most_people():
    summary = dict(roi_summary(DATA))
    assert summary['Primeiro registro'] == '10/12/2026 09:10'
    assert summary['Deslocamento'] == '10/12/2026 10:05'
    assert summary['Primeiro ataque'] == '10/12/2026 11:02'
    assert summary['Controle'] == '10/12/2026 15:30'
    assert summary['Extinção'] == '11/12/2026 06:00'
    assert summary['Como apagou'] == 'Aceiro e queima de alargamento'
    assert summary['Pessoas no combate (máximo)'] == '12'
    assert summary['Causa provável'] == 'Queima agrícola ou de pasto'
    assert summary['Vegetação'] == 'Cerrado'
    assert summary['Estrutura atingida'] == 'Cerca'


def test_the_summary_says_when_nothing_was_reported():
    summary = dict(roi_summary({'points': [], 'reports': []}))
    assert summary['Primeiro ataque'] == 'não informado' and summary['Causa provável'] == 'não informado'


def objects_at_their_offsets(pdf: bytes):
    start = int(re.search(rb'startxref\s+(\d+)', pdf).group(1))
    table = pdf[start:].split(b'trailer')[0].split(b'\n')
    offsets = [int(line[:10]) for line in table[3:] if line.strip()]
    return all(pdf[offset:].split(b' ', 1)[0] == str(number).encode()
               for number, offset in enumerate(offsets, start=1))


def test_the_pdf_is_a_valid_file_with_the_name_and_the_summary():
    pdf = report_pdf(OPERATION, TEAMS, DATA, '2026-12-11T21:00:00+00:00')
    assert pdf.startswith(b'%PDF-1.4') and pdf.rstrip().endswith(b'%%EOF')
    assert 'Serra do Rio Preto'.encode('cp1252') in pdf
    assert 'Resumo para o ROI'.encode('cp1252') in pdf and 'Extinção'.encode('cp1252') in pdf
    assert 'Base Norte'.encode('cp1252') in pdf  # the map labels each point
    assert '11/12 06:00 \xb7 Equipe \xb7 Extinto'.encode('cp1252') in pdf  # the timeline shows the day
    assert objects_at_their_offsets(pdf)
    assert pdf.count(b'/Type /Page ') == 2  # summary and map, then the timeline


def test_a_long_operation_runs_over_more_pages_and_odd_text_does_not_break_the_file():
    many = [{**REPORTS[1], 'id': f'r{n}', 'text': f'linha {n} (parêntese) \\ barra 🔥'} for n in range(200)]
    pdf = report_pdf({**OPERATION, 'closed': None}, TEAMS, {'points': POINTS, 'reports': many},
                     '2026-12-11T21:00:00+00:00')
    assert pdf.count(b'/Type /Page ') > 3
    assert objects_at_their_offsets(pdf)
    assert b'\\(par\xeantese\\)' in pdf and b' \\\\)' in pdf and b'(barra ?)' in pdf  # escaped; the font has no emoji
    assert 'Em andamento'.encode('cp1252') in pdf


def test_an_operation_without_points_still_has_a_report():
    pdf = report_pdf(OPERATION, TEAMS[:1], {'points': [], 'reports': []}, '2026-12-11T21:00:00+00:00')
    assert 'Nenhum ponto marcado'.encode('cp1252') in pdf


def test_a_value_repeated_in_many_reports_appears_once():
    reports = [{**REPORTS[3], 'id': f'r{n}', 'at': f'2026-12-11T0{n}:00:00+00:00'} for n in range(3)]
    summary = dict(roi_summary({'points': POINTS, 'reports': reports}))
    assert summary['Causa provável'] == 'Queima agrícola ou de pasto' and summary['Estrutura atingida'] == 'Cerca'
