import {afterAll,afterEach,beforeEach,describe,expect,test} from 'bun:test';
import {GlobalRegistrator} from '@happy-dom/global-registrator';
import type {Entity,Hass} from '../src/types';

GlobalRegistrator.register({url:'http://localhost/'});
afterAll(()=>GlobalRegistrator.unregister());
const {canMove,coverPosition,coverStatus,CoversSection}=await import('../src/covers');
const {FlatwhiteHomeCard}=await import('../src/home');
const {discover}=await import('../src/discover');
const {setLocale,t}=await import('../src/i18n');
if(!customElements.get('flatwhite-test-covers-home'))customElements.define('flatwhite-test-covers-home',FlatwhiteHomeCard);

beforeEach(()=>setLocale('en'));
afterEach(()=>document.body.replaceChildren());

const ALL=15;
const cover=(id:string,state:string,attributes:Record<string,any>={}):Entity=>({entity_id:`cover.${id}`,state,attributes:{supported_features:ALL,...attributes}});

describe('cover state',()=>{
  test('reads the status and position, with or without feedback',()=>{
    expect(coverStatus(cover('a','opening'))).toBe('Opening');
    expect(coverStatus(cover('a','unknown'))).toBe('Unknown');
    expect(coverStatus(cover('a','unavailable'))).toBe('Unavailable');
    expect(coverStatus(undefined)).toBe('Unavailable');
    expect(coverPosition(cover('a','open',{current_position:39.6}))).toBe(40);
    expect(coverPosition(cover('a','closed',{current_position:0}))).toBe(0);
    expect(coverPosition(cover('a','open',{current_position:null}))).toBeUndefined();
  });
  test('only offers a direction the cover supports and is not already in',()=>{
    expect(canMove(cover('a','open',{current_position:100}),'open_cover')).toBe(false);
    expect(canMove(cover('a','open',{current_position:40}),'open_cover')).toBe(true);
    expect(canMove(cover('a','open'),'open_cover')).toBe(false);
    expect(canMove(cover('a','closed'),'close_cover')).toBe(false);
    expect(canMove(cover('a','closed',{assumed_state:true}),'close_cover')).toBe(true);
    expect(canMove(cover('a','closing',{current_position:40}),'close_cover')).toBe(false);
    expect(canMove(cover('a','closed',{supported_features:2}),'open_cover')).toBe(false);
    expect(canMove(cover('a','unknown'),'open_cover')).toBe(true);
    expect(canMove(cover('a','unavailable'),'open_cover')).toBe(false);
  });
});

function setup(states:Entity[],accept=true){
  const calls:any[]=[];
  const hass={states:Object.fromEntries(states.map(e=>[e.entity_id,e])),callService:async()=>{}} as Hass;
  const list=states.map(e=>({entity:e.entity_id,name:e.entity_id.slice(6),room:'living'}));
  const section=new CoversSection(list,async(service,ids,data)=>{calls.push([service,ids,data]);return accept;},{title:'Covers',className:'covers-section',roomName:()=>undefined,hidden:new Set()});
  document.body.append(section.element);
  section.data=hass;
  const tile=(id:string)=>section.element.querySelector<HTMLElement>(`[data-entity="cover.${id}"]`)!;
  const control=(id:string,label:string)=>tile(id).querySelector<HTMLButtonElement>(`button[aria-label="${label} ${id}"]`)!;
  const range=(id:string)=>tile(id).querySelector<HTMLInputElement>('input')!;
  const all=()=>[...section.element.querySelectorAll<HTMLButtonElement>('.covers-all-button')];
  const report=(e:Entity)=>{hass.states={...hass.states,[e.entity_id]:e};section.data=hass;};
  return {section,hass,calls,tile,control,range,all,report};
}

