// Ícones do site: os traços do Lucide (https://lucide.dev, licença ISC, © Lucide Contributors), grade de 24 com
// traço arredondado. Um conjunto só, para o React (Icon.tsx) e para o HTML do card do foco (iconSvg).
// Regra: três tamanhos (16 no meio do texto e em listas, 20 em botões e cards, 24 em destaque) e o mesmo traço
// visível em todos, de 1,75 px; a cor vem do texto (currentColor).

const ICON_PATHS = {
  'arrow-right': '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  'arrow-up': '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  droplet: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
  equal: '<path d="M5 9h14"/><path d="M5 15h14"/>',
  'grid-2x2': '<path d="M12 3v18"/><path d="M3 12h18"/><rect x="3" y="3" width="18" height="18" rx="2"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  'list-ordered':
    '<path d="M10 12h11"/><path d="M10 18h11"/><path d="M10 6h11"/><path d="M4 10h2"/><path d="M4 6h1v4"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  'locate-fixed':
    '<path d="M2 12h3"/><path d="M19 12h3"/><path d="M12 2v3"/><path d="M12 19v3"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/>',
  'map-pin': '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  minus: '<path d="M5 12h14"/>',
  mountain: '<path d="m8 3 4 8 5-5 5 15H2L8 3z"/>',
  'pen-line':
    '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
  ruler:
    '<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/><path d="m17.5 15.5 2-2"/>',
  thermometer: '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/>',
  'trending-down': '<path d="M16 17h6v-6"/><path d="m22 17-8.5-8.5-5 5L2 7"/>',
  'trending-up': '<path d="M16 7h6v6"/><path d="m22 7-8.5 8.5-5-5L2 17"/>',
  wind: '<path d="M12.8 19.6A2 2 0 1 0 14 16H2"/><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2"/><path d="M9.8 4.4A2 2 0 1 1 11 8H2"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
} as const;

export type IconName = keyof typeof ICON_PATHS;
export type IconSize = 16 | 20 | 24;

/** O traço visível, em px, igual em todos os tamanhos. */
const VISIBLE_STROKE = 1.75;

/** Traço na grade de 24 para que, desenhado em `size` px, ele tenha sempre 1,75 px na tela. */
export const strokeFor = (size: IconSize): number => Math.round(((VISIBLE_STROKE * 24) / size) * 100) / 100;

export const iconPaths = (name: IconName): string => ICON_PATHS[name];

/** O mesmo ícone como texto, para o HTML montado fora do React (o card do foco no popup do Leaflet). */
export function iconSvg(name: IconName, size: IconSize = 20, className = 'icon'): string {
  return (
    `<svg class="${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" ` +
    `stroke-width="${strokeFor(size)}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`
  );
}

/** Símbolos de alerta do mapa: círculo vermelho (muito acima do usual) e triângulo âmbar (acima do usual), com o "!" em traço. */
export function alertMarkSvg(level: 'critical' | 'attention'): string {
  return level === 'critical'
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="#d62728" stroke="#fff" stroke-width="2"/>' +
        '<path d="M12 7v6M12 16.6v.01" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.27 3.2a2 2 0 0 1 3.46 0l8.6 15a2 2 0 0 1-1.73 3H3.4a2 2 0 0 1-1.73-3z" ' +
        'fill="#f2b134" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>' +
        '<path d="M12 9.5v4.5M12 17.4v.01" stroke="#3a2a00" stroke-width="2.4" stroke-linecap="round"/></svg>';
}
