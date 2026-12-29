const params = new URLSearchParams(location.search);
if (params.has('nolens')) {
  const original = window.matchMedia.bind(window);
  window.matchMedia = query => query.includes('prefers-reduced-transparency') ? { ...original(query), matches: true, addEventListener() {}, removeEventListener() {} } : original(query);
}
customElements.define('ha-card', class extends HTMLElement {});
const {HarnessIcon}=await import('./icons.js');
customElements.define('ha-icon', HarnessIcon);
await import(params.get('bundle') || '/dist/flatwhite-home.js');
const states = {}, entities = {}, devices = {};
const areas = Object.fromEntries(['living', 'kitchen', 'garage'].map((id, i) => [id, { area_id: id, name: ['Living room', 'Kitchen', 'Garage'][i] }]));
function add(id, state, attributes = {}, registry = {}) {
  states[id] = { entity_id: id, state, attributes };
  entities[id] = { entity_id: id, ...registry };
}
for (let i = 0; i < 8; i++) add(`light.lamp_${i}`, i % 2 ? 'off' : 'on', { friendly_name: `Lamp ${i}`, brightness: 180, supported_color_modes: ['brightness'] }, { platform: 'hue', area_id: ['living', 'kitchen', 'garage'][i % 3] });
for (let i = 0; i < 2; i++) add(`media_player.tv_${i}`, 'off', { friendly_name: `TV ${i}`, device_class: 'tv', supported_features: 0 }, { platform: 'test', area_id: 'living' });
for (let i = 0; i < 40; i++) add(`sensor.unrelated_${i}`, '0');
if (params.has('climate')) {
  const limits = {min_temp: 16, max_temp: 30, target_temp_step: 0.5};
  add('climate.living_ac', 'heat', {
    ...limits, friendly_name: 'Living room AC', hvac_modes: ['off', 'heat', 'cool'],
    supported_features: 1, temperature: 22, current_temperature: 20,
  }, {area_id: 'living'});
  add('climate.kitchen_pump', 'heat_cool', {
    ...limits, friendly_name: 'Kitchen heat pump', hvac_modes: ['off', 'heat_cool'],
    supported_features: 2, target_temp_low: 19, target_temp_high: 24,
  }, {area_id: 'kitchen'});
}
if (params.has('covers')) {
  areas.bedroom = { area_id: 'bedroom', name: 'Bedroom' };
  add('cover.living_screen', 'open', { friendly_name: 'Living room Screen', device_class: 'shade', supported_features: 15, current_position: 100 }, { area_id: 'living' });
  add('cover.kitchen_blind', 'open', { friendly_name: 'Kitchen Blind', device_class: 'blind', supported_features: 15, current_position: 40 }, { area_id: 'kitchen' });
  add('cover.bedroom_shutter', 'closed', { friendly_name: 'Bedroom Shutter', device_class: 'shutter', supported_features: 11 }, { area_id: 'bedroom' });
  add('cover.garage_door', 'closed', { friendly_name: 'Garage Door', device_class: 'garage', supported_features: 3 }, { area_id: 'garage' });
}

// Local wall-clock times, so the fixture reads the same in every time zone.
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const calendarEvents = {};
if (params.has('calendar')) {
  add('calendar.family', 'off', { friendly_name: 'Family' });
  add('calendar.work', 'off', { friendly_name: 'Work' });
  calendarEvents['calendar.family'] = [
    { summary: 'Swimming lesson', start: `${day(0)}T17:30:00`, end: `${day(0)}T18:15:00`, location: 'Sports centre' },
    { summary: 'Library books due', start: day(1), end: day(2) },
    { summary: 'Weekend at the coast', start: day(3), end: day(6) },
  ];
  calendarEvents['calendar.work'] = [
    { summary: 'Team breakfast', start: `${day(0)}T08:30:00`, end: `${day(0)}T09:30:00` },
    { summary: 'Planning', start: `${day(1)}T10:00:00`, end: `${day(1)}T11:00:00`, location: 'Room 2' },
    { summary: 'Demo with the design team and the whole support group', start: `${day(2)}T14:00:00`, end: `${day(2)}T15:00:00` },
  ];
}

