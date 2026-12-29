import {afterAll,afterEach,beforeEach,describe,expect,setSystemTime,test} from 'bun:test';
import {GlobalRegistrator} from '@happy-dom/global-registrator';
import type {Hass} from '../src/types';

GlobalRegistrator.register({url:'http://localhost/'});
afterAll(()=>GlobalRegistrator.unregister());
const {CalendarFeed,CalendarSection,calendarDays,lastDay,readEvent}=await import('../src/calendar');
const {FlatwhiteHomeCard}=await import('../src/home');
const {discover}=await import('../src/discover');
const {setLocale}=await import('../src/i18n');
if(!customElements.get('flatwhite-test-calendar-home'))customElements.define('flatwhite-test-calendar-home',FlatwhiteHomeCard);

const NOW=new Date(2026,2,10,9,0);
beforeEach(()=>{setLocale('en-IE');setSystemTime(NOW);});
afterEach(()=>{document.body.replaceChildren();setSystemTime();});

const event=(summary:string,start:string,end:string,extra={})=>readEvent('calendar.family',{summary,start,end,...extra})!;
const titles=(events:any[],now=NOW,days=7)=>calendarDays(events,now,days).map(d=>[d.day.getDate(),...d.events.map(e=>e.title)]);

describe('calendar events',()=>{
  test('reads dates as local days and times with their offset',()=>{
    const allDay=event('Trip','2026-03-12','2026-03-14');
    expect(allDay.allDay).toBe(true);
    expect(allDay.start).toEqual(new Date(2026,2,12));
    expect(event('Call','2026-03-10T23:30:00-05:00','2026-03-11T00:30:00-05:00').start).toEqual(new Date(2026,2,11,4,30));
    expect(readEvent('calendar.family',{summary:'Broken'})).toBeUndefined();
  });
  test('ends an all-day event the day before its exclusive end',()=>{
    expect(lastDay(event('Trip','2026-03-12','2026-03-14'))).toEqual(new Date(2026,2,13));
    expect(lastDay(event('Late','2026-03-12T20:00:00','2026-03-13T00:00:00'))).toEqual(new Date(2026,2,12));
  });
  test('groups by day, all-day first, without what is over or too far away',()=>{
    expect(titles([
      event('Dinner','2026-03-10T19:00:00','2026-03-10T21:00:00'),event('Over','2026-03-10T07:00:00','2026-03-10T08:00:00'),
      event('Running','2026-03-10T08:30:00','2026-03-10T09:30:00'),event('Birthday','2026-03-12','2026-03-13'),
      event('Dentist','2026-03-12T08:00:00','2026-03-12T08:30:00'),event('Yesterday','2026-03-09','2026-03-10'),
      event('Far','2026-03-17','2026-03-18'),
    ])).toEqual([[10,'Running','Dinner'],[12,'Birthday','Dentist']]);
  });
  test('shows an event of several days once, today when it already started',()=>{
    expect(titles([event('Holiday','2026-03-08','2026-03-13'),event('Trip','2026-03-14','2026-03-16')])).toEqual([[10,'Holiday'],[14,'Trip']]);
  });
  test('keeps whole days across the clock change',()=>{
    expect(titles([event('Sunday','2026-03-29','2026-03-30'),event('Monday','2026-03-30','2026-03-31')],new Date(2026,2,28,12),3)).toEqual([[28],[29,'Sunday'],[30,'Monday']]);
  });
});

const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
function server(answers:Record<string,any[]|Error>){
  const calls:any[][]=[];
  const hass={
    states:Object.fromEntries(Object.keys(answers).map(id=>[id,{entity_id:id,state:'off',attributes:{friendly_name:id.slice(9)},last_updated:'1'}])),
    entities:{},devices:{},areas:{},floors:{},user:{name:'Sam',is_admin:false},locale:{language:'en-IE'},callWS:async()=>({}),
    callService:async(...args:any[])=>{calls.push(args);const id=args[2].entity_id,answer=answers[id];if(answer instanceof Error)throw answer;return {context:{},response:{[id]:{events:answer}}};},
  } as unknown as Hass;
  return {hass,calls,answers};
}
const FAMILY=[{summary:'Lights',start:'2026-03-10T10:00:00',end:'2026-03-10T11:00:00',location:'Town hall'}];

