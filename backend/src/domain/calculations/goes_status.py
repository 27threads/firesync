"""Se um foco recente do VIIRS ainda está ativo, pelo GOES-19 (tabela `validacao_goes`, job a cada 10 min).

O GOES tem pixel de ~2 a 3 km no Brasil e perde fogo pequeno: "não visto" quer dizer que o GOES não vê fogo ali com
céu limpo, não que o fogo apagou. O GOES não entra em contagem, fator nem calendário.
"""
from datetime import timedelta

# Só valem leituras da última hora: seis varreduras do GOES.
RECENT = timedelta(minutes=60)


def _iso(value):
    return value.isoformat().replace('+00:00', 'Z') if value is not None else None


def goes_status(read, fire, fire_mw, clear, cloud, now):
    """`active` (fogo na última hora), `not_seen` (céu limpo sem fogo na última hora), `cloud` (só nuvem na última
    hora) ou `no_reading` (sem leitura recente: job parado, reflexo do sol, ângulo)."""
    def recent(t):
        return t is not None and now - t <= RECENT
    if recent(fire):
        status = 'active'
    elif recent(clear):
        status = 'not_seen'
    elif recent(cloud):
        status = 'cloud'
    else:
        status = 'no_reading'
    return {'status': status, 'checked_utc': _iso(read), 'last_fire_utc': _iso(fire),
            'last_fire_mw': round(fire_mw, 1) if fire_mw is not None else None}