if (params.has('waste')) {
  const picture = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44"><rect width="44" height="44" fill="#4a8a3a"/><path d="M22 10c10 6 10 18 0 24-10-6-10-18 0-24" fill="#fff"/></svg>');
  devices.waste = { id: 'waste', name: '1 Example Street' };
  const waste = (id, name, state, attributes = {}) => add('sensor.' + id, state, { friendly_name: '1 Example Street ' + name, icon: 'mdi:trash-can', ...attributes }, { platform: 'recycle_app', device_id: 'waste' });
  waste('paper', 'Paper', day(9), { device_class: 'date' });
  waste('organic', 'Organic', day(0), { device_class: 'date', entity_picture: picture });
  waste('residual', 'Residual waste', day(1), { device_class: 'date' });
  waste('textile', 'Textile', 'unknown', { device_class: 'date' });
  waste('garden', 'Garden waste and Christmas trees', day(23), { device_class: 'date', entity_picture: 'data:image/png;base64,AAAA' });
  waste('collection_today', 'Collection today', 'Organic');
  add('calendar.waste', 'off', { friendly_name: '1 Example Street' }, { platform: 'recycle_app', device_id: 'waste' });
}

if (params.get('extra') === '1') {
  const carRows = [
    ['sensor', 'batterie', 'battery', '64', { unit_of_measurement: '%' }],
    ['sensor', 'reichweite', 'autonomy', '212', { unit_of_measurement: 'km' }],
    ['binary_sensor', 'ladt', 'battery_charging', 'off'],
    ['binary_sensor', 'eingesteckt', 'battery_plugged', 'on'],
    ['binary_sensor', 'ladelimit', 'battery_charging_limit', 'on'],
    ['sensor', 'laderate', 'battery_charging_rate', '11.04999', { unit_of_measurement: 'km/h' }],
    ['sensor', 'ladeende', 'battery_charging_end', new Date(Date.now() + 86400000).toISOString()],
    ['binary_sensor', 'turen', 'doors', 'off'],
    ['binary_sensor', 'vorklimatisierung', 'preconditioning', 'off'],
    ['binary_sensor', 'fahrt', 'moving', 'off'], ['binary_sensor', 'motor', 'engine', 'off'],
    ['sensor', 'temperatur', 'temperature', '7', { unit_of_measurement: '°C' }],
    ['device_tracker', 'fahrzeug', 'vehicle', 'home'],
    ['button', 'verriegeln', 'doors_lock', 'unknown'], ['button', 'entriegeln', 'doors_unlock', 'unknown'],
    ['button', 'klima_start', 'preconditioning_start', 'unknown'], ['button', 'klima_stopp', 'preconditioning_stop', 'unknown'],
    ['button', 'laden_start', 'charge_start', 'unknown'], ['button', 'laden_stopp', 'charge_stop', 'unknown'],
    ['button', 'limit_an', 'charge_limit_on', 'unknown'], ['button', 'limit_aus', 'charge_limit_off', 'unknown'],
  ];
  const cars = [['vr3', 'car1', 'e-208', '15'], ['vr4', 'car2', 'Family car', '72']];
  if (params.get('carOrder') === 'selected-first') cars.reverse();
  for (const [vin, device, name, battery] of cars) {
    devices[device] = { id: device, name_by_user: name, area_id: device === 'car1' ? 'garage' : 'kitchen' };
    for (const [domain, suffix, translation_key, state, attrs] of carRows) add(`${domain}.${vin}_${suffix}`, suffix === 'batterie' ? battery : state, suffix === 'fahrzeug' ? { entity_picture: `/local/stellantis_vehicles/${vin}.png` } : attrs, { platform: 'stellantis_vehicles', device_id: device, translation_key });
  }
  devices.cam = { id: 'cam', name: 'Garden camera', area_id: 'living' };
  const cameraRows = [
    ['camera.garden_hd_stream', 'idle', { access_token: 'fixture' }],
    ['camera.garden_sd_stream', 'idle', { access_token: 'fixture' }],
    ['switch.garden_privacy', params.get('privacy') === '1' ? 'on' : 'off'],
    ...['up', 'down', 'left', 'right'].map(d => [`button.garden_move_${d}`, 'unknown']),
    ['select.garden_move_to_preset', 'Gate', { options: ['Gate', 'Shed'] }],
    ...[['motion', 'normal'], ['person', 'high'], ['pet', 'low']].map(([d, s]) => [`select.garden_${d}_detection`, s, { options: ['high', 'normal', 'low', 'off'] }]),
    ['binary_sensor.garden_person_detection', 'off', { device_class: 'occupancy' }],
    ['binary_sensor.garden_motion', 'off', { device_class: 'motion' }],
    ['light.garden_floodlight_timed', 'off'], ['media_player.garden_speaker', 'idle'],
  ];
  for (const [id, state, attrs] of cameraRows) add(id, state, attrs, { platform: 'tapo_control', device_id: 'cam' });
  if(params.has('multiCamera')){devices.driveway={id:'driveway',name:'Driveway camera',area_id:'garage'};for(const [id,state,attrs] of cameraRows)add(id.replace('garden','driveway'),state,attrs,{platform:'tapo_control',device_id:'driveway'});}
}
const energyPrefs = { energy_sources: [
  {type:'grid',stat_energy_from:'sensor.grid_import',stat_energy_to:'sensor.grid_export',stat_rate:'sensor.grid_power'},
  {type:'solar',stat_energy_from:'sensor.solar_energy'},
  {type:'battery',stat_energy_from:'sensor.battery_out',stat_energy_to:'sensor.battery_in',stat_soc:'sensor.battery_soc'},
], device_consumption:[{stat_consumption:'sensor.ev_energy',name:'EV charger'}] };
if (params.has('energy')) {
  for(const [id,state,unit] of [['sensor.grid_power','-200','W'],['sensor.solar_power','1.2','kW'],['sensor.battery_power','-500','W'],['sensor.battery_soc','64','%'],['sensor.wallbox_power','0','W']]) add(id,state,{unit_of_measurement:unit});
}
if(params.has('wallbox')){
  const old=new Date(Date.now()-15*3600000).toISOString();
  for(const [id,e] of Object.entries(states))if(/\.vr[34]_/.test(id))e.last_updated=old;
  states['sensor.vr3_batterie'].state='47';states['sensor.vr3_reichweite'].state='204';states['sensor.vr3_laderate'].state='64';
  states['binary_sensor.vr3_ladt'].state='on';states['binary_sensor.vr4_ladt'].state='off';
  states['binary_sensor.vr4_eingesteckt'].state='off';
  states['sensor.wallbox_power'].state='10200';states['sensor.grid_power'].state='10200';states['sensor.solar_power'].state='0';states['sensor.battery_power'].state='0';
}
const statisticRequests = [];
let rejectStats = false;
const calls = [];
let rejectNext = false;
let failCalendars = [];
const card = document.createElement('flatwhite-home-card');
const config = params.get('extra') === '1' ? { lights_grouping: 'room' } : {};
if (params.has('energy')) config.energy = {flow:{solar:'sensor.solar_power',battery:'sensor.battery_power',charger:'sensor.wallbox_power'}};
if (params.has('device')) config.car = { device: params.get('device') };
const hass = {
  states, entities, devices, areas, floors: {}, user: { name: 'Sam' }, locale: { language: params.get('lang') || 'en-IE' }, themes: { darkMode: params.has('dark') }, connection: { connected: true },
  async callWS(request) {
    if(request.type==='energy/get_prefs') return params.has('energy') ? energyPrefs : {};
    if(request.type==='recorder/statistics_during_period') {
      statisticRequests.push(request);
      if(rejectStats)throw new Error('Simulated statistics failure');
      const rates={'sensor.grid_import':.2,'sensor.grid_export':.1,'sensor.solar_energy':.6,'sensor.battery_out':.1,'sensor.battery_in':.2,'sensor.ev_energy':.1};
      const from=+new Date(request.start_time),to=+new Date(request.end_time),hour=request.period==='day'?86400000:3600000;
      return Object.fromEntries(request.statistic_ids.map(id=>[id,Array.from({length:Math.max(0,Math.ceil((to-from)/hour))},(_,i)=>({start:from+i*hour,change:(rates[id]||0)*(hour/3600000)})).filter(p=>params.has('today') ? p.start<Date.now()-3600000 : new Date(p.start).setHours(0,0,0,0)<new Date().setHours(0,0,0,0))]));
    }
    return {};
  },
  async callService(domain, service, data, target, notifyOnError, returnResponse) {
    calls.push({ domain, service, data });
    if (service === 'get_events') {
      if (!returnResponse) throw new Error('get_events needs returnResponse');
      if (failCalendars.includes(data.entity_id)) throw new Error('Simulated calendar failure');
      return { response: { [data.entity_id]: { events: calendarEvents[data.entity_id] } } };
    }
    if (rejectNext) { rejectNext = false; throw new Error('Simulated service failure'); }
    // This fake HA acknowledges later, so the real UI must show and clear its pending state.
    setTimeout(() => {
      for (const id of Array.isArray(data.entity_id) ? data.entity_id : [data.entity_id]) {
        if (!states[id]) continue;
        if (domain === 'button') {
          const m = /button\.(vr[34])_(.+)/.exec(id);
          const effect = { entriegeln: ['turen', 'on'], verriegeln: ['turen', 'off'], klima_start: ['vorklimatisierung', 'on'], klima_stopp: ['vorklimatisierung', 'off'], laden_start: ['ladt', 'on'], laden_stopp: ['ladt', 'off'], limit_an: ['ladelimit', 'on'], limit_aus: ['ladelimit', 'off'] }[m?.[2]];
          if (effect) patch(`binary_sensor.${m[1]}_${effect[0]}`, effect[1]);
        } else if (domain === 'climate' && service === 'set_temperature') {
          const {entity_id, ...targets} = data;
          states[id] = {...states[id], attributes: {...states[id].attributes, ...targets}};
          publish();
        } else if (domain === 'cover') moveCover(id, service, data.position);
        else if (domain === 'climate' && service === 'set_hvac_mode') patch(id, data.hvac_mode);
        else if (domain === 'select') patch(id, data.option);
        else if (service === 'turn_on' || service === 'turn_off') patch(id, service === 'turn_on' ? 'on' : 'off');
      }
    }, 350);
  },
};
const motors = {};
function moveCover(id, service, position) {
  clearInterval(motors[id]);
  const set = (state, current_position) => { states[id] = { ...states[id], state, attributes: { ...states[id].attributes, ...(current_position === undefined ? {} : { current_position }) } }; publish(); };
  let at = states[id].attributes.current_position;
  if (service === 'stop_cover') return set(at === 0 ? 'closed' : 'open', at);
  const to = service === 'open_cover' ? 100 : service === 'close_cover' ? 0 : position;
  const opening = at === undefined ? to === 100 : to > at;
  const steps = at === undefined;
  let left = 6;
  set(opening ? 'opening' : 'closing', at);
  motors[id] = setInterval(() => {
    if (steps ? --left === 0 : at === to) { clearInterval(motors[id]); return set(to === 0 ? 'closed' : 'open', at); }
    if (!steps) { at += Math.sign(to - at) * Math.min(10, Math.abs(to - at)); set(opening ? 'opening' : 'closing', at); }
  }, 150);
}
function publish() { card.hass = { ...hass, states: { ...states } }; }
function patch(id, state) { states[id] = { ...states[id], state }; publish(); }
card.setConfig(config);
document.body.append(card);
publish();
window.harness = { card, calls, calendarEvents, failCalendars(ids) { failCalendars = ids; }, states, config, statisticRequests, reassignArea(id, area_id) { entities[id]={...entities[id],area_id};hass.entities={...entities};publish(); }, failStatistics(value) { rejectStats = value; }, patch, configure(next) { card.setConfig(next); publish(); }, rejectNext() { rejectNext = true; }, clearCalls() { calls.length = 0; } };
const churn = Number(params.get('churn')) || 0;
if (churn) setInterval(() => { const i = Math.floor(Math.random() * 40); patch(`sensor.unrelated_${i}`, String(Number(states[`sensor.unrelated_${i}`].state) + 1)); }, 1000 / churn);
let frames = [];
function frame(t) { frames.push(t); requestAnimationFrame(frame); }
requestAnimationFrame(frame);
window.harness.frames = () => frames.slice();
window.harness.resetFrames = () => { frames = []; };
window.harness.ready = true;
