"""Operation report (RFC 0005, step 8): a CSV with every report and a PDF with the ROI summary, a sketch map of the
points and each team's timeline. Pure functions: the PDF is written by hand (text, lines and dots), with no library."""
import csv
from datetime import datetime, timedelta, timezone
import io
import math

BRASILIA = timezone(timedelta(hours=-3))  # no daylight saving time since 2019
NOT_SET = 'não informado'
POINT_LABEL = {'team': 'Equipe de combate', 'command': 'Centro de comando', 'planned_front': 'Frente prevista'}
POINT_NAME = {'team': 'Equipe', 'command': 'Comando', 'planned_front': 'Frente'}
# The same order and words as the pin card (frontend/src/hero/reportFields.ts) and migration 008.
FIELDS = {
    'status': ('Status', {'a_caminho': 'A caminho', 'em_combate': 'Em combate', 'controlado': 'Controlado',
                          'extinto': 'Extinto', 'falso_alarme': 'Falso alarme'}),
    'behavior': ('Comportamento do fogo', {'fumaca': 'Fumaça sem chama', 'rasteiro': 'Rasteiro lento',
                                           'rapido': 'Avançando rápido', 'copa': 'Fogo na copa',
                                           'fagulhas': 'Fagulhas abrindo focos novos'}),
    'spread': ('Velocidade de avanço', {'baixa': 'Baixa', 'moderada': 'Moderada', 'alta': 'Alta',
                                        'extrema': 'Extrema'}),
    'size': ('Tamanho estimado', {'lt1': 'Menos de 1 ha', '1_10': '1 a 10 ha', '10_100': '10 a 100 ha',
                                  '100_1000': '100 a 1.000 ha', 'gt1000': 'Mais de 1.000 ha'}),
    'vegetation': ('Vegetação', {'campo': 'Campo', 'cerrado': 'Cerrado', 'mata': 'Mata', 'pasto': 'Pasto',
                                 'lavoura': 'Lavoura', 'outra': 'Outra'}),
    'threatened': ('O que está ameaçado', {'casas': 'Casas', 'estrada': 'Estrada', 'rede_eletrica': 'Rede elétrica',
                                           'lavoura_criacao': 'Lavoura ou criação',
                                           'area_protegida': 'Área protegida', 'nada': 'Nada'}),
    'threatened_distance': ('A que distância', {'lt500': 'Menos de 500 m', '500_2000': '500 m a 2 km',
                                                'gt2000': 'Mais de 2 km'}),
    'reinforcement': ('Precisa de reforço', {'pessoas': 'Pessoas', 'agua': 'Água', 'aviao': 'Avião',
                                             'maquina': 'Máquina', 'nao': 'Não'}),
    'extinguished_by': ('Como apagou', {'direto': 'Combate direto', 'aceiro': 'Aceiro e queima de alargamento',
                                        'chuva': 'Chuva', 'sozinho': 'Apagou sozinho'}),
    'cause': ('Causa provável', {'raio': 'Raio', 'queima_agricola': 'Queima agrícola ou de pasto',
                                 'criminosa': 'Criminosa', 'nao_sabe': 'Não se sabe'}),
    'structures': ('Estrutura atingida', {'nenhuma': 'Nenhuma', 'casa': 'Casa', 'cerca': 'Cerca',
                                          'rede_eletrica': 'Rede elétrica', 'outra': 'Outra'}),
}


def local(moment: str) -> str:
    return datetime.fromisoformat(moment).astimezone(BRASILIA).strftime('%d/%m/%Y %H:%M')


def label(key, value) -> str:
    names = FIELDS[key][1]
    return ', '.join(names[item] for item in value) if isinstance(value, list) else names[value]


def point_name(point) -> str:
    return point['name'] or POINT_NAME[point['type']]


def safe_cell(text: str) -> str:
    """A spreadsheet runs a cell that starts with = + - @ as a formula; a quote keeps it text."""
    return "'" + text if text[:1] in ('=', '+', '-', '@') else text


def by_time(reports):
    return sorted(reports, key=lambda report: (report['at'], report['id']))


def report_csv(teams, data) -> bytes:
    """Every report, oldest first, in Portuguese labels; ';' and a BOM so Excel in Brazil opens it as columns."""
    names = {team['id']: team['name'] for team in teams}
    points = {point['id']: point for point in data['points']}
    out = io.StringIO()
    writer = csv.writer(out, delimiter=';', lineterminator='\r\n')
    keys = list(FIELDS)
    writer.writerow(['Hora (Brasília)', 'Hora (UTC)', 'Equipe', 'Ponto', 'Tipo do ponto', 'Latitude', 'Longitude',
                     *[FIELDS[key][0] for key in keys], 'Pessoas no combate', 'Comentário'])
    for report in by_time(data['reports']):
        point = points[report['point_id']]
        writer.writerow([local(report['at']), report['at'], names.get(report['team_id'], ''), point_name(point),
                         POINT_LABEL[point['type']], f"{point['lat']:.5f}", f"{point['lon']:.5f}",
                         *[label(key, report[key]) if key in report else '' for key in keys],
                         report.get('people', ''), safe_cell(report.get('text', ''))])
    return out.getvalue().encode('utf-8-sig')


