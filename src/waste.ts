import {el,icon,moreInfo,setChildren,type Hass} from './types';
import {t,uiLocale} from './i18n';

export interface Waste {entity:string;name?:string;icon?:string;}
export interface Pickup {entity:string;name:string;icon:string;picture:string;date:Date;days:number;}

/** Integrations whose date sensors are waste types. */
export const WASTE_PLATFORMS = ['recycle_app'];

/** The local day of a date sensor. */
export function pickupDate(state?: string): Date | undefined {
  const day = state?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const date = day ? new Date(+day[1], +day[2] - 1, +day[3]) : new Date(/^\d{4}-\d{2}-\d{2}T/.test(state || '') ? state! : NaN);
  return Number.isNaN(+date) ? undefined : new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The waste type alone: these integrations name the device after the home address. */
function wasteName(hass: Hass, entity: string): string {
  const full = String(hass.states[entity]?.attributes.friendly_name || entity.split('.')[1].replace(/_/g, ' ')).trim();
  const device = hass.devices?.[hass.entities?.[entity]?.device_id];
  for (const name of [device?.name_by_user, device?.name]) {
    if (!name || !full.toLowerCase().startsWith(name.toLowerCase())) continue;
    const rest = full.slice(name.length).replace(/^[\s\-–·:]+/, '');
    if (rest) return rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  return full;
}

/** The next pickup of each type, soonest first, without dates that are unknown or over. */
export function pickups(hass: Hass, waste: Waste[], now: Date): Pickup[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return waste.flatMap(w => {
    const e = hass.states[w.entity], date = pickupDate(e?.state);
    if (!date || date < today) return [];
    return [{
      entity: w.entity, date,
      name: w.name || wasteName(hass, w.entity),
      icon: w.icon || e.attributes.icon || 'mdi:trash-can-outline',
      picture: w.icon ? '' : String(e.attributes.entity_picture || ''),
      days: Math.round((+date - +today) / 86_400_000),
    }];
  }).sort((a, b) => +a.date - +b.date || a.name.localeCompare(b.name));
}

/** Names and dates are ready to show: never translated. */
function own(className: string, text: string) {
  const e = el('span', className);
  e.textContent = text;
  return e;
}

export class WasteSection {
  readonly element = el('section', 'waste-section');
  private card: HTMLElement = el('article', 'light-tile waste-card');

  constructor(private waste: Waste[], compact = false) {
    const heading = el('div', 'section-heading');
    heading.append(el('h2', '', 'Waste'));
    this.element.classList.toggle('compact', compact);
    const panel = compact ? el('article', 'light-tile waste-card') : this.element;
    if (compact) {
      this.card.className = 'compact-list';
      this.element.append(panel);
    }
    panel.append(heading, this.card);
  }

  set data(hass: Hass) {
    const format = new Intl.DateTimeFormat(uiLocale(hass.locale?.language), {weekday: 'long', day: 'numeric', month: 'long'});
    const list = pickups(hass, this.waste, new Date()).map(p => ({...p, date: format.format(p.date).replace(/^./, c => c.toUpperCase())}));
    setChildren(this.card, JSON.stringify(list), () => list.length ? [this.rows(list)] : [el('p', 'waste-note', 'No pickup dates known')]);
  }

  private rows(list: (Omit<Pickup, 'date'> & {date: string})[]) {
    const grid = el('div', 'waste-list');
    for (const p of list) {
      const row = el('button', `waste-row${p.days < 2 ? ' soon' : ''}`);
      row.type = 'button';
      row.addEventListener('click', () => moreInfo(this.element, p.entity));
      const picture = el('span', 'waste-picture');
      if (p.picture) {
        const img = el('img');
        img.alt = '';
        img.addEventListener('error', () => img.replaceWith(icon(p.icon)));
        img.src = p.picture;
        picture.append(img);
      } else picture.append(icon(p.icon));
      const what = el('span', 'waste-what');
      what.append(own('waste-name', p.name), own('waste-date', p.date));
      row.append(picture, what, own('waste-when', t(p.days === 0 ? 'Today' : p.days === 1 ? 'Tomorrow' : `In ${p.days} days`)));
      grid.append(row);
    }
    return grid;
  }
}
