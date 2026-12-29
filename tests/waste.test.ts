import {afterAll,afterEach,beforeEach,describe,expect,setSystemTime,test} from 'bun:test';
import {GlobalRegistrator} from '@happy-dom/global-registrator';
import type {Hass} from '../src/types';

GlobalRegistrator.register({url:'http://localhost/'});
afterAll(()=>GlobalRegistrator.unregister());
const {WasteSection,pickupDate,pickups}=await import('../src/waste');
const {FlatwhiteHomeCard}=await import('../src/home');
const {discover}=await import('../src/discover');
const {setLocale}=await import('../src/i18n');
if(!customElements.get('flatwhite-test-waste-home'))customElements.define('flatwhite-test-waste-home',FlatwhiteHomeCard);

const NOW=new Date(2026,2,10,21,30);
beforeEach(()=>{setLocale('en-IE');setSystemTime(NOW);});
afterEach(()=>{document.body.replaceChildren();setSystemTime();});

const ADDRESS='1 Example Street';
function home(dates:Record<string,string>,attributes:Record<string,any>={}){
  const ids=Object.keys(dates).map(name=>'sensor.'+name.toLowerCase());
  return {
    states:Object.fromEntries(Object.entries(dates).map(([name,state],i)=>[ids[i],{entity_id:ids[i],state,attributes:{friendly_name:`${ADDRESS} ${name}`,device_class:'date',icon:'mdi:trash-can',...attributes}}])),
    entities:Object.fromEntries(ids.map(id=>[id,{platform:'recycle_app',device_id:'waste'}])),
    devices:{waste:{name:ADDRESS}},areas:{},floors:{},user:{name:'Sam',is_admin:false},locale:{language:'en-IE'},callWS:async()=>({}),callService:async()=>({}),
  } as unknown as Hass;
}
const all=(hass:Hass)=>Object.keys(hass.states).map(entity=>({entity}));
const list=(hass:Hass,now=NOW)=>pickups(hass,all(hass),now).map(p=>[p.name,p.days]);

describe('pickups',()=>{
  test('reads a date as a local day, and a timestamp as the day it falls on',()=>{
    expect(pickupDate('2026-03-12')).toEqual(new Date(2026,2,12));
    expect(pickupDate(new Date(2026,2,12,6).toISOString())).toEqual(new Date(2026,2,12));
    for(const state of ['unknown','unavailable','','Paper','12',undefined])expect(pickupDate(state)).toBeUndefined();
  });
  test('puts the soonest first, without unknown and past dates',()=>{
    expect(list(home({Paper:'2026-03-19',Organic:'2026-03-11',Residual:'2026-03-10',Glass:'2026-03-09',Textile:'unknown'}))).toEqual([['Residual',0],['Organic',1],['Paper',9]]);
  });
  test('counts days from the date, across the clock change, and ignores a days attribute',()=>{
    expect(list(home({Paper:'2026-03-30'},{days:99}),new Date(2026,2,28,23,59))).toEqual([['Paper',2]]);
  });
  test('names the type without the device, which carries the home address',()=>{
    const hass=home({Paper:'2026-03-19'});
    expect(list(hass)).toEqual([['Paper',9]]);
    hass.devices!.waste={name:'Recycle!',name_by_user:ADDRESS};
    expect(list(hass)).toEqual([['Paper',9]]);
    expect(pickups(hass,[{entity:'sensor.paper',name:'Cardboard'}],NOW)[0].name).toBe('Cardboard');
  });
});