def roi_summary(data) -> list[tuple[str, str]]:
    """What the ROI (Resolução Comif nº 4/2025, Anexo III) asks that the reports answer; the rest is filled by hand."""
    reports = by_time(data['reports'])
    moments = [item['at'] for item in [*data['points'], *reports]]

    def first(status):
        found = next((report['at'] for report in reports if report.get('status') == status), None)
        return local(found) if found else NOT_SET

    def values(key):
        seen = []
        for report in reports:
            value = report.get(key)
            for item in value if isinstance(value, list) else [value] if value is not None else []:
                if item not in seen:
                    seen.append(item)
        return label(key, seen) if seen else NOT_SET

    people = [report['people'] for report in reports if 'people' in report]
    return [('Primeiro registro', local(min(moments)) if moments else NOT_SET),
            ('Deslocamento', first('a_caminho')), ('Primeiro ataque', first('em_combate')),
            ('Controle', first('controlado')), ('Extinção', first('extinto')),
            ('Como apagou', values('extinguished_by')),
            ('Pessoas no combate (máximo)', str(max(people)) if people else NOT_SET),
            ('Causa provável', values('cause')), ('Vegetação', values('vegetation')),
            ('Estrutura atingida', values('structures'))]


def report_line(report, point) -> str:
    moment = local(report['at'])
    parts = [f'{moment[:5]} {moment[-5:]}', point_name(point)]
    parts += [label(key, report[key]) for key in FIELDS if key in report]
    if 'people' in report:
        parts.append(f"{report['people']} pessoas")
    if report.get('text'):
        parts.append(report['text'])
    return ' · '.join(parts)


