import {el,moreInfo,connected,setChildren,type Hass} from './types';
import {t,uiLocale} from './i18n';

export interface Calendar {entity:string;name?:string;}
export interface CalendarEvent {entity:string;title:string;location:string;start:Date;end:Date;allDay:boolean;}
export interface CalendarDay {day:Date;events:CalendarEvent[];}

const REFRESH = 15 * 60_000, RETRY = 60_000;
const TINTS = ['#0a84ff', '#ff9f0a', '#30d158', '#bf5af2', '#ff6482', '#64d2ff'];

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Reads one event of a `calendar.get_events` response. An all-day event has dates without a time, meant in local time. */
export function readEvent(entity: string, raw: any): CalendarEvent | undefined {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/;
  const parse = (value: unknown) => {
    const day = String(value).match(date);
    return day ? new Date(+day[1], +day[2] - 1, +day[3]) : new Date(String(value));
  };
  const start = parse(raw?.start), end = parse(raw?.end);
  if (Number.isNaN(+start) || Number.isNaN(+end)) return;
  return {entity, title: String(raw.summary || '').trim(), location: String(raw.location || '').trim(), start, end, allDay: date.test(String(raw.start))};
}

/** Events that are not over yet, once each: on the day they start, or today when they already have. Today is always there. */
export function calendarDays(events: CalendarEvent[], now: Date, days: number): CalendarDay[] {
  const today = startOfDay(now), horizon = addDays(today, days);
  const groups = new Map<number, CalendarDay>([[+today, {day: today, events: []}]]);
  const upcoming = events.filter(e => e.start < horizon && (e.end > now || +e.end === +e.start && e.start >= now));
  upcoming.sort((a, b) => +a.start - +b.start || Number(b.allDay) - Number(a.allDay) || a.title.localeCompare(b.title));
  for (const event of upcoming) {
    const day = event.start < today ? today : startOfDay(event.start);
    if (!groups.has(+day)) groups.set(+day, {day, events: []});
    groups.get(+day)!.events.push(event);
  }
  return [...groups.values()].sort((a, b) => +a.day - +b.day);
}

/** The last day an event covers; an end at midnight belongs to the day before. */
export function lastDay(event: CalendarEvent): Date {
  return event.end > event.start ? startOfDay(new Date(+event.end - 1)) : startOfDay(event.start);
}

/** Fetches the events. It belongs to the dashboard, so they survive a rebuild of the page. */
export class CalendarFeed {
  events: CalendarEvent[] = [];
  /** Undefined until the first answer; then the calendars that did not answer. */
  failed?: string[];
  private key = '';
  private next = 0;
  private request = 0;

  constructor(private changed: () => void) {}

  /** Called on every update; asks Home Assistant only when something changed or the events are 15 minutes old. */
  sync(hass: Hass, calendars: Calendar[], days: number) {
    if (!connected(hass)) return;
    const now = new Date();
    const key = JSON.stringify([days, +startOfDay(now), calendars.map(({entity}) => {
      const e = hass.states[entity];
      return [entity, e?.state, e?.last_updated, e?.attributes.message, e?.attributes.start_time];
    })]);
    if (key === this.key && +now < this.next) return;
    this.key = key;
    this.next = +now + REFRESH;
    void this.fetch(hass, calendars.map(c => c.entity), now, addDays(startOfDay(now), days));
  }

  stop() {
    this.request++;
    this.key = '';
  }

  private async fetch(hass: Hass, entities: string[], from: Date, to: Date) {
    const request = ++this.request;
    const failed: string[] = [];
    // One call per calendar: a single call fails as a whole when one calendar does.
    const lists = await Promise.all(entities.map(async entity => {
      try {
        const answer: any = await hass.callService('calendar', 'get_events',
          {entity_id: entity, start_date_time: from.toISOString(), end_date_time: to.toISOString()}, undefined, false, true);
        const events = answer?.response?.[entity]?.events;
        if (!Array.isArray(events)) throw new Error('No events in the response');
        return events.map(raw => readEvent(entity, raw)).filter((e): e is CalendarEvent => !!e);
      } catch {
        failed.push(entity);
        return this.events.filter(e => e.entity === entity);
      }
    }));
    if (request !== this.request) return;
    if (failed.length) this.next = Date.now() + RETRY;
    this.events = lists.flat();
    this.failed = failed;
    this.changed();
  }
}