describe('cover tiles',()=>{
  test('hide what a cover cannot do',()=>{
    const {control,range}=setup([cover('full','open',{current_position:40}),cover('basic','open',{supported_features:3}),cover('view','open',{supported_features:0})]);
    expect(range('full').parentElement!.hidden).toBe(false);
    expect(control('full','Stop').hidden).toBe(false);
    expect(range('basic').parentElement!.hidden).toBe(true);
    expect(control('basic','Stop').hidden).toBe(true);
    expect(control('basic','Close').hidden).toBe(false);
    expect(control('view','Close').parentElement!.hidden).toBe(true);
  });
  test('send the position on release only, and hold it until the motor arrives',async()=>{
    const {calls,range,report}=setup([cover('a','open',{current_position:100})]);
    const slider=range('a');
    slider.value='70';slider.dispatchEvent(new Event('input'));
    slider.value='40';slider.dispatchEvent(new Event('input'));
    expect(calls).toEqual([]);
    slider.dispatchEvent(new Event('change'));
    await Promise.resolve();
    expect(calls).toEqual([['set_cover_position','cover.a',{position:40}]]);
    report(cover('a','closing',{current_position:80}));
    expect(slider.value).toBe('40');
    report(cover('a','open',{current_position:40}));
    report(cover('a','open',{current_position:55}));
    expect(slider.value).toBe('55');
  });
  test('a refused position goes back to the real one',async()=>{
    const {range}=setup([cover('a','open',{current_position:100})],false);
    range('a').value='40';range('a').dispatchEvent(new Event('change'));
    await Promise.resolve();await Promise.resolve();
    expect(range('a').value).toBe('100');
  });
  test('an update that changes nothing leaves the DOM alone',()=>{
    const {section,hass}=setup([cover('a','open',{current_position:40}),cover('b','closed',{supported_features:3}),cover('c','unavailable')]);
    const observer=new MutationObserver(()=>{});
    observer.observe(section.element,{attributes:true,childList:true,characterData:true,subtree:true});
    section.data={...hass,states:{...hass.states}};
    // happy-dom records a classList.toggle that changes nothing; browsers don't.
    expect(observer.takeRecords().map(r=>r.attributeName||r.type).filter(what=>what!=='class')).toEqual([]);
    observer.disconnect();
  });
});

describe('all up and all down',()=>{
  test('leave out garage doors, gates and doors, and covers already there',()=>{
    const {all,calls}=setup([
      cover('a','closed',{device_class:'blind'}),cover('b','open',{device_class:'shutter',current_position:100}),cover('c','closed'),
      cover('garage','closed',{device_class:'garage'}),cover('gate','closed',{device_class:'gate'}),cover('door','closed',{device_class:'door'}),
    ]);
    all()[0].click();
    expect(calls).toEqual([['open_cover',['cover.a','cover.c'],undefined]]);
  });
  test('leave out a group with a garage door in it, also inside another group',()=>{
    const {all,calls,report,section}=setup([cover('a','closed'),cover('b','closed'),cover('doors','closed',{entity_id:['cover.garage']}),cover('mixed','closed',{entity_id:['cover.x','cover.doors']}),cover('blinds','closed',{entity_id:['cover.x']})]);
    report(cover('garage','closed',{device_class:'garage'}));report(cover('x','closed',{device_class:'blind'}));
    all()[0].click();
    expect(calls).toEqual([['open_cover',['cover.a','cover.b','cover.blinds'],undefined]]);
    expect(section.element.querySelectorAll('.cover-tile').length).toBe(5);
  });
  test('hide when fewer than two covers would follow',()=>{
    const {all}=setup([cover('a','closed'),cover('garage','closed',{device_class:'garage'})]);
    expect(all().every(b=>b.hidden)).toBe(true);
  });
  test('disable when there is nothing left to move',()=>{
    const {all}=setup([cover('a','closed'),cover('b','closed')]);
    expect(all().map(b=>b.disabled)).toEqual([false,true]);
  });
});

function home(states:Entity[],entities:Record<string,any>,devices:Record<string,any>={}):Hass{
  return {states:Object.fromEntries(states.map(e=>[e.entity_id,e])),entities,devices,floors:{},areas:{bedroom:{area_id:'bedroom',name:'Bedroom'},garage:{area_id:'garage',name:'Garage'}},callService:async()=>{},callWS:async()=>({})};
}