class Pdf:
    """A4 pages with Helvetica in WinAnsi (accents of Portuguese), lines and dots. Coordinates from the top left."""
    WIDTH, HEIGHT, MARGIN = 595, 842, 48

    def __init__(self):
        self.pages = []
        self.page()

    def page(self):
        self.pages.append([])
        self.y = self.MARGIN

    def ink(self, rgb):
        self.pages[-1].append('%.2f %.2f %.2f rg %.2f %.2f %.2f RG' % (*rgb, *rgb))

    def text(self, x, y, value, size=10, bold=False, rgb=(0.07, 0.09, 0.15)):
        raw = value.encode('cp1252', 'replace').decode('latin-1')
        escaped = raw.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')
        self.ink(rgb)
        self.pages[-1].append(f'BT /F{2 if bold else 1} {size} Tf {x:.1f} {self.HEIGHT - y:.1f} Td ({escaped}) Tj ET')

    def line(self, x1, y1, x2, y2, rgb=(0.6, 0.6, 0.6)):
        self.ink(rgb)
        self.pages[-1].append(f'0.8 w {x1:.1f} {self.HEIGHT - y1:.1f} m {x2:.1f} {self.HEIGHT - y2:.1f} l S')

    def dot(self, x, y, radius, rgb):
        k, cy = radius * 0.5523, self.HEIGHT - y
        self.ink(rgb)
        self.pages[-1].append(
            f'{x + radius:.1f} {cy:.1f} m {x + radius:.1f} {cy + k:.1f} {x + k:.1f} {cy + radius:.1f} {x:.1f} {cy + radius:.1f} c '
            f'{x - k:.1f} {cy + radius:.1f} {x - radius:.1f} {cy + k:.1f} {x - radius:.1f} {cy:.1f} c '
            f'{x - radius:.1f} {cy - k:.1f} {x - k:.1f} {cy - radius:.1f} {x:.1f} {cy - radius:.1f} c '
            f'{x + k:.1f} {cy - radius:.1f} {x + radius:.1f} {cy - k:.1f} {x + radius:.1f} {cy:.1f} c f')

    def paragraph(self, value, size=9, bold=False, indent=0):
        """Wrapped text from the current line, on a new page when the page is full."""
        width = self.WIDTH - 2 * self.MARGIN - indent
        per_line = max(20, int(width / (size * 0.5)))
        words, line = value.split(), ''
        for word in words:
            if line and len(line) + 1 + len(word) > per_line:
                self.write_line(line, size, bold, indent)
                line = ''
            line = f'{line} {word}' if line else word
        self.write_line(line, size, bold, indent)

    def write_line(self, value, size, bold, indent):
        if self.y + size * 1.4 > self.HEIGHT - self.MARGIN:
            self.page()
        self.y += size * 1.4
        self.text(self.MARGIN + indent, self.y, value, size, bold)

    def bytes(self) -> bytes:
        objects = ['<< /Type /Catalog /Pages 2 0 R >>', None,
                   '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
                   '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>']
        kids = []
        for number, content in enumerate(self.pages, start=1):
            footer = f'BT /F1 8 Tf {self.MARGIN} 24 Td (firesync \\267 p\\341gina {number} de {len(self.pages)}) Tj ET'
            stream = '\n'.join([*content, '0.42 0.45 0.50 rg', footer]).encode('latin-1')
            objects.append(f'<< /Length {len(stream)} >>\nstream\n'.encode('latin-1') + stream + b'\nendstream')
            objects.append(f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {self.WIDTH} {self.HEIGHT}] '
                           f'/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {len(objects)} 0 R >>')
            kids.append(f'{len(objects)} 0 R')
        objects[1] = f'<< /Type /Pages /Kids [{" ".join(kids)}] /Count {len(kids)} >>'
        out, offsets = bytearray(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'), []
        for number, body in enumerate(objects, start=1):
            offsets.append(len(out))
            out += f'{number} 0 obj\n'.encode() + (body if isinstance(body, bytes) else body.encode('latin-1'))
            out += b'\nendobj\n'
        start = len(out)
        out += f'xref\n0 {len(objects) + 1}\n0000000000 65535 f \n'.encode()
        out += b''.join(f'{offset:010d} 00000 n \n'.encode() for offset in offsets)
        out += f'trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n'.encode()
        return bytes(out)


COLORS = {'team': (0.80, 0.33, 0.05), 'command': (0.07, 0.09, 0.15), 'planned_front': (0.86, 0.15, 0.15)}


def sketch_map(pdf: Pdf, points, top, height):
    """The points in their real positions (no base map), north up, with a scale bar in km."""
    left, width = pdf.MARGIN, pdf.WIDTH - 2 * pdf.MARGIN
    for x1, y1, x2, y2 in [(left, top, left + width, top), (left, top + height, left + width, top + height),
                           (left, top, left, top + height), (left + width, top, left + width, top + height)]:
        pdf.line(x1, y1, x2, y2)
    if not points:
        pdf.text(left + 12, top + height / 2, 'Nenhum ponto marcado nesta operação.', 10)
        return
    lat0 = sum(point['lat'] for point in points) / len(points)
    km_lon, km_lat = 111.32 * math.cos(math.radians(lat0)), 110.57
    xs = [point['lon'] * km_lon for point in points]
    ys = [point['lat'] * km_lat for point in points]
    span = max(max(xs) - min(xs), max(ys) - min(ys), 2.0) * 1.25  # at least 2 km across
    scale = min(width, height) / span
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    for point, x, y in zip(points, xs, ys):
        px, py = left + width / 2 + (x - cx) * scale, top + height / 2 - (y - cy) * scale
        pdf.dot(px, py, 4, COLORS[point['type']])
        pdf.text(px + 6, py + 3, point_name(point), 8)
    bar = 10 ** math.floor(math.log10(span / 3))
    pdf.line(left + 10, top + height - 12, left + 10 + bar * scale, top + height - 12, (0.07, 0.09, 0.15))
    pdf.text(left + 10, top + height - 16, f'{bar:g} km', 7)
    pdf.text(left + width - 16, top + 16, 'N', 10, bold=True)


def report_pdf(operation, teams, data, generated_at: str) -> bytes:
    pdf = Pdf()
    pdf.y += 8
    pdf.text(pdf.MARGIN, pdf.y, f"Relatório da operação {operation['name']}", 16, bold=True)
    pdf.y += 8
    closed = f"encerrada em {local(operation['closed'])}" if operation['closed'] else 'Em andamento'
    pdf.paragraph(f"Criada em {local(operation['created'])} · {closed} · gerado em {local(generated_at)} "
                  '(horário de Brasília)', 9)
    pdf.y += 10
    pdf.paragraph('Resumo para o ROI', 12, bold=True)
    for name, value in roi_summary(data):
        pdf.paragraph(f'{name}: {value}', 9, indent=8)
    pdf.y += 6
    pdf.paragraph('Horas tiradas do primeiro informe de cada status. Confira com as equipes antes de lançar no ROI.', 8)
    pdf.y += 12
    pdf.paragraph('Mapa dos pontos', 12, bold=True)
    pdf.y += 6
    sketch_map(pdf, data['points'], pdf.y, 300)
    pdf.y += 316
    for kind, name in POINT_LABEL.items():
        pdf.dot(pdf.MARGIN + 4 + list(POINT_LABEL).index(kind) * 150, pdf.y - 3, 4, COLORS[kind])
        pdf.text(pdf.MARGIN + 12 + list(POINT_LABEL).index(kind) * 150, pdf.y, name, 8)
    pdf.page()
    pdf.paragraph('Linha do tempo por equipe', 12, bold=True)
    points = {point['id']: point for point in data['points']}
    for team in teams:
        mine = [report for report in by_time(data['reports']) if report['team_id'] == team['id']]
        pdf.y += 6
        pdf.paragraph(team['name'], 10, bold=True)
        if not mine:
            pdf.paragraph('Nenhuma atualização.', 9, indent=8)
        for report in mine:
            pdf.paragraph(report_line(report, points[report['point_id']]), 9, indent=8)
    return pdf.bytes()
