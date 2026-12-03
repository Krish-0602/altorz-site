/* Altorz FieldOps - front end. Talks to the Apps Script backend set in config.js */
var S = { pin: '', role: '', practice: null, day: null, admin: null, filter: 'all', map: null, layer: null, toastTimer: null, staffId: '' };

var TABS = {
  staff:   [['my', 'My day']],
  manager: [['my', 'My day'], ['today', 'Today'], ['comp', 'Compliance'], ['docs', 'Documents']],
  owner:   [['today', 'Today'], ['comp', 'Compliance'], ['docs', 'Documents'], ['admin', 'Admin']]
};
var PANELS = { my: 'pMy', today: 'pToday', comp: 'pComp', docs: 'pDocs', admin: 'pAdmin' };

/* ---------- basics ---------- */
function $(id) { return document.getElementById(id); }
function store(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function toast(text, kind, stay) {
  var t = $('toast');
  t.textContent = text; t.className = text ? (kind || 'info') : '';
  clearTimeout(S.toastTimer);
  if (text && !stay) S.toastTimer = setTimeout(function () { t.className = ''; }, 6000);
}
function busy(b) { var bs = document.querySelectorAll('main button'); for (var i = 0; i < bs.length; i++) bs[i].disabled = b; }
function fail(e) { busy(false); toast((e && e.message) ? e.message : String(e), 'bad', true); }

function api(action, args) {
  if (!window.FIELDOPS_API || window.FIELDOPS_API.indexOf('/exec') < 0) {
    return Promise.reject(new Error('The app is not connected yet. Add the backend URL in config.js.'));
  }
  return fetch(window.FIELDOPS_API, {
    method: 'POST',
    body: JSON.stringify({ action: action, pin: S.pin, args: args || [] })
  }).then(function (r) { return r.json(); }).then(function (j) {
    if (!j.ok) throw new Error(j.error);
    return j.data;
  }).catch(function (e) {
    if (e instanceof TypeError) throw new Error('Could not reach the server. Check your internet connection.');
    throw e;
  });
}

function fillSelect(sel, items, val, text, first) {
  var keep = sel.value;
  sel.innerHTML = '';
  if (first) { var f = document.createElement('option'); f.value = ''; f.textContent = first; sel.appendChild(f); }
  items.forEach(function (it) { var o = document.createElement('option'); o.value = val(it); o.textContent = text(it); sel.appendChild(o); });
  if (keep && Array.prototype.some.call(sel.options, function (o) { return o.value === keep; })) sel.value = keep;
}
function cell(tr, text, cls) { var td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; tr.appendChild(td); return td; }
function emptyRow(tb, text, cols) { var tr = document.createElement('tr'); cell(tr, text).colSpan = cols; tb.appendChild(tr); }
function btn(text, cls, onclick) { var b = document.createElement('button'); b.className = cls; b.textContent = text; b.onclick = onclick; return b; }
function tiles(box, list) {
  box.innerHTML = '';
  list.forEach(function (x) {
    var d = document.createElement('div'); d.className = 'tile ' + (x[2] || '');
    var n = document.createElement('div'); n.className = 'n'; n.textContent = x[0];
    var l = document.createElement('div'); l.className = 'l'; l.textContent = x[1];
    d.appendChild(n); d.appendChild(l); box.appendChild(d);
  });
}
function todayKey() {
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function uniq(list) { var s = {}; return list.filter(function (x) { if (s[x]) return false; s[x] = true; return true; }); }

/* ---------- login and tabs ---------- */
function login(savedPin) {
  var pin = savedPin || $('pin').value.trim();
  if (!pin) return;
  S.pin = pin; busy(true); toast('Logging in...', 'info', true);
  api('login').then(function (r) {
    busy(false); toast('');
    store('fo_pin', pin);
    S.role = r.role;
    $('firm').textContent = (r.firm || 'Demo firm') + ' · fictional data';
    $('who').textContent = r.role === 'owner' ? 'Owner' : r.staff.name + ' · ' + (r.role === 'manager' ? 'Manager' : 'Staff');
    $('vLogin').style.display = 'none'; $('vApp').style.display = 'block'; $('logoutBtn').style.display = 'inline-block';
    if (r.staff) renderStaff(r);
    buildTabs();
  }).catch(function (e) {
    S.pin = ''; store('fo_pin', null);
    $('vApp').style.display = 'none'; $('vLogin').style.display = 'block'; $('logoutBtn').style.display = 'none';
    fail(e);
  });
}
function logout() {
  S.pin = ''; S.role = ''; store('fo_pin', null); $('pin').value = ''; $('who').textContent = '';
  $('vApp').style.display = 'none'; $('vLogin').style.display = 'block'; $('logoutBtn').style.display = 'none';
  toast('');
}
function buildTabs() {
  var nav = $('tabs'); nav.innerHTML = '';
  var list = TABS[S.role] || TABS.staff;
  nav.style.display = list.length > 1 ? 'flex' : 'none';
  list.forEach(function (t) {
    var b = btn(t[1], 'tab', function () { tab(t[0]); });
    b.id = 'tab_' + t[0]; nav.appendChild(b);
  });
  if ($('day').value === '') $('day').value = todayKey();
  tab(list[0][0]);
}
function tab(name) {
  Object.keys(PANELS).forEach(function (k) {
    $(PANELS[k]).style.display = k === name ? 'block' : 'none';
    var b = $('tab_' + k); if (b) b.classList.toggle('on', k === name);
  });
  if (name === 'today') loadDay();
  else if (name === 'comp' || name === 'docs') loadPractice();
  else if (name === 'admin') loadAdmin();
  else if (name === 'my' && S.staffId) refreshStaff().catch(fail);
}

/* ---------- My day (staff + manager) ---------- */
function renderStaff(r) {
  S.staffId = r.staff.id;
  $('hello').textContent = 'Hi ' + r.staff.name.split(' ')[0] + ' (' + r.staff.role + ')';
  var label = function (c) { return (c.mine ? '★ ' : '') + c.name + ' - ' + c.area; };
  fillSelect($('client'), r.clients, function (c) { return c.id; }, label);
  fillSelect($('logClient'), r.clients, function (c) { return c.id; }, label);
  fillSelect($('task'), r.tasks, function (t) { return t; }, function (t) { return t; });
  if (r.open) {
    $('inBox').style.display = 'none'; $('outBox').style.display = 'block';
    $('openTxt').textContent = 'You are at ' + r.open.clientName + ' since ' + r.open.time + '.';
    $('logClient').value = r.open.clientId;
  } else {
    $('inBox').style.display = 'block'; $('outBox').style.display = 'none';
    $('selfie').value = '';
  }
  var consented = read('fo_consent_' + r.staff.id) === 'yes';
  $('consentCard').style.display = consented ? 'none' : 'block';
  $('visitCard').style.display = consented ? 'block' : 'none';
  renderLogs(r.today);
  if (consented) warmGps();
}
function acceptConsent() {
  store('fo_consent_' + S.staffId, 'yes');
  $('consentCard').style.display = 'none'; $('visitCard').style.display = 'block';
  warmGps();
}
function refreshStaff() { return api('home').then(renderStaff); }

function renderLogs(t) {
  var box = $('logs'); box.innerHTML = '';
  if (!t.items.length) { box.innerHTML = '<div class="small">No entries yet today.</div>'; return; }
  t.items.forEach(function (it) {
    var d = document.createElement('div'); d.className = 'log';
    var h = document.createElement('span'); h.className = 'hrs'; h.textContent = it.hours + ' h';
    var b = document.createElement('b'); b.textContent = it.client;
    d.appendChild(h); d.appendChild(b); d.appendChild(document.createElement('br'));
    d.appendChild(document.createTextNode(it.task + ': ' + it.desc));
    box.appendChild(d);
  });
  var tot = document.createElement('div'); tot.className = 'log';
  var th = document.createElement('span'); th.className = 'hrs'; th.textContent = t.total + ' h';
  var tb = document.createElement('b'); tb.textContent = 'Total today';
  tot.appendChild(th); tot.appendChild(tb); box.appendChild(tot);
}

function warmGps() {
  if (navigator.geolocation) navigator.geolocation.getCurrentPosition(function () {}, function () {}, { enableHighAccuracy: true, timeout: 10000 });
}
function getPos(tries) {
  return new Promise(function (resolve, reject) {
    if (!navigator.geolocation) return reject(new Error('This browser cannot share location'));
    navigator.geolocation.getCurrentPosition(resolve, function (err) {
      if (tries > 1) setTimeout(function () { getPos(tries - 1).then(resolve, reject); }, 1000);
      else reject(err);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}
function readPhoto() {
  return new Promise(function (resolve) {
    var f = $('selfie').files[0];
    if (!f) return resolve('');
    var url = URL.createObjectURL(f), img = new Image();
    img.onload = function () {
      var s = Math.min(1, 640 / Math.max(img.width, img.height));
      var cv = document.createElement('canvas');
      cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      resolve(cv.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = function () { resolve(''); };
    img.src = url;
  });
}
function checkIn() {
  if (!$('selfie').files[0]) { toast('Please take a selfie first.', 'bad'); return; }
  busy(true); toast('Getting your location...', 'info', true);
  getPos(3).then(function (p) {
    toast('Saving your check-in...', 'info', true);
    return readPhoto().then(function (photo) {
      return api('checkIn', [$('client').value, p.coords.latitude, p.coords.longitude, p.coords.accuracy, photo]);
    });
  }, function (e) {
    throw new Error('Location blocked: ' + e.message + '. Allow location for this app and try again.');
  }).then(function (r) {
    busy(false);
    var ok = r.within === 'Yes';
    var t = (ok ? 'Checked in at ' : 'Checked in, but FLAGGED: ') + r.clientName + ' at ' + r.time + '.';
    if (r.dist !== '') t += ' You are ' + r.dist + ' m from the client office (limit ' + r.radius + ' m).';
    if (r.flags) t += ' Note: ' + r.flags + '.';
    toast(t, ok ? 'good' : 'bad', true);
    return refreshStaff();
  }).catch(fail);
}
function checkOut() {
  busy(true); toast('Checking out...', 'info', true);
  api('checkOut').then(function (r) {
    busy(false);
    toast('Checked out from ' + r.clientName + ' at ' + r.time + '. Time on site: ' + r.hours + ' hours.', 'good', true);
    return refreshStaff();
  }).catch(fail);
}
function saveLog() {
  busy(true); toast('Saving entry...', 'info', true);
  api('logWork', [$('logClient').value, $('task').value, $('desc').value, $('hours').value]).then(function (t) {
    busy(false); $('desc').value = ''; $('hours').value = '';
    renderLogs(t); toast('Entry saved.', 'good');
  }).catch(fail);
}

/* ---------- Today (owner + manager) ---------- */
function loadDay() {
  toast('Loading...', 'info', true);
  api('ownerDay', [$('day').value]).then(function (r) { toast(''); renderDay(r); }).catch(fail);
}
function renderDay(r) {
  S.day = r;
  var flagged = r.visits.filter(function (v) { return v.within !== 'Yes'; }).length;
  var onSite = r.visits.reduce(function (s, v) { return s + (v.hours === '' ? 0 : v.hours); }, 0);
  var logged = r.work.reduce(function (s, w) { return s + w.hours; }, 0);
  tiles($('dayTiles'), [
    [(r.staffTotal - r.notIn.length) + ' / ' + r.staffTotal, 'Staff checked in'],
    [r.visits.length, 'Visits'],
    [flagged, 'Flagged check-ins', flagged ? 'red' : ''],
    [Math.round(onSite * 100) / 100, 'Hours on site'],
    [Math.round(logged * 100) / 100, 'Hours logged']
  ]);

  var tb = $('visits'); tb.innerHTML = '';
  if (!r.visits.length) emptyRow(tb, 'No visits on this day.', 9);
  r.visits.forEach(function (v) {
    var tr = document.createElement('tr'); tr.className = 'click';
    cell(tr, v.staff); cell(tr, v.client); cell(tr, v.inTime); cell(tr, v.outTime || 'On site');
    cell(tr, v.hours === '' ? '' : v.hours);
    cell(tr, v.dist === '' ? '' : (v.dist >= 1000 ? (v.dist / 1000).toFixed(1) + ' km' : v.dist + ' m'));
    cell(tr, v.within === 'Yes' ? 'OK' : 'Flagged: ' + v.flags, v.within === 'Yes' ? 'ok' : 'flag');
    cell(tr, v.workCount ? v.workCount + (v.workCount === 1 ? ' entry, ' : ' entries, ') + v.workHours + ' h' : 'None');
    var td = cell(tr, '');
    if (v.selfie) {
      var a = document.createElement('a'); a.href = v.selfie; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'View';
      a.onclick = function (e) { e.stopPropagation(); };
      td.appendChild(a);
    }
    tr.onclick = function () {
      $('wStaff').value = v.staff; $('wClient').value = v.client; renderWork();
      $('workCard').scrollIntoView({ behavior: 'smooth' });
    };
    tb.appendChild(tr);
  });

  fillSelect($('wStaff'), uniq(r.work.map(function (w) { return w.staff; })).sort(), function (x) { return x; }, function (x) { return x; }, 'All staff');
  fillSelect($('wClient'), uniq(r.work.map(function (w) { return w.client; })).sort(), function (x) { return x; }, function (x) { return x; }, 'All clients');
  renderWork();
  $('notIn').textContent = r.notIn.length ? 'Not checked in: ' + r.notIn.join(', ') : 'Everyone checked in.';
  drawMap(r);
}
function renderWork() {
  if (!S.day) return;
  var st = $('wStaff').value, cl = $('wClient').value;
  var list = S.day.work.filter(function (w) { return (!st || w.staff === st) && (!cl || w.client === cl); });
  var tb = $('work'); tb.innerHTML = '';
  if (!list.length) { emptyRow(tb, 'No work logged for this selection.', 5); return; }
  var total = 0;
  list.forEach(function (w) {
    var tr = document.createElement('tr');
    cell(tr, w.staff); cell(tr, w.client); cell(tr, w.task); cell(tr, w.desc); cell(tr, w.hours);
    total += w.hours; tb.appendChild(tr);
  });
  var trt = document.createElement('tr');
  cell(trt, 'Total').colSpan = 4; cell(trt, Math.round(total * 100) / 100);
  trt.style.fontWeight = 'bold'; tb.appendChild(trt);
}
function drawMap(r) {
  if (typeof L === 'undefined') { $('map').textContent = 'Map could not load.'; return; }
  if (!S.map) {
    S.map = L.map('map');
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(S.map);
  }
  if (S.layer) S.layer.remove();
  S.layer = L.layerGroup().addTo(S.map);
  var pts = [];
  r.clients.forEach(function (c) {
    L.circleMarker([c.lat, c.lng], { radius: 6, color: '#888', fillColor: '#888', fillOpacity: .7 })
      .bindPopup(document.createTextNode(c.name + ' (' + c.area + ')')).addTo(S.layer);
    pts.push([c.lat, c.lng]);
  });
  r.visits.forEach(function (v) {
    if (!v.lat || !v.lng) return;
    var ok = v.within === 'Yes';
    L.circleMarker([v.lat, v.lng], { radius: 9, color: ok ? '#2E7D32' : '#C62828', fillColor: ok ? '#66BB6A' : '#EF5350', fillOpacity: .9 })
      .bindPopup(document.createTextNode(v.staff + ' at ' + v.client + ', ' + v.inTime + (ok ? '' : ' (flagged)'))).addTo(S.layer);
    pts.push([v.lat, v.lng]);
  });
  if (pts.length) S.map.fitBounds(pts, { padding: [30, 30] }); else S.map.setView([19.07, 72.88], 11);
  setTimeout(function () { S.map.invalidateSize(); }, 200);
}

/* ---------- Compliance and Documents (owner + manager) ---------- */
function loadPractice() {
  toast('Loading...', 'info', true);
  api('practiceData').then(function (r) { toast(''); renderPractice(r); }).catch(fail);
}
function practiceAction(action, args, okText) {
  busy(true); toast('Saving...', 'info', true);
  api(action, args).then(function (r) { busy(false); renderPractice(r); toast(okText, 'good'); }).catch(fail);
}
function renderPractice(r) {
  S.practice = r;
  tiles($('compTiles'), [
    [r.overdue, 'Overdue', r.overdue ? 'red' : ''],
    [r.due7, 'Due in next 7 days', r.due7 ? 'amber' : ''],
    [r.comp.length, 'Total pending'],
    [r.docs.length, 'Documents pending']
  ]);
  renderComp(); renderDocs();
  fillSelect($('nClient'), r.clients, function (c) { return c.id; }, function (c) { return c.name; });
}
function setFilter(f) {
  S.filter = f;
  $('fAll').classList.toggle('on', f === 'all');
  $('fOver').classList.toggle('on', f === 'over');
  $('fWeek').classList.toggle('on', f === 'week');
  renderComp();
}
function renderComp() {
  var tb = $('comp'); tb.innerHTML = '';
  var list = S.practice.comp.filter(function (c) {
    if (S.filter === 'over') return c.days !== '' && c.days < 0;
    if (S.filter === 'week') return c.days !== '' && c.days >= 0 && c.days <= 7;
    return true;
  });
  if (!list.length) { emptyRow(tb, 'Nothing here.', 8); return; }
  list.forEach(function (c) {
    var tr = document.createElement('tr');
    if (c.days !== '' && c.days < 0) tr.className = 'red'; else if (c.days !== '' && c.days <= 7) tr.className = 'amber';
    cell(tr, c.client); cell(tr, c.comp); cell(tr, c.period); cell(tr, c.due);
    cell(tr, c.days === '' ? '' : (c.days < 0 ? (-c.days) + ' days overdue' : c.days + ' days'));
    cell(tr, c.staff); cell(tr, c.status);
    cell(tr, '').appendChild(btn('Mark filed', 'chip on', function () {
      practiceAction('markFiled', [c.row], c.comp + ' for ' + c.client + ' marked as filed.');
    }));
    tb.appendChild(tr);
  });
}
function renderDocs() {
  var box = $('docs'); box.innerHTML = '';
  if (!S.practice.docs.length) { box.innerHTML = '<div class="small">No documents pending.</div>'; return; }
  var groups = {};
  S.practice.docs.forEach(function (d) { (groups[d.client] = groups[d.client] || []).push(d); });
  Object.keys(groups).sort().forEach(function (name) {
    var g = groups[name];
    var wrap = document.createElement('div'); wrap.className = 'client';
    var head = document.createElement('div'); head.className = 'row'; head.style.justifyContent = 'space-between';
    var title = document.createElement('b'); title.textContent = name + ' (' + g.length + ' pending)';
    head.appendChild(title);
    head.appendChild(btn('Copy WhatsApp reminder', 'ghost sm', function () { copyReminder(name, g); }));
    wrap.appendChild(head);
    g.forEach(function (d) {
      var row = document.createElement('div'); row.className = 'doc';
      var txt = document.createElement('span');
      txt.textContent = d.doc + ' (' + d.period + ') · pending ' + d.pendingDays + ' days' + (d.remarks ? ' · ' + d.remarks : '');
      row.appendChild(txt);
      row.appendChild(btn('Received', 'chip on', function () {
        practiceAction('markReceived', [d.row], d.doc + ' from ' + name + ' marked as received.');
      }));
      wrap.appendChild(row);
    });
    box.appendChild(wrap);
  });
}
function copyReminder(name, g) {
  var lines = g.map(function (d, i) { return (i + 1) + '. ' + d.doc + ' (' + d.period + ')'; });
  var text = 'Dear ' + name + ',\n\nThis is a gentle reminder from ' + S.practice.firm + '. We are still awaiting the following documents:\n\n' +
    lines.join('\n') + '\n\nKindly share them at the earliest so we can complete your filings on time.\n\nThank you.';
  var done = function () { toast('Reminder for ' + name + ' copied. Paste it in WhatsApp.', 'good'); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { window.prompt('Copy this message:', text); });
  else window.prompt('Copy this message:', text);
}
function addDoc() {
  practiceAction('addDocRequest', [$('nClient').value, $('nDoc').value, $('nPeriod').value], 'Request added.');
  $('nDoc').value = ''; $('nPeriod').value = '';
}

/* ---------- Admin (owner only) ---------- */
function loadAdmin() {
  toast('Loading...', 'info', true);
  api('adminData').then(function (r) { toast(''); renderAdmin(r); }).catch(fail);
}
function adminAction(action, args, after) {
  busy(true); toast('Saving...', 'info', true);
  return api(action, args).then(function (r) {
    busy(false); renderAdmin(r);
    toast(r.message || 'Saved.', 'good', true);
    if (after) after();
  }).catch(fail);
}
function renderAdmin(r) {
  S.admin = r;
  var staffLabel = function (s) { return s.name + ' (' + s.role + ')'; };
  var active = r.staff.filter(function (s) { return s.active; });
  fillSelect($('aStaff'), active, function (s) { return s.id; }, staffLabel);
  fillSelect($('cStaff'), active, function (s) { return s.id; }, staffLabel);
  fillSelect($('cClient'), r.clients.filter(function (c) { return c.id !== 'C99'; }), function (c) { return c.id; }, function (c) { return c.name; });
  fillSelect($('cType'), r.complianceTypes, function (t) { return t; }, function (t) { return t; });
  $('onlyMine').checked = r.onlyMine;

  var tb = $('aClients'); tb.innerHTML = '';
  r.clients.forEach(function (c) {
    var tr = document.createElement('tr');
    cell(tr, c.id); cell(tr, c.name); cell(tr, c.area); cell(tr, c.staffName);
    cell(tr, c.hasLoc ? 'Saved' : 'Missing', c.hasLoc ? 'ok' : 'flag');
    cell(tr, '').appendChild(btn('Set location here', 'ghost sm', function () { setLocationHere(c); }));
    tb.appendChild(tr);
  });

  var sb = $('aStaffList'); sb.innerHTML = '';
  r.staff.forEach(function (s) {
    var tr = document.createElement('tr');
    cell(tr, s.id); cell(tr, s.name); cell(tr, s.role); cell(tr, s.access);
    cell(tr, s.pin, 'pinbox');
    cell(tr, s.active ? 'Active' : 'Inactive', s.active ? 'ok' : 'flag');
    cell(tr, '').appendChild(btn(s.active ? 'Deactivate' : 'Activate', 'ghost sm', function () {
      if (s.active && !window.confirm('Stop ' + s.name + ' from logging in?')) return;
      adminAction('setStaffActive', [s.id, !s.active]);
    }));
    sb.appendChild(tr);
  });
}
function useMyLocation() {
  toast('Getting your location...', 'info', true);
  getPos(3).then(function (p) {
    $('aLat').value = p.coords.latitude.toFixed(6); $('aLng').value = p.coords.longitude.toFixed(6);
    toast('Location filled in (accuracy about ' + Math.round(p.coords.accuracy) + ' m).', 'good');
  }).catch(function (e) { toast('Location blocked: ' + e.message, 'bad', true); });
}
function setLocationHere(c) {
  if (!window.confirm('Save your current location as the office of ' + c.name + '? Only do this while standing at their office.')) return;
  toast('Getting your location...', 'info', true);
  getPos(3).then(function (p) {
    return adminAction('setClientLocation', [c.id, p.coords.latitude, p.coords.longitude]);
  }).catch(function (e) { toast('Location blocked: ' + e.message, 'bad', true); });
}
function addClient() {
  var lat = $('aLat').value.trim(), lng = $('aLng').value.trim();
  if ((lat && !lng) || (!lat && lng)) { toast('Please fill both latitude and longitude, or leave both empty.', 'bad'); return; }
  adminAction('addClient', [$('aName').value, $('aType').value, $('aArea').value, $('aStaff').value, lat, lng], function () {
    ['aName', 'aArea', 'aLat', 'aLng'].forEach(function (id) { $(id).value = ''; });
  });
}
function addStaff() {
  adminAction('addStaff', [$('sName').value, $('sRole').value, $('sAccess').value], function () {
    $('sName').value = ''; $('sRole').value = '';
  });
}
function toggleOnlyMine() { adminAction('setOnlyMine', [$('onlyMine').checked]); }
function addCompliance() {
  adminAction('addCompliance', [$('cClient').value, $('cType').value, $('cPeriod').value, $('cDue').value, $('cStaff').value], function () {
    $('cPeriod').value = ''; $('cDue').value = '';
  });
}

/* ---------- start ---------- */
$('pin').addEventListener('keydown', function (e) { if (e.key === 'Enter') login(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
(function () { var p = read('fo_pin'); if (p) login(p); })();
