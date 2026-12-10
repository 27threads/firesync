// HTML do card do foco (popup do Leaflet). Todo texto passa por escape antes de virar HTML.
import { iconSvg, type IconName } from '../ui/icons';
import type { CardIcon, CardSection, CardTile, FireCard, FuelRow, NowBlock } from './fireCard';

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Ícones do card: os mesmos do resto do site (Lucide, ui/icons.ts), 20 px.
const CARD_ICON: Record<CardIcon, IconName> = {
  wind: 'wind',
  drop: 'droplet',
  temp: 'thermometer',
  slope: 'mountain',
  power: 'zap',
  ruler: 'ruler',
  pixels: 'grid-2x2',
};
const icon = (name: CardIcon) => iconSvg(CARD_ICON[name], 20, 'hm-fc-ico');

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
    ? `<p class="hm-fc-head"><span class="hm-fc-dir" style="transform:rotate(${Number(s.headlineDeg ?? 0)}deg)">${iconSvg('arrow-up', 24)}</span>${escape(s.headline)}</p>`
    : '';
  const tiles = s.tiles?.length ? `<div class="hm-fc-tiles">${s.tiles.map(tileHtml).join('')}</div>` : '';
  const fuels = s.fuels?.length ? `<div class="hm-fc-fuels">${s.fuels.map(fuelHtml).join('')}</div>` : '';
  return headline + tiles + fuels + (s.extra ?? []).map((l) => `<span>${escape(l)}</span>`).join('');
};

// O que o GOES-19 vê agora: a informação mais recente do card, em destaque logo abaixo do título.
const nowHtml = (n: NowBlock) =>
  `<div class="hm-fc-now hm-fc-now--${n.tone}"><span class="hm-fc-now__when">${escape(n.when)}</span><b class="hm-fc-now__title">${escape(
    n.title,
  )}</b><span>${escape(n.detail)}</span><span class="hm-fc-now__grade"><b>${escape(n.grade)}:</b> ${escape(n.why)}</span></div>`;

export const cardHtml = ({ title, now, sections }: FireCard) =>
  `<div class="hm-pop hm-card-fire"><strong>${escape(title)}</strong>${now ? nowHtml(now) : ''}${sections
    .map(
      (s, i) =>
        `<section><h4><b>${i + 1}</b> ${escape(s.heading)}</h4>${sectionBody(s)}${s.note ? `<small>${escape(s.note)}</small>` : ''}</section>`,
    )
    .join('')}</div>`;
