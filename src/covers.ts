import {el,icon,button,moreInfo,connected,setText,setAttr,type Hass,type Entity} from './types';

/** A blind, screen, shutter, garage door… (`cover.*`) and the room it is in. An `entrance` shows under Doors and gates. */
export interface Cover {entity:string;name:string;room:string;icon?:string;entrance?:boolean;}
type Service = 'open_cover' | 'close_cover' | 'stop_cover' | 'set_cover_position';
/** Calls a `cover.*` action; resolves to whether Home Assistant accepted it. */
export type SendCover = (service: Service, ids: string | string[], data?: Record<string, unknown>) => Promise<boolean>;

const OPEN = 1, CLOSE = 2, SET_POSITION = 4, STOP = 8;
/** Never part of "All up" / "All down": opening one by accident lets people in. */
const ENTRANCES = ['garage', 'gate', 'door'];
const SIDEWAYS = ['awning', 'curtain', 'door', 'gate'];
/** Open and closed icon per device class. */
const ICONS: Record<string, [string, string]> = {
  awning: ['mdi:awning-outline', 'mdi:awning-outline'], blind: ['mdi:blinds-horizontal', 'mdi:blinds-horizontal-closed'],
  curtain: ['mdi:curtains', 'mdi:curtains-closed'], door: ['mdi:door-open', 'mdi:door-closed'],
  garage: ['mdi:garage-open', 'mdi:garage'], gate: ['mdi:gate-open', 'mdi:gate'],
  shade: ['mdi:roller-shade', 'mdi:roller-shade-closed'], shutter: ['mdi:window-shutter-open', 'mdi:window-shutter'],
};
const WINDOW: [string, string] = ['mdi:window-open', 'mdi:window-closed'];

/** Covers without feedback report `unknown` and can still be moved; only `unavailable` can't. */
const reachable = (e?: Entity): e is Entity => !!e && e.state !== 'unavailable';
const supports = (e: Entity | undefined, feature: number) => (Number(e?.attributes.supported_features) & feature) !== 0;
const isMoving = (e?: Entity) => e?.state === 'opening' || e?.state === 'closing';
/** A cover group has no device class of its own, so one with a garage door, gate or door anywhere in it counts as one too. */
export function isEntrance(id: string, states: Hass['states'] = {}, seen = new Set<string>()): boolean {
  if (seen.has(id)) return false;
  seen.add(id);
  const {device_class: kind, entity_id: members} = states[id]?.attributes ?? {};
  return ENTRANCES.includes(kind) || Array.isArray(members) && members.some(member => isEntrance(member, states, seen));
}

/** 0 (closed) to 100 (open), or undefined for a cover that doesn't report it. */
export function coverPosition(e?: Entity): number | undefined {
  const value = e?.attributes.current_position;
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : undefined;
}
export function coverStatus(e?: Entity): string {
  if (!reachable(e)) return 'Unavailable';
  return ({open: 'Open', closed: 'Closed', opening: 'Opening', closing: 'Closing'} as Record<string, string>)[e.state] || 'Unknown';
}
/** Whether the cover offers this direction and isn't already there or on its way. */
export function canMove(e: Entity | undefined, service: 'open_cover' | 'close_cover'): boolean {
  const opening = service === 'open_cover';
  if (!reachable(e) || !supports(e, opening ? OPEN : CLOSE)) return false;
  if (e.attributes.assumed_state === true) return true;
  const position = coverPosition(e);
  const there = position === undefined ? e.state === (opening ? 'open' : 'closed') : position === (opening ? 100 : 0);
  return !there && e.state !== (opening ? 'opening' : 'closing');
}

const show = (e: HTMLElement, on: boolean) => { if (e.hidden === on) e.hidden = !on; };
const enable = (e: HTMLButtonElement | HTMLInputElement, on: boolean) => { if (e.disabled === on) e.disabled = !on; };

interface Tile {
  config: Cover;
  element: HTMLElement;
  glyph: HTMLElement;
  state: HTMLElement;
  position: HTMLElement;
  open: HTMLButtonElement;
  stop: HTMLButtonElement;
  close: HTMLButtonElement;
  range: HTMLInputElement;
  /** The position just asked for, shown while the motor is on its way there. */
  target?: {value: number; until: number};
}

export class CoversSection {
  readonly element: HTMLElement;
  private tiles: Tile[] = [];
  private all: {service: 'open_cover' | 'close_cover'; button: HTMLButtonElement}[] = [];
  private hass?: Hass;

  constructor(list: Cover[], private send: SendCover, opts: {
    title: string; className: string; roomName: (id: string) => string | undefined; hidden: Set<string>;
  }) {
    this.element = el('section', opts.className);
    const heading = el('div', 'section-heading');
    const actions = el('div', 'covers-all');
    for (const [service, label, glyph] of [['open_cover', 'All up', 'mdi:arrow-up'], ['close_cover', 'All down', 'mdi:arrow-down']] as const) {
      const control = button(label, glyph, () => this.moveAll(service), 'covers-all-button');
      control.append(el('span', '', label));
      actions.append(control);
      this.all.push({service, button: control});
    }
    heading.append(el('h2', '', opts.title), actions);
    const grid = el('div', 'lights-grid');
    grid.style.setProperty('--cols', String(Math.max(3, Math.ceil(list.length / Math.ceil(list.length / 6)))));
    grid.append(...list.map(config => this.tile(config, opts)));
    this.element.append(heading, grid);
  }