describe('cover discovery',()=>{
  const found=discover(home([
    cover('bedroom_blind','open',{friendly_name:'Bedroom Blind'}),cover('spare','open'),cover('hidden','open'),
    cover('car_charge_port_door','closed'),cover('car_windows','closed'),
    cover('both','open',{entity_id:['cover.bedroom_blind']}),cover('far','open',{entity_id:['cover.hidden']}),
    {entity_id:'sensor.car_battery_range',state:'300',attributes:{}},
  ],{
    'cover.bedroom_blind':{area_id:'bedroom'},'cover.hidden':{area_id:'bedroom',hidden:true},'cover.both':{area_id:'bedroom'},'cover.far':{area_id:'bedroom'},
    'cover.car_charge_port_door':{area_id:'garage'},'cover.car_windows':{device_id:'car'},'sensor.car_battery_range':{device_id:'car'},
  },{car:{area_id:'garage'}}));
  test('takes visible covers with an area, without the car or a group of covers already shown',()=>{
    expect(found.covers?.map(c=>[c.entity,c.name,c.room])).toEqual([['cover.bedroom_blind','Blind','bedroom'],['cover.far','far','bedroom']]);
  });
  test('gives a room with only a cover a page',()=>{
    const rooms=discover(home([cover('bedroom_blind','open')],{'cover.bedroom_blind':{area_id:'bedroom'}})).rooms;
    expect(rooms?.map(r=>r.id)).toEqual(['bedroom']);
  });
});

describe('covers on the home card',()=>{
  function mount(config:Record<string,any>={}){
    const card=document.createElement('flatwhite-test-covers-home') as InstanceType<typeof FlatwhiteHomeCard>;
    card.setConfig(config);
    document.body.append(card);
    card.hass=home([cover('bedroom_blind','closing',{friendly_name:'Bedroom Blind'}),cover('garage_door','open',{friendly_name:'Garage Door',device_class:'garage'})],
      {'cover.bedroom_blind':{area_id:'bedroom'},'cover.garage_door':{area_id:'garage'}});
    return card.shadowRoot!;
  }
  const tiles=(root:ShadowRoot)=>[...root.querySelectorAll<HTMLElement>('.cover-tile')].map(n=>n.dataset.entity);
  test('shows every cover on the overview and only its own on a room page',()=>{
    const root=mount();
    expect(tiles(root)).toEqual(['cover.bedroom_blind','cover.garage_door']);
    [...root.querySelectorAll<HTMLButtonElement>('.dock .nav-item')].find(b=>b.textContent==='Bedroom')!.click();
    expect(tiles(root)).toEqual(['cover.bedroom_blind']);
    expect(root.querySelector('.summary')?.textContent).toBe('1 cover');
  });
  test('says in Rooms which covers move and which entrance is open',()=>{
    const details=[...mount().querySelectorAll('.room-detail')].map(n=>n.textContent);
    expect(details).toEqual(['Blind closing','Door open']);
  });
  test('follows customise',()=>{
    expect(tiles(mount({customise:{hidden_entities:['cover.garage_door']}}))).toEqual(['cover.bedroom_blind']);
    expect(tiles(mount({customise:{overview:{hidden:['covers']}}}))).toEqual(['cover.garage_door']);
    expect(tiles(mount({customise:{overview:{hidden:['doors']}}}))).toEqual(['cover.bedroom_blind']);
  });
  test('keeps garage doors apart from blinds',()=>{
    const root=mount();
    const section=(name:string)=>root.querySelector(`.${name}-section`)!;
    expect(section('covers').querySelectorAll('.cover-tile').length).toBe(1);
    expect(section('doors').querySelector('h2')?.textContent).toBe('Doors and gates');
    expect(section('doors').querySelector<HTMLElement>('.cover-tile')?.dataset.entity).toBe('cover.garage_door');
    [...root.querySelectorAll<HTMLButtonElement>('.dock .nav-item')].find(b=>b.textContent==='Garage')!.click();
    expect(root.querySelector('.summary')?.textContent).toBe('1 door or gate');
    expect(root.querySelector('.covers-section')).toBeNull();
  });
});

test('translates the controls',()=>{
  setLocale('nl-BE');
  expect(['Covers','All up','Closing','Close Screen','Stop Screen','Screen position','2 covers','1 door or gate'].map(t)).toEqual(['Zonwering','Alles omhoog','Gaat dicht','Screen sluiten','Screen stoppen','Positie van Screen','2 zonweringen','1 poort of deur']);
  setLocale('fr');
  expect(['Covers','All down','Closed','Close Screen','2 covers'].map(t)).toEqual(['Volets','Tout fermer','Fermé','Fermer Screen','2 volets']);
});