/** Event titles, places and calendar names are the user's own words: never translated. */
function own(tag: 'span' | 'h3', className: string, text: string) {
  const e = el(tag, className);
  e.textContent = text;
  return e;
}

export class CalendarSection {
  readonly element = el('section', 'calendar-section');
  private card: HTMLElement = el('article', 'light-tile calendar-card');

  constructor(private calendars: Calendar[], private days: number, private feed: CalendarFeed, compact = false) {
    const heading = el('div', 'section-heading');
    heading.append(el('h2', '', 'Calendar'));
    this.element.classList.toggle('compact', compact);
    const panel = compact ? el('article', 'light-tile calendar-card') : this.element;
    if (compact) {
      this.card.className = 'calendar-list';
      this.element.append(panel);
    }
    panel.append(heading, this.card);
  }

  set data(hass: Hass) {
    this.feed.sync(hass, this.calendars, this.days);
    const {events, failed} = this.feed;
    if (!failed) {
      setChildren(this.card, 'loading', () => [el('p', 'calendar-note', 'Loading events…')]);
      return;
    }
    const now = new Date(), today = startOfDay(now), locale = uiLocale(hass.locale?.language);
    const time = new Intl.DateTimeFormat(locale, {hour: '2-digit', minute: '2-digit'});
    const weekday = new Intl.DateTimeFormat(locale, {weekday: 'long'});
    const date = new Intl.DateTimeFormat(locale, {day: 'numeric', month: 'long'});
    const until = new Intl.DateTimeFormat(locale, {weekday: 'short', day: 'numeric', month: 'long'});
    const shown = this.calendars.map(c => c.entity);
    const names = this.calendars.map(c => c.name || String(hass.states[c.entity]?.attributes.friendly_name || c.entity));

    const model = calendarDays(events.filter(e => shown.includes(e.entity)), now, this.days).map(({day, events}) => ({
      today: +day === +today,
      name: +day === +today ? 'Today' : +day === +addDays(today, 1) ? 'Tomorrow' : weekday.format(day).replace(/^./, c => c.toUpperCase()),
      date: date.format(day),
      events: events.map(e => {
        const last = lastDay(e), several = last > startOfDay(e.start), index = shown.indexOf(e.entity);
        return {
          entity: e.entity,
          title: e.title,
          tint: TINTS[index % TINTS.length],
          now: !e.allDay && e.start <= now,
          start: e.allDay ? 'All day' : e.start < today ? 'Now' : time.format(e.start),
          end: e.allDay || several || +e.end === +e.start ? '' : time.format(e.end),
          until: several && last > today ? until.format(last) : '',
          detail: [shown.length > 1 ? names[index] : '', e.location].filter(Boolean).join(' · '),
        };
      }),
    }));
    const empty = model.every(day => !day.events.length);
    const note = failed.length === shown.length ? 'Could not load the calendar.' : failed.length ? 'Some calendars could not be loaded.' : '';

    setChildren(this.card, JSON.stringify([model, note]), () => {
      const grid = el('div', 'calendar-days');
      for (const day of empty ? [] : model) {
        const block = el('div', `calendar-day${day.today ? ' today' : ''}`);
        const head = own('h3', '', t(day.name));
        head.append(own('span', 'calendar-date', day.date));
        block.append(head);
        if (!day.events.length) block.append(el('p', 'calendar-note', 'Nothing left today'));
        for (const event of day.events) {
          const row = el('button', `calendar-event${event.now ? ' now' : ''}`);
          row.type = 'button';
          row.style.setProperty('--tint', event.tint);
          row.addEventListener('click', () => moreInfo(this.element, event.entity));
          const when = el('span', 'calendar-time');
          when.append(own('span', '', t(event.start)));
          if (event.end) when.append(own('span', 'calendar-end', event.end));
          const what = el('span', 'calendar-what');
          what.append(own('span', 'calendar-title', event.title || t('Untitled event')));
          if (event.until) what.append(own('span', 'calendar-detail', t(`until ${event.until}`)));
          if (event.detail) what.append(own('span', 'calendar-detail', event.detail));
          row.append(when, what);
          block.append(row);
        }
        grid.append(block);
      }
      const notes = [note, empty && failed.length < shown.length ? (this.days === 1 ? 'Nothing left today' : `Nothing planned in the next ${this.days} days`) : ''];
      return [...(empty ? [] : [grid]), ...notes.filter(Boolean).map(text => el('p', 'calendar-note', text))];
    });
  }
}
