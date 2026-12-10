// Onde a pessoa está, pelo GPS do aparelho: o botão de localização leva o mapa até ela, esteja onde estiver (no posto,
// em campo, a caminho ou voltando). A posição fica só neste aparelho e não vira um ponto marcado.

export interface MyPosition {
  lat: number;
  lon: number;
  accuracyM: number;
  /** Para onde a pessoa anda (graus, 0 = norte); null parado ou sem bússola. */
  headingDeg: number | null;
  time: number;
}

export function toMyPosition(p: GeolocationPosition): MyPosition {
  const { latitude, longitude, accuracy, heading, speed } = p.coords;
  const moving = heading !== null && Number.isFinite(heading) && (speed ?? 0) > 0.5;
  return { lat: latitude, lon: longitude, accuracyM: accuracy, headingDeg: moving ? heading : null, time: p.timestamp };
}

/** Ícone no mapa (L.divIcon): ponto azul "Você", com a seta do rumo quando a pessoa anda. */
export function meMarkerHtml(headingDeg: number | null): string {
  const arrow = headingDeg === null ? '' : `<i class="hm-me__dir" style="transform:rotate(${Math.round(headingDeg)}deg)"></i>`;
  return `<div class="hm-me hm-me--you" title="Você">${arrow}<b></b><span>Você</span></div>`;
}