describe('calendar feed',()=>{
  const feed=(hass:Hass,entities:string[])=>{let changes=0;const f=new CalendarFeed(()=>changes++);return {f,sync:()=>f.sync(hass,entities.map(entity=>({entity})),7),changes:()=>changes};};
  test('asks for a response, without a Home Assistant error toast',async()=>{
    const {hass,calls}=server({'calendar.family':FAMILY});
    const {f,sync}=feed(hass,['calendar.family']);
    sync();await settle();
    expect(calls).toEqual([['calendar','get_events',{entity_id:'calendar.family',start_date_time:NOW.toISOString(),end_date_time:new Date(2026,2,17).toISOString()},undefined,false,true]]);
    expect(f.events.map(e=>e.title)).toEqual(['Lights']);
    expect(f.failed).toEqual([]);
  });
  test('asks again after 15 minutes, on a new day and when the calendar changes, but not on other updates',async()=>{
    const {hass,calls}=server({'calendar.family':FAMILY});
    const {sync}=feed(hass,['calendar.family']);
    sync();sync();await settle();sync();
    expect(calls.length).toBe(1);
    setSystemTime(new Date(+NOW+15*60_000));sync();
    expect(calls.length).toBe(2);
    hass.states['calendar.family']={...hass.states['calendar.family'],last_updated:'2'};sync();
    expect(calls.length).toBe(3);
    setSystemTime(new Date(2026,2,10,23,59));sync();
    setSystemTime(new Date(2026,2,11,0,0));sync();
    expect(calls.length).toBe(5);
  });
  test('keeps the events of a calendar that stops answering, and retries it after a minute',async()=>{
    const {hass,calls,answers}=server({'calendar.family':FAMILY,'calendar.work':new Error('offline')});
    const {f,sync}=feed(hass,['calendar.family','calendar.work']);
    sync();await settle();
    expect(f.failed).toEqual(['calendar.work']);
    answers['calendar.family']=new Error('offline');
    setSystemTime(new Date(+NOW+59_000));sync();
    expect(calls.length).toBe(2);
    setSystemTime(new Date(+NOW+60_000));sync();await settle();
    expect(calls.length).toBe(4);
    expect(f.events.length).toBe(1);
  });
  test('drops an answer that arrives after it stopped',async()=>{
    const {hass}=server({'calendar.family':FAMILY});
    const {f,sync,changes}=feed(hass,['calendar.family']);
    sync();f.stop();await settle();
    expect(changes()).toBe(0);
  });
});

describe('calendar section',()=>{
  async function mount(answers:Record<string,any[]|Error>){
    const {hass}=server(answers);
    const entities=Object.keys(answers);
    let section:InstanceType<typeof CalendarSection>;
    const feed=new CalendarFeed(()=>{section.data=hass;});
    section=new CalendarSection(entities.map(entity=>({entity})),7,feed);
    document.body.append(section.element);
    section.data=hass;
    const loading=section.element.textContent;
    await settle();
    return {section,hass,loading,text:(s:string)=>[...section.element.querySelectorAll(s)].map(n=>n.textContent)};
  }
  test('shows the events and never translates their titles',async()=>{
    setLocale('nl-BE');
    const {text,loading}=await mount({'calendar.family':FAMILY});
    expect(loading).toContain('Afspraken laden');
    expect(text('h2')).toEqual(['Agenda']);
    expect(text('.calendar-title')).toEqual(['Lights']);
    expect(text('.calendar-detail')).toEqual(['Town hall']);
    expect(text('h3')[0]).toStartWith('Vandaag');
  });
  test('names the calendar when there are several, and opens it on a tap',async()=>{
    const {section,text}=await mount({'calendar.family':FAMILY,'calendar.work':[{summary:'Trade fair',start:'2026-03-11',end:'2026-03-14'}]});
    expect(text('.calendar-detail')).toEqual(['family · Town hall',expect.stringMatching(/^until Fri,? 13 March$/),'work']);
    let opened='';
    section.element.addEventListener('hass-more-info',e=>opened=(e as CustomEvent).detail.entityId);
    section.element.querySelectorAll<HTMLElement>('.calendar-event')[1].click();
    expect(opened).toBe('calendar.work');
  });
  test('says when nothing is planned and when loading failed',async()=>{
    expect((await mount({'calendar.family':[]})).text('.calendar-note')).toEqual(['Nothing planned in the next 7 days']);
    expect((await mount({'calendar.family':new Error('offline')})).text('.calendar-note')).toEqual(['Could not load the calendar.']);
    expect((await mount({'calendar.family':FAMILY,'calendar.work':new Error('offline')})).text('.calendar-note')).toEqual(['Some calendars could not be loaded.']);
  });
  test('an update that changes nothing leaves the DOM alone',async()=>{
    const {section,hass}=await mount({'calendar.family':FAMILY});
    const observer=new MutationObserver(()=>{});
    observer.observe(section.element,{attributes:true,childList:true,characterData:true,subtree:true});
    section.data={...hass,states:{...hass.states}};
    expect(observer.takeRecords()).toEqual([]);
    observer.disconnect();
  });
});

describe('calendar on the home card',()=>{
  test('finds visible calendars, and takes a list of ids from the config',async()=>{
    const {hass}=server({'calendar.family':FAMILY,'calendar.hidden':[]});
    hass.entities={'calendar.hidden':{hidden:true}};
    expect(discover(hass).calendars).toEqual([{entity:'calendar.family'}]);
    const show=async(config:Record<string,any>)=>{
      const card=document.createElement('flatwhite-test-calendar-home') as InstanceType<typeof FlatwhiteHomeCard>;
      card.setConfig(config);document.body.append(card);card.hass=hass;await settle();
      return card.shadowRoot!.querySelectorAll('.calendar-event').length;
    };
    expect(await show({})).toBe(1);
    expect(await show({calendars:['calendar.hidden']})).toBe(0);
    expect(await show({customise:{overview:{hidden:['calendar']}}})).toBe(0);
  });
  test('as a card, the heading sits inside it and the events still show',async()=>{
    const {hass}=server({'calendar.family':FAMILY});
    const card=document.createElement('flatwhite-test-calendar-home') as InstanceType<typeof FlatwhiteHomeCard>;
    card.setConfig({calendar_layout:'card'});document.body.append(card);card.hass=hass;await settle();
    const section=card.shadowRoot!.querySelector('.calendar-section.compact > .calendar-card')!;
    expect(section.querySelector('h2')!.textContent).toBe('Calendar');
    expect(section.querySelectorAll('.calendar-list .calendar-event').length).toBe(1);
  });
});
