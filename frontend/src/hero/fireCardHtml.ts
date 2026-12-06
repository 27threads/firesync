// HTML do card do foco (popup do Leaflet). Todo texto passa por escape antes de virar HTML.
import type { CardIcon, CardSection, CardTile, FireCard, FuelRow } from './fireCard';

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Ícones do card (traço simples, 24×24): vento, gota, termômetro, morro, raio (potência), régua, pixels.
const ICON_PATH: Record<CardIcon, string> = {
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3"/><path d="M3 12h16a3 3 0 1 1-3 3"/><path d="M3 16h8"/>',
  drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  temp: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/>',
  slope: '<path d="M3 20h18L9 8z"/><path d="M13 13l2-2"/>',
  power: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  ruler: '<path d="M3 17 17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  pixels: '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/>',
};
const icon = (name: CardIcon) =>
  `<svg class="hm-fc-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATH[name]}</svg>`;

const tileHtml = (t: CardTile) =>
  `<div class="hm-fc-tile${t.warn ? ' hm-fc-tile--warn' : ''}">${icon(t.icon)}<span class="hm-fc-label">${escape(t.label)}</span><b class="hm-fc-value">${escape(
    t.value,
  )}</b>${t.hint ? `<span class="hm-fc-hint">${escape(t.hint)}</span>` : ''}</div>`;

const fuelHtml = (f: FuelRow) =>
  `<div class="hm-fc-fuel hm-fc-fuel--${f.level}"><b>${escape(f.name)}</b>${
    f.flame ? `<span class="hm-fc-nums">chama ${escape(f.flame)} · ${escape(f.spread ?? '')}</span>` : ''
  }<span class="hm-fc-action">${escape(f.action)}</span></div>`;

const sectionBody = (s: CardSection) => {
  if (!s.tiles && !s.fuels) return s.lines.map((l) => `<span>${escape(l)}</span>`).join('');
  const headline = s.headline
    ? `<p class="hm-fc-head"><svg viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${s.headlineDeg ?? 0}deg)"><path d="M12 3l6 9h-4v9h-4v-9H6z"/></svg>${escape(s.headline)}</p>`
    : '';
  const tiles = s.tiles?.length ? `<div class="hm-fc-tiles">${s.tiles.map(tileHtml).join('')}</div>` : '';
  const fuels = s.fuels?.length ? `<div class="hm-fc-fuels">${s.fuels.map(fuelHtml).join('')}</div>` : '';
  return headline + tiles + fuels + (s.extra ?? []).map((l) => `<span>${escape(l)}</span>`).join('');
};

export const cardHtml = ({ title, sections }: FireCard) =>
  `<div class="hm-pop hm-card-fire"><strong>${escape(title)}</strong>${sections
    .map(
      (s, i) =>
        `<section><h4><b>${i + 1}</b> ${escape(s.heading)}</h4>${sectionBody(s)}${s.note ? `<small>${escape(s.note)}</small>` : ''}</section>`,
    )
    .join('')}</div>`;