  private tile(config: Cover, opts: {roomName: (id: string) => string | undefined; hidden: Set<string>}) {
    const {entity, name} = config;
    const card = el('article', 'light-tile cover-tile');
    card.dataset.entity = entity;
    card.dataset.name = name;
    card.classList.toggle('left-out', opts.hidden.has(entity));
    const top = el('div', 'tile-top');
    const badge = el('div', 'cover-icon');
    const glyph = icon(config.icon || WINDOW[0]);
    badge.append(glyph);
    const state = el('div', 'device-state');
    const word = el('div');
    const position = el('div', 'cover-position');
    state.append(word, position);
    top.append(badge, state);
    const label = el('button', 'device-name', name);
    label.addEventListener('click', () => moreInfo(this.element, entity));
    card.append(top, label);
    const room = opts.roomName(config.room);
    if (room) card.append(el('div', 'climate-room', room));

    const track = el('div', 'brightness');
    const range = el('input');
    range.type = 'range';
    range.min = '0';
    range.max = '100';
    range.step = '1';
    setAttr(range, 'aria-label', `${name} position`);
    range.addEventListener('input', () => { setText(position, `${range.value}%`); show(position, true); });
    range.addEventListener('change', () => this.move(tile, 'set_cover_position', Number(range.value)));
    track.append(range);

    const controls = el('div', 'cover-controls');
    const control = (label: string, glyph: string, service: Service) => button(`${label} ${name}`, glyph, () => this.move(tile, service), 'cover-control');
    const open = control('Open', 'mdi:arrow-up', 'open_cover');
    const stop = control('Stop', 'mdi:stop', 'stop_cover');
    const close = control('Close', 'mdi:arrow-down', 'close_cover');
    controls.append(open, stop, close);
    card.append(track, controls);
    const tile: Tile = {config, element: card, glyph, state: word, position, open, stop, close, range};
    this.tiles.push(tile);
    return card;
  }

  private move(tile: Tile, service: Service, position?: number) {
    tile.target = position === undefined ? undefined : {value: position, until: Date.now() + 5000};
    void this.send(service, tile.config.entity, position === undefined ? {} : {position}).then(ok => {
      if (!ok) tile.target = undefined;
      this.update();
    });
  }

  private together(service: 'open_cover' | 'close_cover') {
    return this.tiles.filter(({config}) => {
      const e = this.hass?.states[config.entity];
      return !isEntrance(config.entity, this.hass?.states) && supports(e, service === 'open_cover' ? OPEN : CLOSE);
    });
  }

  private moveAll(service: 'open_cover' | 'close_cover') {
    const tiles = this.together(service).filter(tile => canMove(this.hass?.states[tile.config.entity], service));
    for (const tile of tiles) tile.target = undefined;
    if (tiles.length) void this.send(service, tiles.map(tile => tile.config.entity));
  }

  set data(hass: Hass) {
    this.hass = hass;
    this.update();
  }

  private update() {
    const hass = this.hass;
    if (!hass) return;
    const online = connected(hass);
    for (const {service, button} of this.all) {
      const tiles = this.together(service);
      show(button, tiles.length > 1);
      enable(button, online && tiles.some(tile => canMove(hass.states[tile.config.entity], service)));
    }
    for (const tile of this.tiles) {
      const e = hass.states[tile.config.entity];
      const position = coverPosition(e);
      const moving = isMoving(e);
      const closed = e?.state === 'closed';
      const kind = e?.attributes.device_class;
      const usable = online && reachable(e);
      tile.element.classList.toggle('open', reachable(e) && !closed && e.state !== 'unknown');
      tile.element.classList.toggle('moving', moving);
      setAttr(tile.glyph, 'icon', tile.config.icon || (ICONS[kind] || WINDOW)[closed ? 1 : 0]);
      setText(tile.state, coverStatus(e));

      const sideways = SIDEWAYS.includes(kind);
      setAttr(tile.open.firstElementChild!, 'icon', sideways ? 'mdi:arrow-expand-horizontal' : 'mdi:arrow-up');
      setAttr(tile.close.firstElementChild!, 'icon', sideways ? 'mdi:arrow-collapse-horizontal' : 'mdi:arrow-down');
      show(tile.open, supports(e, OPEN));
      show(tile.stop, supports(e, STOP));
      show(tile.close, supports(e, CLOSE));
      show(tile.open.parentElement!, supports(e, OPEN | STOP | CLOSE));
      enable(tile.open, online && canMove(e, 'open_cover'));
      enable(tile.stop, usable);
      enable(tile.close, online && canMove(e, 'close_cover'));

      show(tile.range.parentElement!, supports(e, SET_POSITION));
      enable(tile.range, usable);
      if (tile.target && (position === tile.target.value || (!moving && Date.now() > tile.target.until))) tile.target = undefined;
      if (tile.range.matches(':active')) continue;
      const value = String(tile.target?.value ?? position ?? (closed ? 0 : 100));
      if (tile.range.value !== value) tile.range.value = value;
      const partly = reachable(e) && position !== undefined && position > 0 && position < 100;
      if (partly) setText(tile.position, `${position}%`);
      show(tile.position, partly);
    }
  }
}