describe('waste section',()=>{
  const mount=(hass:Hass)=>{
    const section=new WasteSection(all(hass));
    document.body.append(section.element);
    section.data=hass;
    return {section,text:(s:string)=>[...section.element.querySelectorAll(s)].map(n=>n.textContent)};
  };
  test('makes today and tomorrow stand out, in the chosen language',()=>{
    setLocale('nl-BE');
    const hass=home({Paper:'2026-03-15',Organic:'2026-03-11',Residual:'2026-03-10'});
    hass.locale={language:'nl-BE'};
    const {text}=mount(hass);
    expect(text('h2')).toEqual(['Afval']);
    expect(text('.waste-when')).toEqual(['Vandaag','Morgen','Over 5 dagen']);
    expect(text('.soon .waste-name')).toEqual(['Residual','Organic']);
    expect(text('.waste-date')[2]).toBe('Zondag 15 maart');
  });
  test('opens the sensor on a tap, and falls back to its icon when the picture is missing',()=>{
    const {section}=mount(home({Paper:'2026-03-15'},{entity_picture:'/paper.png'}));
    let opened='';
    section.element.addEventListener('hass-more-info',e=>opened=(e as CustomEvent).detail.entityId);
    section.element.querySelector<HTMLElement>('.waste-row')!.click();
    expect(opened).toBe('sensor.paper');
    section.element.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(section.element.querySelector('.waste-picture ha-icon')?.getAttribute('icon')).toBe('mdi:trash-can');
  });
  test('says so when no date is known',()=>{
    expect(mount(home({Paper:'unknown'})).text('.waste-note')).toEqual(['No pickup dates known']);
  });
  test('an update that changes nothing leaves the DOM alone, a new day does not',()=>{
    const hass=home({Paper:'2026-03-11'},{entity_picture:'/paper.png'});
    const {section,text}=mount(hass);
    const observer=new MutationObserver(()=>{});
    observer.observe(section.element,{attributes:true,childList:true,characterData:true,subtree:true});
    section.data={...hass,states:{...hass.states}};
    expect(observer.takeRecords()).toEqual([]);
    observer.disconnect();
    setSystemTime(new Date(2026,2,11,0,0));
    section.data=hass;
    expect(text('.waste-when')).toEqual(['Today']);
  });
});

describe('waste on the home card',()=>{
  test('finds the date sensors of the integration, and keeps its calendars out of Calendar',()=>{
    const hass=home({Paper:'2026-03-15'});
    Object.assign(hass.states,{
      'sensor.collection_today':{entity_id:'sensor.collection_today',state:'Paper',attributes:{}},
      'sensor.passport':{entity_id:'sensor.passport',state:'2026-03-15',attributes:{device_class:'date'}},
      'calendar.address':{entity_id:'calendar.address',state:'off',attributes:{friendly_name:ADDRESS}},
      'calendar.family':{entity_id:'calendar.family',state:'off',attributes:{}},
    });
    for(const id of ['sensor.collection_today','calendar.address'])hass.entities![id]={platform:'recycle_app',device_id:'waste'};
    expect(discover(hass).waste).toEqual([{entity:'sensor.paper'}]);
    expect(discover(hass).calendars).toEqual([{entity:'calendar.family'}]);
  });
  test('takes sensors of any integration from the config, and hides in Customise',()=>{
    const show=(config:Record<string,any>)=>{
      const hass=home({Paper:'2026-03-15',Glass:'2026-03-16'});
      hass.entities={'sensor.paper':{platform:'recycle_app'}};
      const card=document.createElement('flatwhite-test-waste-home') as InstanceType<typeof FlatwhiteHomeCard>;
      card.setConfig(config);document.body.append(card);card.hass=hass;
      return card.shadowRoot!.querySelectorAll('.waste-row').length;
    };
    expect(show({})).toBe(1);
    expect(show({waste:['sensor.paper',{entity:'sensor.glass',name:'Glass'}]})).toBe(2);
    expect(show({customise:{overview:{hidden:['waste']}}})).toBe(0);
  });
  test('as a card, the heading sits inside it',()=>{
    const hass=home({Paper:'2026-03-15'});
    const section=new WasteSection(all(hass),true);
    section.data=hass;
    expect([...section.element.querySelectorAll('.waste-card h2, .waste-card .waste-name')].map(n=>n.textContent)).toEqual(['Waste','Paper']);
  });
});
