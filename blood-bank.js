/* ───────────────────────────────────────────────
   BLOOD BANK — shared constants
   ─────────────────────────────────────────────── */
const BB_GROUPS = ['A+','A-','B+','B-','O+','O-','AB+','AB-'];

// Blood group colors for visual distinction
const BB_COLORS = {
  'A+':  { bg:'#fef2f2', border:'#fca5a5', text:'#991b1b', badge:'#dc2626' },
  'A-':  { bg:'#fff0f3', border:'#fda4af', text:'#9f1239', badge:'#e11d48' },
  'B+':  { bg:'#eff6ff', border:'#93c5fd', text:'#1e40af', badge:'#2563eb' },
  'B-':  { bg:'#f0f9ff', border:'#7dd3fc', text:'#075985', badge:'#0284c7' },
  'O+':  { bg:'#f0fdf4', border:'#86efac', text:'#166534', badge:'#16a34a' },
  'O-':  { bg:'#ecfdf5', border:'#6ee7b7', text:'#065f46', badge:'#059669' },
  'AB+': { bg:'#faf5ff', border:'#c4b5fd', text:'#5b21b6', badge:'#7c3aed' },
  'AB-': { bg:'#fdf4ff', border:'#d8b4fe', text:'#6b21a8', badge:'#9333ea' },
};

function bbStockLevel(units) {
  if (units === 0)  return { label:'Not Available', cls:'danger',  icon:'fa-times-circle' };
  if (units <= 3)   return { label:'Critical',      cls:'warning', icon:'fa-exclamation-circle' };
  if (units <= 10)  return { label:'Low',           cls:'warning', icon:'fa-minus-circle' };
  return               { label:'Available',     cls:'success', icon:'fa-check-circle' };
}

// Returns blood bank entries ONLY for hospitals already in allHospitals (verified list)
// Stock data is stored per-hospId in localStorage under 'vcare_bb_stock'
function getAllBBEntries() {
  // allHospitals is defined in the Firebase module scope — access via window
  const hospitals = window._allHospitals || [];
  const stockMap  = JSON.parse(localStorage.getItem('vcare_bb_stock') || '{}');

  return hospitals
    .filter(h => !(h.hospitalName || h.name || '').toLowerCase().includes('sunflower'))
    .map(h => {
    const hid   = h.id;
    const saved = stockMap[hid];
    const city  = saved?.city || extractCity(h.address || '');
    // If hospital hasn't manually set stock yet, generate realistic demo units
    // using a deterministic seed from the hospId so values stay consistent
    const stock = saved?.stock || generateDemoStock(hid);
    const daysAgo = saved?.updatedAt ? null : deterministicDaysAgo(hid);
    return {
      hospId:    hid,
      hospName:  h.hospitalName || h.name || 'Hospital',
      city,
      contact:   saved?.contact || h.contact || '',
      stock,
      updatedAt: saved?.updatedAt || daysAgo,
    };
  });
}

// Deterministic pseudo-random number from a string seed (no Math.random)
function strHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) { h = (Math.imul(31, h) + str.charCodeAt(i)) | 0; }
  return Math.abs(h);
}

function generateDemoStock(hospId) {
  const stock = {};
  BB_GROUPS.forEach((g, i) => {
    const seed  = strHash(hospId + g + i);
    // Most groups have 5-25 units; rare groups (A-, B-, AB-, O-) tend to be lower
    const isRare = g.includes('-');
    const max   = isRare ? 12 : 28;
    const min   = isRare ? 0  : 4;
    // ~15% chance of 0 for rare types, ~5% for common
    const zeroChance = isRare ? 0.18 : 0.06;
    const roll  = (seed % 1000) / 1000;
    stock[g]    = roll < zeroChance ? 0 : min + (seed % (max - min + 1));
  });
  return stock;
}

function deterministicDaysAgo(hospId) {
  const seed = strHash(hospId + 'date');
  const msAgo = (seed % (72 * 60)) * 60 * 1000; // up to 72 hours ago
  return new Date(Date.now() - msAgo).toISOString();
}

function extractCity(address) {
  // Addresses look like "40, Sassoon Road, Pune - 411001"
  // Try to grab the last word-group before a dash+PIN or before end
  const clean = address.replace(/[-–]\s*\d{6}.*$/, '').trim();
  const parts  = clean.split(',').map(s => s.trim()).filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 1] : parts[0] || '';
}

function saveAllBBEntries(entries) {
  const stockMap = {};
  entries.forEach(e => {
    stockMap[e.hospId] = { stock: e.stock, city: e.city, contact: e.contact, updatedAt: e.updatedAt };
  });
  localStorage.setItem('vcare_bb_stock', JSON.stringify(stockMap));
}

/* ───────────────────────────────────────────────
   HOSPITAL SIDE — Blood Bank Management
   ─────────────────────────────────────────────── */
const DEMO_BLOOD_REQUESTS = [
  {
    group: 'O+',
    units: 2,
    city: 'Delhi',
    purpose: 'Urgent surgery — patient undergoing emergency appendectomy',
    phone: '+91-98101-23456',
    targetHospId: '',
    createdAt: new Date(Date.now() - 18 * 60 * 1000).toISOString(),
    fulfilled: false,
    _isDemo: true
  },
  {
    group: 'B+',
    units: 3,
    city: 'Pune',
    purpose: 'Post-delivery transfusion required — maternity ward',
    phone: '+91-90223-78901',
    targetHospId: '',
    createdAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
    fulfilled: false,
    _isDemo: true
  },
  {
    group: 'AB-',
    units: 1,
    city: 'Mumbai',
    purpose: 'Rare blood type needed for oncology patient undergoing chemotherapy',
    phone: '+91-91234-56789',
    targetHospId: '',
    createdAt: new Date(Date.now() - 2.5 * 60 * 60 * 1000).toISOString(),
    fulfilled: false,
    _isDemo: true
  },
  {
    group: 'A+',
    units: 4,
    city: 'Delhi',
    purpose: 'Cardiac surgery — CABG procedure scheduled tomorrow morning',
    phone: '+91-87654-32109',
    targetHospId: '',
    createdAt: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
    fulfilled: false,
    _isDemo: true
  },
  {
    group: 'O-',
    units: 2,
    city: 'Gurugram',
    purpose: 'Road accident victim — trauma ICU admission',
    phone: '+91-99887-76543',
    targetHospId: '',
    createdAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
    fulfilled: true,
    _isDemo: true
  },
  {
    group: 'B-',
    units: 2,
    city: 'Delhi',
    purpose: 'Thalassemia patient — routine monthly transfusion',
    phone: '+91-93456-78901',
    targetHospId: '',
    createdAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    fulfilled: false,
    _isDemo: true
  },
  {
    group: 'A-',
    units: 1,
    city: 'New Delhi',
    purpose: 'Premature newborn — NICU transfusion required',
    phone: '+91-82345-67890',
    targetHospId: '',
    createdAt: new Date(Date.now() - 55 * 60 * 1000).toISOString(),
    fulfilled: false,
    _isDemo: true
  },
  {
    group: 'AB+',
    units: 5,
    city: 'Delhi',
    purpose: 'Kidney transplant recipient — pre-operative preparation',
    phone: '+91-77654-43210',
    targetHospId: '',
    createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
    fulfilled: false,
    _isDemo: true
  },
  {
    group: 'O+',
    units: 3,
    city: 'Gurugram',
    purpose: 'Severe anaemia — patient admitted to medicine ward',
    phone: '+91-96321-09876',
    targetHospId: '',
    createdAt: new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString(),
    fulfilled: true,
    _isDemo: true
  },
  {
    group: 'B+',
    units: 2,
    city: 'Delhi',
    purpose: 'Hip replacement surgery — intra-operative blood reserve needed',
    phone: '+91-85432-10987',
    targetHospId: '',
    createdAt: new Date(Date.now() - 90 * 60 * 1000).toISOString(),
    fulfilled: false,
    _isDemo: true
  },
];

function seedDemoBloodRequests() {
  const existing = JSON.parse(localStorage.getItem('vcare_blood_requests') || '[]');
  const demoCount = existing.filter(r => r._isDemo).length;
  // Re-seed if no demos yet, or if old seed had fewer demos than current list
  if (demoCount >= DEMO_BLOOD_REQUESTS.length) return;
  const nonDemo = existing.filter(r => !r._isDemo);
  const merged = [...DEMO_BLOOD_REQUESTS, ...nonDemo];
  localStorage.setItem('vcare_blood_requests', JSON.stringify(merged));
}

function initHospBloodBank() {
  seedDemoBloodRequests();
  renderHospBloodGrid();
  loadBloodRequests();
}

function getCurrentHospEntry() {
  const hUser = window._CU;
  const hospId = hUser?.uid || 'h_my';
  // Find this hospital in the verified list
  const hospitals = window._allHospitals || [];
  const h = hospitals.find(x => x.id === hospId);
  const hospName = h?.hospitalName || h?.name || 'My Hospital';

  const stockMap = JSON.parse(localStorage.getItem('vcare_bb_stock') || '{}');
  const saved = stockMap[hospId];
  return {
    hospId,
    hospName,
    city:      saved?.city      || extractCity(h?.address || ''),
    contact:   saved?.contact   || h?.contact || '',
    stock:     saved?.stock     || Object.fromEntries(BB_GROUPS.map(g => [g, 0])),
    updatedAt: saved?.updatedAt || null,
  };
}

function renderHospBloodGrid() {
  const entry = getCurrentHospEntry();
  const grid = document.getElementById('hbb-stock-grid');
  if (!grid) return;

  if (entry.updatedAt) {
    const d = new Date(entry.updatedAt);
    document.getElementById('hbb-last-updated').textContent =
      d.toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' });
  }

  grid.innerHTML = BB_GROUPS.map(g => {
    const units = entry.stock[g] || 0;
    const level = bbStockLevel(units);
    const c = BB_COLORS[g];
    return `
    <div style="background:${c.bg};border:1.5px solid ${c.border};border-radius:14px;padding:16px;text-align:center">
      <div style="font-size:1.6rem;font-weight:800;color:${c.badge};line-height:1">${g}</div>
      <div style="font-size:1.4rem;font-weight:700;color:${c.text};margin:8px 0 4px">${units}</div>
      <div style="font-size:.72rem;color:#64748b;margin-bottom:6px">units</div>
      <span style="background:${level.cls === 'success' ? '#f0fdf4' : level.cls === 'warning' ? '#fff7ed' : '#fef2f2'};
                   color:${level.cls === 'success' ? '#166534' : level.cls === 'warning' ? '#92400e' : '#991b1b'};
                   padding:3px 10px;border-radius:20px;font-size:.72rem;font-weight:600">
        <i class="fas ${level.icon}" style="margin-right:3px"></i>${level.label}
      </span>
    </div>`;
  }).join('');
}

function openBloodUpdateModal() {
  const entry = getCurrentHospEntry();
  const inp = document.getElementById('blood-modal-inputs');
  inp.innerHTML = BB_GROUPS.map(g => {
    const c = BB_COLORS[g];
    return `
    <div style="background:${c.bg};border:1px solid ${c.border};border-radius:10px;padding:12px">
      <label style="font-weight:700;color:${c.badge};font-size:.95rem;display:block;margin-bottom:6px">${g}</label>
      <input type="number" id="bb-inp-${g.replace('+','pos').replace('-','neg')}"
        class="form-control" value="${entry.stock[g] || 0}" min="0" max="999"
        style="border-color:${c.border};text-align:center;font-size:1.1rem;font-weight:700;color:${c.text}">
      <div style="font-size:.72rem;color:#64748b;text-align:center;margin-top:4px">units</div>
    </div>`;
  }).join('');

  document.getElementById('hbb-city').value = entry.city || '';
  document.getElementById('hbb-contact').value = entry.contact || '';
  document.getElementById('blood-update-modal').style.display = 'flex';
}

function closeBloodUpdateModal() {
  document.getElementById('blood-update-modal').style.display = 'none';
}

function saveBloodStock() {
  const hUser = window._CU;
  const hospId = hUser?.uid || 'h_my';
  const city = document.getElementById('hbb-city').value.trim();
  const contact = document.getElementById('hbb-contact').value.trim();

  const stock = {};
  BB_GROUPS.forEach(g => {
    const key = g.replace('+','pos').replace('-','neg');
    stock[g] = parseInt(document.getElementById(`bb-inp-${key}`)?.value || '0', 10) || 0;
  });

  // Save under the new per-hospId map
  const stockMap = JSON.parse(localStorage.getItem('vcare_bb_stock') || '{}');
  stockMap[hospId] = { stock, city, contact, updatedAt: new Date().toISOString() };
  localStorage.setItem('vcare_bb_stock', JSON.stringify(stockMap));

  closeBloodUpdateModal();
  renderHospBloodGrid();

  const el = document.getElementById('toast');
  if (el) { el.textContent = '✅ Blood stock updated successfully!'; el.className = 'show success'; setTimeout(() => el.className = '', 3500); }
}

/* ───────────────────────────────────────────────
   HOSPITAL SIDE — Live Bed Availability
   ─────────────────────────────────────────────── */
const BED_STATUS_META = {
  available:   { label: 'Available',    color: '#16a34a', bg: '#f0fdf4', border: '#86efac', icon: 'fa-check-circle' },
  full:        { label: 'Full',         color: '#d97706', bg: '#fff7ed', border: '#fdba74', icon: 'fa-exclamation-circle' },
  unavailable: { label: 'Not Available',color: '#dc2626', bg: '#fef2f2', border: '#fca5a5', icon: 'fa-times-circle' },
};

function bedLevelMeta(units) {
  if (units <= 0) return { cls: 'danger',  label: 'None',     icon: 'fa-circle-xmark' };
  if (units <= 3) return { cls: 'warning', label: 'Low',       icon: 'fa-triangle-exclamation' };
  return              { cls: 'success', label: 'Available', icon: 'fa-circle-check' };
}

function getCurrentBedEntry() {
  const hUser = window._CU;
  const hospId = hUser?.uid || 'h_my';
  const stockMap = JSON.parse(localStorage.getItem('vcare_bed_stock') || '{}');
  const saved = stockMap[hospId];
  return {
    hospId,
    icu:            saved?.icu ?? 0,
    general:        saved?.general ?? 0,
    ventilator:     saved?.ventilator ?? 0,
    emergency:      saved?.emergency || 'available',
    updatedAt:      saved?.updatedAt || null,
  };
}

function initHospBeds() {
  renderHospBedGrid();
}

function renderHospBedGrid() {
  const entry = getCurrentBedEntry();
  const grid = document.getElementById('hbed-stock-grid');
  if (!grid) return;

  if (entry.updatedAt) {
    const d = new Date(entry.updatedAt);
    const lu = document.getElementById('hbed-last-updated');
    if (lu) lu.textContent = d.toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' });
  }

  const beds = [
    { key: 'icu',        label: 'ICU Beds',       icon: 'fa-procedures', units: entry.icu },
    { key: 'general',    label: 'General Beds',   icon: 'fa-bed',        units: entry.general },
    { key: 'ventilator', label: 'Ventilators',    icon: 'fa-lungs',      units: entry.ventilator },
  ];

  grid.innerHTML = beds.map(b => {
    const level = bedLevelMeta(b.units);
    return `
    <div style="background:#f0f9ff;border:1.5px solid #bae6fd;border-radius:14px;padding:16px;text-align:center">
      <div style="font-size:1.3rem;color:#0369a1;margin-bottom:4px"><i class="fas ${b.icon}"></i></div>
      <div style="font-size:.78rem;color:#64748b;margin-bottom:6px;font-weight:600">${b.label}</div>
      <div style="font-size:1.6rem;font-weight:800;color:#0c4a6e">${b.units}</div>
      <span style="background:${level.cls === 'success' ? '#f0fdf4' : level.cls === 'warning' ? '#fff7ed' : '#fef2f2'};
                   color:${level.cls === 'success' ? '#166534' : level.cls === 'warning' ? '#92400e' : '#991b1b'};
                   padding:3px 10px;border-radius:20px;font-size:.72rem;font-weight:600;display:inline-flex;align-items:center;gap:4px;margin-top:6px">
        <i class="fas ${level.icon}"></i>${level.label}
      </span>
    </div>`;
  }).join('');

  const meta = BED_STATUS_META[entry.emergency] || BED_STATUS_META.available;
  const card = document.getElementById('hbed-emergency-card');
  if (card) {
    card.style.background = meta.bg;
    card.style.border = `1.5px solid ${meta.border}`;
    card.innerHTML = `
      <div style="display:flex;align-items:center;gap:14px">
        <div style="width:44px;height:44px;background:${meta.color};color:#fff;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:1.2rem;flex-shrink:0"><i class="fas fa-ambulance"></i></div>
        <div>
          <div style="font-size:.78rem;color:#64748b;font-weight:600;margin-bottom:2px">EMERGENCY STATUS</div>
          <div style="font-size:1.05rem;font-weight:800;color:${meta.color}"><i class="fas ${meta.icon}" style="margin-right:6px"></i>${meta.label}</div>
        </div>
      </div>`;
  }
}

function openBedUpdateModal() {
  const entry = getCurrentBedEntry();
  document.getElementById('hbed-inp-icu').value = entry.icu;
  document.getElementById('hbed-inp-general').value = entry.general;
  document.getElementById('hbed-inp-ventilator').value = entry.ventilator;
  document.getElementById('hbed-inp-emergency').value = entry.emergency;
  document.getElementById('bed-update-modal').style.display = 'flex';
}

function closeBedUpdateModal() {
  document.getElementById('bed-update-modal').style.display = 'none';
}

function saveBedStock() {
  const hUser = window._CU;
  const hospId = hUser?.uid || 'h_my';

  const icu        = parseInt(document.getElementById('hbed-inp-icu').value || '0', 10) || 0;
  const general     = parseInt(document.getElementById('hbed-inp-general').value || '0', 10) || 0;
  const ventilator = parseInt(document.getElementById('hbed-inp-ventilator').value || '0', 10) || 0;
  const emergency  = document.getElementById('hbed-inp-emergency').value || 'available';

  const stockMap = JSON.parse(localStorage.getItem('vcare_bed_stock') || '{}');
  stockMap[hospId] = { icu, general, ventilator, emergency, updatedAt: new Date().toISOString() };
  localStorage.setItem('vcare_bed_stock', JSON.stringify(stockMap));

  closeBedUpdateModal();
  renderHospBedGrid();

  const el = document.getElementById('toast');
  if (el) { el.textContent = '🛏️ Bed availability updated!'; el.className = 'show success'; setTimeout(() => el.className = '', 3500); }
}

/* Read-only lookup used by the patient SOS screen for any hospital by id.
   Falls back to a stable pseudo-random demo value for mock/demo hospitals
   that haven't set real data, so the Emergency screen never looks empty. */
function getBedEntryForHospital(hospId, hospName) {
  const stockMap = JSON.parse(localStorage.getItem('vcare_bed_stock') || '{}');
  const saved = stockMap[hospId];
  if (saved) return { icu: saved.icu ?? 0, general: saved.general ?? 0, ventilator: saved.ventilator ?? 0, emergency: saved.emergency || 'available', live: true };

  // Deterministic demo fallback so mock hospitals still show plausible numbers
  let seed = 0;
  const s = String(hospId || hospName || '');
  for (let i = 0; i < s.length; i++) seed = (seed * 31 + s.charCodeAt(i)) >>> 0;
  const rnd = (n) => (seed = (seed * 1664525 + 1013904223) >>> 0) % n;
  const icu = rnd(6);
  const general = 4 + rnd(20);
  const ventilator = rnd(4);
  const emergency = icu === 0 && ventilator === 0 ? 'full' : 'available';
  return { icu, general, ventilator, emergency, live: false };
}

function bedBadgesHtml(bedEntry, compact) {
  const meta = BED_STATUS_META[bedEntry.emergency] || BED_STATUS_META.available;
  const chip = (icon, val, label) => `
    <div style="background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:${compact?'6px 4px':'8px 6px'};text-align:center">
      <div style="font-size:${compact?'.95rem':'1.05rem'};font-weight:800;color:#0c4a6e"><i class="fas ${icon}" style="font-size:${compact?'.7rem':'.75rem'};color:#0369a1;margin-right:3px"></i>${val}</div>
      <div style="font-size:${compact?'.62rem':'.68rem'};color:#64748b;font-weight:600">${label}</div>
    </div>`;
  return `
    <div style="margin-top:10px">
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-bottom:8px">
        ${chip('fa-procedures', bedEntry.icu, 'ICU')}
        ${chip('fa-bed', bedEntry.general, 'General')}
        ${chip('fa-lungs', bedEntry.ventilator, 'Vent.')}
      </div>
      <span style="background:${meta.bg};color:${meta.color};border:1px solid ${meta.border};padding:3px 10px;border-radius:20px;font-size:.72rem;font-weight:700;display:inline-flex;align-items:center;gap:4px">
        <i class="fas ${meta.icon}"></i>Emergency: ${meta.label}
      </span>
    </div>`;
}

function loadBloodRequests() {
  const allReqs = JSON.parse(localStorage.getItem('vcare_blood_requests') || '[]');
  const list = document.getElementById('hbb-requests-list');
  if (!list) return;

  const entry = getCurrentHospEntry();
  const myHospId = entry.hospId;
  const myCity   = (entry.city || '').toLowerCase().trim();

  // Show: requests directed at this hospital, OR city-matched, OR demo requests (all hospitals see demo requests)
  const reqs = allReqs.filter((r, origIdx) => {
    r._origIdx = origIdx;
    if (r._isDemo) return true;                                                        // always show demo requests
    if (r.targetHospId && r.targetHospId === myHospId) return true;                   // directed at this hospital
    if (!r.targetHospId && myCity && r.city && r.city.toLowerCase().trim() === myCity) return true; // city match
    if (!r.targetHospId && !myCity) return true;                                       // city unknown — show all
    return false;
  });

  if (!reqs.length) {
    const cityNote = myCity ? ` in <strong>${entry.city}</strong>` : '';
    list.innerHTML = `<div style="text-align:center;padding:32px 20px;color:var(--gray)"><i class="fas fa-tint" style="font-size:2rem;opacity:.25;display:block;margin-bottom:10px"></i>No blood requests${cityNote} yet.<div style="font-size:.82rem;margin-top:8px">Requests from patients in your city will appear here.</div></div>`;
    return;
  }

  list.innerHTML = reqs.map((r) => {
    const i = r._origIdx;
    const c = BB_COLORS[r.group] || BB_COLORS['O+'];
    const d = new Date(r.createdAt);
    const timeAgo = Math.round((Date.now() - d) / 60000);
    const timeStr = timeAgo < 60 ? `${timeAgo}m ago` : timeAgo < 1440 ? `${Math.round(timeAgo/60)}h ago` : d.toLocaleDateString('en-IN');
    return `
    <div style="background:#fff;border:1.5px solid ${r.fulfilled ? '#bbf7d0' : c.border};border-radius:12px;padding:16px;margin-bottom:12px;border-left:4px solid ${r.fulfilled ? '#16a34a' : c.badge}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <div style="display:flex;align-items:center;gap:10px">
          <span style="background:${c.badge};color:#fff;font-weight:800;padding:5px 12px;border-radius:8px;font-size:1rem">${r.group}</span>
          <div>
            <div style="font-weight:600;font-size:.9rem">${r.units || '?'} unit(s) needed</div>
            <div style="font-size:.78rem;color:var(--gray)">${r.city || 'City not specified'} · ${timeStr}</div>
          </div>
        </div>
        ${r.fulfilled ? '<span style="background:#f0fdf4;color:#166534;padding:4px 10px;border-radius:20px;font-size:.75rem;font-weight:600"><i class="fas fa-check"></i> Fulfilled</span>' :
          `<button onclick="fulfillBloodRequest(${i})" style="background:#16a34a;color:#fff;border:none;padding:7px 14px;border-radius:8px;font-size:.82rem;font-weight:600;cursor:pointer"><i class="fas fa-check"></i> Mark Fulfilled</button>`}
      </div>
      ${r.purpose ? `<div style="font-size:.83rem;color:#475569;margin-bottom:8px"><i class="fas fa-info-circle" style="color:var(--primary);margin-right:5px"></i>${r.purpose}</div>` : ''}
      ${r.phone ? `<a href="tel:${r.phone}" style="display:inline-flex;align-items:center;gap:6px;background:#f0f9ff;color:#0369a1;padding:7px 14px;border-radius:8px;font-size:.83rem;font-weight:600;text-decoration:none;border:1px solid #bae6fd"><i class="fas fa-phone"></i>${r.phone}</a>` : ''}
    </div>`;
  }).join('');
}

function fulfillBloodRequest(idx) {
  const reqs = JSON.parse(localStorage.getItem('vcare_blood_requests') || '[]');
  if (reqs[idx]) { reqs[idx].fulfilled = true; localStorage.setItem('vcare_blood_requests', JSON.stringify(reqs)); loadBloodRequests(); }
}

/* ───────────────────────────────────────────────
   PATIENT SIDE — Blood Bank Search
   ─────────────────────────────────────────────── */
function initPatientBloodBank() {
  renderBBChips();
  // allHospitals may still be loading; wait for it then render
  if ((window._allHospitals || []).length > 0) {
    showAllBB();
  } else {
    document.getElementById('bb-results').innerHTML =
      '<div style="text-align:center;padding:40px;color:var(--gray)"><i class="fas fa-spinner fa-spin" style="font-size:1.5rem;display:block;margin-bottom:10px"></i>Loading hospitals…</div>';
    const check = setInterval(() => {
      if ((window._allHospitals || []).length > 0) { clearInterval(check); showAllBB(); }
    }, 300);
  }
}

function renderBBChips() {
  const wrap = document.getElementById('bb-group-chips');
  if (!wrap) return;
  wrap.innerHTML = BB_GROUPS.map(g => {
    const c = BB_COLORS[g];
    return `<button onclick="quickFilterBB('${g}')"
      style="background:${c.bg};border:1.5px solid ${c.border};color:${c.text};padding:7px 16px;border-radius:20px;font-weight:700;cursor:pointer;font-size:.88rem;transition:.15s"
      onmouseover="this.style.background='${c.badge}';this.style.color='#fff'"
      onmouseout="this.style.background='${c.bg}';this.style.color='${c.text}'">${g}</button>`;
  }).join('');
}

function quickFilterBB(group) {
  document.getElementById('bb-filter-group').value = group;
  document.getElementById('bb-filter-city').value = '';
  searchBloodBank();
}

function showAllBB() {
  const entries = getAllBBEntries();
  renderBBResults(entries);
}

function clearBBSearch() {
  document.getElementById('bb-filter-group').value = '';
  document.getElementById('bb-filter-city').value = '';
  showAllBB();
}

function searchBloodBank() {
  const group = document.getElementById('bb-filter-group').value.trim();
  const city  = document.getElementById('bb-filter-city').value.trim().toLowerCase();
  let entries = getAllBBEntries();

  if (city) entries = entries.filter(e => e.city.toLowerCase().includes(city));
  if (group) entries = entries.filter(e => (e.stock[group] || 0) > 0);

  // Sort: available first, then by units desc
  if (group) entries.sort((a, b) => (b.stock[group] || 0) - (a.stock[group] || 0));

  renderBBResults(entries, group);
}

function renderBBResults(entries, highlightGroup) {
  const el = document.getElementById('bb-results');
  if (!el) return;

  if (!entries.length) {
    el.innerHTML = `<div style="text-align:center;padding:40px;background:#fff;border-radius:14px;box-shadow:0 4px 12px rgba(0,0,0,.05)">
      <div style="font-size:2.5rem;margin-bottom:10px">🩸</div>
      <div style="font-weight:700;margin-bottom:6px;color:var(--dark)">No results found</div>
      <div style="color:var(--gray);font-size:.88rem">Try a different city or blood group, or post a blood request below</div>
    </div>`;
    return;
  }

  el.innerHTML = `<div style="font-size:.82rem;color:var(--gray);margin-bottom:12px">${entries.length} hospital${entries.length > 1 ? 's' : ''} found</div>` +
    entries.map(e => {
      const updTime = e.updatedAt ? new Date(e.updatedAt).toLocaleDateString('en-IN', { day:'2-digit', month:'short' }) : 'Unknown';
      const stockHtml = BB_GROUPS.map(g => {
        const units = e.stock[g] || 0;
        const c = BB_COLORS[g];
        const isHl = g === highlightGroup;
        return `
        <div style="background:${units > 0 ? c.bg : '#f8fafc'};border:1.5px solid ${units > 0 ? c.border : '#e2e8f0'};
                    border-radius:10px;padding:10px 6px;text-align:center;
                    ${isHl ? `box-shadow:0 0 0 2px ${c.badge};` : ''}
                    opacity:${units > 0 ? '1' : '0.45'}">
          <div style="font-weight:800;color:${units > 0 ? c.badge : '#94a3b8'};font-size:.95rem">${g}</div>
          <div style="font-size:1rem;font-weight:700;color:${units > 0 ? c.text : '#94a3b8'};margin:2px 0">${units}</div>
          <div style="font-size:.65rem;color:#94a3b8">units</div>
        </div>`;
      }).join('');

      const totalUnits = Object.values(e.stock).reduce((a,b) => a+b, 0);
      const availGroups = BB_GROUPS.filter(g => (e.stock[g]||0) > 0).length;

      return `
      <div style="background:#fff;border-radius:16px;padding:20px;box-shadow:0 4px 14px rgba(0,0,0,.06);margin-bottom:16px;border:1.5px solid #e2e8f0;border-left:5px solid #dc2626">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px;margin-bottom:14px">
          <div style="display:flex;align-items:center;gap:12px">
            <div style="width:46px;height:46px;background:linear-gradient(135deg,#7f1d1d,#dc2626);color:#fff;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:1.2rem;flex-shrink:0">🩸</div>
            <div>
              <div style="font-weight:700;font-size:.98rem;color:var(--dark)">${e.hospName}</div>
              <div style="font-size:.8rem;color:var(--gray);display:flex;align-items:center;gap:5px">
                <i class="fas fa-map-marker-alt" style="color:#dc2626"></i>${e.city}
                ${e.contact ? `<span style="margin-left:6px"><i class="fas fa-phone" style="color:var(--primary)"></i> ${e.contact}</span>` : ''}
              </div>
            </div>
          </div>
          <div style="text-align:right">
            <div style="font-size:.72rem;color:var(--gray)">Updated ${updTime}</div>
            <div style="font-size:.78rem;font-weight:600;color:#166534;margin-top:3px">${availGroups} group${availGroups!==1?'s':''} · ${totalUnits} total units</div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px">
          ${stockHtml}
        </div>

        ${e.contact ? `<a href="tel:${e.contact}" style="display:inline-flex;align-items:center;gap:7px;background:linear-gradient(135deg,#7f1d1d,#dc2626);color:#fff;padding:10px 18px;border-radius:10px;font-size:.85rem;font-weight:600;text-decoration:none;margin-right:10px"><i class="fas fa-phone"></i> Call Blood Bank</a>` : ''}
        <button onclick="openBloodRequestModal('${e.city}','${highlightGroup || ''}','${e.hospId}')"
          style="background:#fff;border:1.5px solid #dc2626;color:#dc2626;padding:9px 16px;border-radius:10px;font-size:.85rem;font-weight:600;cursor:pointer">
          <i class="fas fa-tint"></i> Request Blood Here
        </button>
      </div>`;
    }).join('');
}

/* ───────────────────────────────────────────────
   PATIENT — Blood Request
   ─────────────────────────────────────────────── */
function openBloodRequestModal(city, group, targetHospId) {
  document.getElementById('breq-city').value = city || document.getElementById('bb-filter-city')?.value || '';
  document.getElementById('breq-group').value = group || document.getElementById('bb-filter-group')?.value || '';
  document.getElementById('breq-units').value = '';
  document.getElementById('breq-purpose').value = '';
  document.getElementById('breq-phone').value = '';
  // Store targetHospId on the modal as a data attribute
  document.getElementById('blood-req-modal').dataset.targetHospId = targetHospId || '';
  document.getElementById('blood-req-modal').dataset.targetCity = city || '';
  document.getElementById('blood-req-modal').style.display = 'flex';
}

/* ───────────────────────────────────────────────
   PATIENT — Doctor Profile Modal
   ─────────────────────────────────────────────── */
function _drColor(dr) {
  const palette = ['#7c3aed','#059669','#dc2626','#d97706','#2563eb'];
  // consistent color per doctor name
  let hash = 0; for (let c of (dr.name||'')) hash = (hash*31+c.charCodeAt(0))&0xffff;
  return palette[hash % palette.length];
}

function _drFmtTime(t) {
  if (!t) return '';
  const [hh,mm] = t.split(':').map(Number);
  return `${hh%12||12}:${String(mm).padStart(2,'0')} ${hh>=12?'PM':'AM'}`;
}

function _drGetReviews(drKey) {
  try { return JSON.parse(localStorage.getItem('drReviews_'+drKey)||'[]'); } catch(e) { return []; }
}
function _drSaveReviews(drKey, arr) {
  try { localStorage.setItem('drReviews_'+drKey, JSON.stringify(arr)); } catch(e) {}
}
function _drKey(dr) { return (dr.name||'').replace(/\s+/g,'_').toLowerCase(); }

function _drStarsHtml(rating, color, interactive, prefix) {
  return [1,2,3,4,5].map(i => {
    if (interactive) {
      return `<i class="fa${i<=rating?'s':'r'} fa-star" data-star="${i}" data-prefix="${prefix}" style="color:${i<=rating?color:'#cbd5e1'};font-size:1.2rem;cursor:pointer;transition:.15s"></i>`;
    }
    return `<i class="fa${i<=rating?'s':'r'} fa-star" style="color:${i<=rating?color:'#cbd5e1'};font-size:.85rem"></i>`;
  }).join('');
}

function _drAvgRating(reviews) {
  if (!reviews.length) return 0;
  return reviews.reduce((s,r)=>s+(r.rating||0),0)/reviews.length;
}

function openDrProfileModal(dr, h) {
  const color   = _drColor(dr);
  const drKey   = _drKey(dr);
  const reviews = _drGetReviews(drKey);
  const avg     = _drAvgRating(reviews);
  const timeStr = dr.timeStart && dr.timeEnd
    ? _drFmtTime(dr.timeStart) + ' – ' + _drFmtTime(dr.timeEnd)
    : (dr.timeStart ? _drFmtTime(dr.timeStart) : null);
  const daysStr = dr.days && dr.days.length ? dr.days.join(', ') : 'All days';

  const tile = (icon,label,val,full=false) => `
    <div style="background:#f8fafc;border-radius:12px;padding:13px 15px;border:1px solid #e8eef5;${full?'grid-column:1/-1':''}">
      <div style="font-size:.67rem;color:#64748b;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px;display:flex;align-items:center;gap:5px"><i class="${icon}" style="color:${color}"></i>${label}</div>
      <div style="font-size:.92rem;font-weight:700;color:#1e293b;word-break:break-word">${val}</div>
    </div>`;

  const reviewsHtml = reviews.length
    ? reviews.slice().reverse().map(r=>`
        <div style="background:#f8fafc;border-radius:10px;padding:12px 14px;border:1px solid #e8eef5;margin-bottom:8px">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
            <div style="font-weight:700;color:#1e293b;font-size:.88rem"><i class="fas fa-user-circle" style="color:${color};margin-right:5px"></i>${r.author||'Anonymous'}</div>
            <div>${_drStarsHtml(r.rating,color,false,'')}</div>
          </div>
          ${r.comment ? `<div style="font-size:.84rem;color:#475569;line-height:1.5">${r.comment}</div>` : ''}
          <div style="font-size:.72rem;color:#94a3b8;margin-top:5px">${r.date||''}</div>
        </div>`).join('')
    : `<div style="text-align:center;color:#94a3b8;padding:20px 0;font-size:.88rem"><i class="fas fa-comment-dots" style="display:block;font-size:2rem;opacity:.3;margin-bottom:8px"></i>No reviews yet — be the first!</div>`;

  // Build modal HTML
  const body = document.getElementById('dr-profile-modal');
  body.innerHTML = `
    <!-- Hero banner with photo -->
    <div style="position:relative;background:linear-gradient(135deg,${color},${color}bb);min-height:180px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:52px">
      <button onclick="closeDrProfileModal()" style="position:absolute;top:14px;right:14px;background:rgba(255,255,255,.25);border:none;color:#fff;width:36px;height:36px;border-radius:50%;cursor:pointer;font-size:1.05rem;display:flex;align-items:center;justify-content:center;z-index:2"><i class="fas fa-times"></i></button>
      ${h ? `<div style="position:absolute;top:16px;left:18px;font-size:.75rem;color:rgba(255,255,255,.85);display:flex;align-items:center;gap:5px"><i class="fas fa-hospital"></i>${h.hospitalName||h.name||''}</div>` : ''}
      <!-- Large centered photo -->
      <div style="width:110px;height:110px;border-radius:50%;border:4px solid #fff;overflow:hidden;background:${color};display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(0,0,0,.25);position:absolute;bottom:-45px">
        ${dr.photo
          ? `<img src="${dr.photo}" style="width:100%;height:100%;object-fit:cover" alt="${dr.name}">`
          : `<span style="font-size:2.8rem;font-weight:800;color:#fff">${(dr.name||'?').charAt(0)}</span>`}
      </div>
    </div>

    <!-- Name / spec / rating -->
    <div style="padding:56px 22px 0;text-align:center">
      <div style="font-size:1.28rem;font-weight:800;color:#1e293b;margin-bottom:5px">${dr.name}</div>
      <span style="background:${color};color:#fff;padding:4px 16px;border-radius:20px;font-size:.78rem;font-weight:700;display:inline-block;margin-bottom:10px">${dr.spec}${dr.qual?' · '+dr.qual:''}</span>
      ${avg>0 ? `
      <div style="display:flex;align-items:center;justify-content:center;gap:6px;margin-bottom:4px">
        ${_drStarsHtml(Math.round(avg),color,false,'')}
        <span style="font-size:.85rem;color:#64748b;font-weight:600">${avg.toFixed(1)} (${reviews.length} review${reviews.length!==1?'s':''})</span>
      </div>` : `<div style="font-size:.8rem;color:#94a3b8;margin-bottom:4px">No ratings yet</div>`}
      ${dr.fee ? `<div style="margin:6px 0 0"><span style="background:${color}15;color:${color};padding:5px 16px;border-radius:20px;font-size:.87rem;font-weight:700"><i class="fas fa-rupee-sign"></i> ${dr.fee} per consultation</span></div>` : ''}
    </div>

    <!-- Info tiles -->
    <div style="padding:18px 22px 0">
      <div style="font-size:.75rem;font-weight:800;text-transform:uppercase;letter-spacing:.6px;color:#64748b;margin-bottom:10px"><i class="fas fa-info-circle" style="color:${color};margin-right:5px"></i>Doctor Details</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        ${dr.exp   ? tile('fas fa-award','Experience',dr.exp+' Years') : ''}
        ${tile('fas fa-calendar-alt','Available Days',daysStr)}
        ${timeStr  ? tile('fas fa-clock','Timing',timeStr) : ''}
        ${dr.phone ? tile('fas fa-phone','Contact',dr.phone) : ''}
        ${dr.email ? tile('fas fa-envelope','Email',dr.email,true) : ''}
        ${h        ? tile('fas fa-hospital','Hospital',h.hospitalName||h.name||'',!dr.email) : ''}
      </div>
    </div>

    <!-- Action buttons -->
    <div style="padding:18px 22px 0;display:flex;gap:10px;flex-wrap:wrap">
      <button id="drpm-book-btn" style="flex:1;min-width:140px;background:${color};color:#fff;border:none;border-radius:10px;padding:11px 16px;font-size:.9rem;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:7px"><i class="fas fa-calendar-check"></i> Book Appointment</button>
      ${dr.phone ? `<a href="tel:${dr.phone}" style="background:#f1f5f9;color:#475569;border:1px solid #e2e8f0;border-radius:10px;padding:11px 16px;font-size:.9rem;font-weight:700;text-decoration:none;display:flex;align-items:center;gap:7px"><i class="fas fa-phone"></i> Call</a>` : ''}
    </div>

    <!-- Rate & Review Section -->
    <div style="margin:20px 22px 0;background:linear-gradient(135deg,#fffbeb,#fef3c7);border-radius:14px;padding:16px 18px;border:1px solid #fde68a">
      <div style="font-size:.78rem;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:#92400e;margin-bottom:12px"><i class="fas fa-star" style="color:#f59e0b;margin-right:5px"></i>Rate & Review This Doctor</div>
      <div style="margin-bottom:10px">
        <div style="font-size:.82rem;color:#78350f;margin-bottom:6px;font-weight:600">Your Rating</div>
        <div id="drpm-stars" style="display:flex;gap:6px">${_drStarsHtml(0,color,true,'drpm')}</div>
        <input type="hidden" id="drpm-rating-val" value="0">
      </div>
      <div style="margin-bottom:10px">
        <div style="font-size:.82rem;color:#78350f;margin-bottom:6px;font-weight:600">Your Name <span style="font-weight:400;opacity:.7">(optional)</span></div>
        <input id="drpm-author" type="text" placeholder="e.g. Rahul S." style="width:100%;border:1.5px solid #fcd34d;border-radius:8px;padding:9px 12px;font-size:.88rem;background:#fff;box-sizing:border-box;outline:none">
      </div>
      <div style="margin-bottom:12px">
        <div style="font-size:.82rem;color:#78350f;margin-bottom:6px;font-weight:600">Comment <span style="font-weight:400;opacity:.7">(optional)</span></div>
        <textarea id="drpm-comment" rows="2" placeholder="Share your experience with this doctor..." style="width:100%;border:1.5px solid #fcd34d;border-radius:8px;padding:9px 12px;font-size:.88rem;background:#fff;resize:vertical;box-sizing:border-box;outline:none;font-family:inherit"></textarea>
      </div>
      <button id="drpm-submit-review" style="background:#f59e0b;color:#fff;border:none;border-radius:9px;padding:10px 22px;font-size:.88rem;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:7px"><i class="fas fa-paper-plane"></i> Submit Review</button>
      <div id="drpm-review-msg" style="margin-top:8px;font-size:.82rem;display:none"></div>
    </div>

    <!-- Reviews list -->
    <div style="padding:18px 22px 28px">
      <div style="font-size:.75rem;font-weight:800;text-transform:uppercase;letter-spacing:.6px;color:#64748b;margin-bottom:12px"><i class="fas fa-comments" style="color:${color};margin-right:5px"></i>Patient Reviews</div>
      <div id="drpm-reviews-list">${reviewsHtml}</div>
    </div>`;

  // Wire up book button
  body.querySelector('#drpm-book-btn').addEventListener('click', ()=>{
    closeDrProfileModal();
    if (h) { document.getElementById('book-hosp').value = h.id; switchTab('patient','p-booking'); }
  });

  // Wire up interactive stars
  const starsEl = body.querySelector('#drpm-stars');
  starsEl.addEventListener('mouseover', e=>{
    const s = e.target.closest('[data-star]');
    if (!s) return;
    const n = +s.dataset.star;
    starsEl.querySelectorAll('i').forEach((el,i)=>{ el.className = i<n?'fas fa-star':'far fa-star'; el.style.color=i<n?color:'#cbd5e1'; });
  });
  starsEl.addEventListener('mouseout', ()=>{
    const cur = +body.querySelector('#drpm-rating-val').value;
    starsEl.querySelectorAll('i').forEach((el,i)=>{ el.className = i<cur?'fas fa-star':'far fa-star'; el.style.color=i<cur?color:'#cbd5e1'; });
  });
  starsEl.addEventListener('click', e=>{
    const s = e.target.closest('[data-star]');
    if (!s) return;
    body.querySelector('#drpm-rating-val').value = s.dataset.star;
  });

  // Wire up submit
  body.querySelector('#drpm-submit-review').addEventListener('click', ()=>{
    const rating = +body.querySelector('#drpm-rating-val').value;
    const author = (body.querySelector('#drpm-author').value||'').trim() || 'Anonymous';
    const comment = (body.querySelector('#drpm-comment').value||'').trim();
    const msgEl = body.querySelector('#drpm-review-msg');
    if (!rating) {
      msgEl.style.display='block'; msgEl.style.color='#dc2626';
      msgEl.innerHTML='<i class="fas fa-exclamation-circle"></i> Please select a star rating first.';
      return;
    }
    const arr = _drGetReviews(drKey);
    arr.push({ rating, author, comment, date: new Date().toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}) });
    _drSaveReviews(drKey, arr);
    msgEl.style.display='block'; msgEl.style.color='#059669';
    msgEl.innerHTML='<i class="fas fa-check-circle"></i> Review submitted! Thank you.';
    body.querySelector('#drpm-rating-val').value=0;
    body.querySelector('#drpm-author').value='';
    body.querySelector('#drpm-comment').value='';
    starsEl.querySelectorAll('i').forEach(el=>{ el.className='far fa-star'; el.style.color='#cbd5e1'; });
    // Refresh reviews list
    const updated = _drGetReviews(drKey);
    const newAvg  = _drAvgRating(updated);
    body.querySelector('#drpm-reviews-list').innerHTML = updated.slice().reverse().map(r=>`
      <div style="background:#f8fafc;border-radius:10px;padding:12px 14px;border:1px solid #e8eef5;margin-bottom:8px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px">
          <div style="font-weight:700;color:#1e293b;font-size:.88rem"><i class="fas fa-user-circle" style="color:${color};margin-right:5px"></i>${r.author||'Anonymous'}</div>
          <div>${_drStarsHtml(r.rating,color,false,'')}</div>
        </div>
        ${r.comment?`<div style="font-size:.84rem;color:#475569;line-height:1.5">${r.comment}</div>`:''}
        <div style="font-size:.72rem;color:#94a3b8;margin-top:5px">${r.date||''}</div>
      </div>`).join('');
    setTimeout(()=>{ msgEl.style.display='none'; }, 3000);
  });

  document.getElementById('dr-profile-modal-overlay').classList.add('open');
}

function closeDrProfileModal() {
  document.getElementById('dr-profile-modal-overlay').classList.remove('open');
}

// Standalone Rate modal (from card button)
function openDrRateModal(dr, idx) {
  openDrProfileModal(dr, window._patHosp);
  // Scroll to rate section after a tick
  setTimeout(()=>{
    const m = document.getElementById('dr-profile-modal');
    const rateEl = m ? m.querySelector('#drpm-stars') : null;
    if (rateEl) rateEl.closest('div[style*="fffbeb"]')?.scrollIntoView({behavior:'smooth',block:'center'});
  }, 300);
}

function closeBloodRequestModal() {
  document.getElementById('blood-req-modal').style.display = 'none';
}

function submitBloodRequest() {
  const group   = document.getElementById('breq-group').value;
  const units   = document.getElementById('breq-units').value;
  const city    = document.getElementById('breq-city').value.trim();
  const purpose = document.getElementById('breq-purpose').value.trim();
  const phone   = document.getElementById('breq-phone').value.trim();
  const modal   = document.getElementById('blood-req-modal');
  const targetHospId = modal.dataset.targetHospId || '';
  const targetCity   = modal.dataset.targetCity   || city;

  if (!group) { alert('Please select a blood group'); return; }
  if (!city)  { alert('Please enter your city'); return; }
  if (!phone) { alert('Please enter your contact number'); return; }

  const reqs = JSON.parse(localStorage.getItem('vcare_blood_requests') || '[]');
  reqs.unshift({
    group, units: parseInt(units)||1,
    city: targetCity || city,
    purpose, phone,
    targetHospId,   // blank = broadcast to all hospitals in city
    createdAt: new Date().toISOString(),
    fulfilled: false
  });
  localStorage.setItem('vcare_blood_requests', JSON.stringify(reqs));

  closeBloodRequestModal();
  const el = document.getElementById('toast');
  if (el) { el.textContent = '🩸 Blood request posted! Hospitals have been notified.'; el.className = 'show success'; setTimeout(() => el.className = '', 3500); }
}

// Close blood modals on backdrop click
document.addEventListener('click', function(e) {
  const bum = document.getElementById('blood-update-modal');
  const brm = document.getElementById('blood-req-modal');
  const dm  = document.getElementById('doctor-modal');
  if (bum && e.target === bum) closeBloodUpdateModal();
  if (brm && e.target === brm) closeBloodRequestModal();
  if (dm  && e.target === dm)  closeDoctorModal();
  const dvm = document.getElementById('doctor-view-modal');
  if (dvm && e.target === dvm) closeDoctorViewModal();
});

/* =====================================================================
   VIDEO CONSULTATION
   ===================================================================== */
let _vcState = {
  portal: 'patient',
  stream: null,
  timerInt: null,
  ringTimeouts: [],
  seconds: 0,
  connected: false,
  micOn: true,
  camOn: true,
};

function _vcInitials(name) {
  const parts = String(name || 'User').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}

function _vcFormatTime(totalSec) {
  const m = Math.floor(totalSec / 60).toString().padStart(2, '0');
  const s = Math.floor(totalSec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

// opts: { portal: 'patient'|'hospital', peerName, purpose, date, time }
async function openVideoCall(opts = {}) {
  const portal = opts.portal || 'patient';
  const peerName = opts.peerName || (portal === 'patient' ? 'Doctor' : 'Patient');
  const peerRoleLabel = portal === 'patient' ? 'Dr.' : '';
  const displayName = portal === 'patient' && !/^dr\.?\s/i.test(peerName) ? `Dr. ${peerName}` : peerName;

  _vcState.portal = portal;
  _vcState.seconds = 0;
  _vcState.connected = false;
  _vcState.micOn = true;
  _vcState.camOn = true;

  document.getElementById('vc-title').textContent = `Video call with ${displayName}`;
  document.getElementById('vc-sub').textContent = [opts.purpose, opts.date, opts.time].filter(Boolean).join(' · ') || 'Consultation';
  document.getElementById('vc-timer').textContent = '00:00';
  document.getElementById('vc-remote-avatar').textContent = _vcInitials(displayName);
  document.getElementById('vc-remote-avatar').classList.add('connecting');
  document.getElementById('vc-remote-status').textContent = 'Ringing…';

  const micBtn = document.getElementById('vc-mic-btn');
  const camBtn = document.getElementById('vc-cam-btn');
  micBtn.classList.remove('off'); micBtn.innerHTML = '<i class="fas fa-microphone"></i>';
  camBtn.classList.remove('off'); camBtn.innerHTML = '<i class="fas fa-video"></i>';
  document.getElementById('vc-local-off').classList.add('hidden');

  document.getElementById('vc-overlay').classList.add('open');

  // Try to get camera/mic for the local self-preview
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    _vcState.stream = stream;
    const videoEl = document.getElementById('vc-local-video');
    videoEl.srcObject = stream;
  } catch (e) {
    document.getElementById('vc-local-off').classList.remove('hidden');
    toast('Camera/mic unavailable — continuing in preview mode', 'info');
  }

  // Simulate the call being answered
  const t1 = setTimeout(() => {
    const statusEl = document.getElementById('vc-remote-status');
    if (statusEl) statusEl.textContent = 'Connecting…';
  }, 1400);
  const t2 = setTimeout(() => {
    if (!document.getElementById('vc-overlay').classList.contains('open')) return;
    _vcState.connected = true;
    document.getElementById('vc-remote-avatar').classList.remove('connecting');
    document.getElementById('vc-remote-status').textContent = `${displayName} joined the call`;
    document.getElementById('vc-sub').textContent = 'Connected';
    _vcState.timerInt = setInterval(() => {
      _vcState.seconds++;
      const timerEl = document.getElementById('vc-timer');
      if (timerEl) timerEl.textContent = _vcFormatTime(_vcState.seconds);
    }, 1000);
  }, 3000);
  _vcState.ringTimeouts = [t1, t2];
}

function vcToggleMic() {
  _vcState.micOn = !_vcState.micOn;
  if (_vcState.stream) {
    _vcState.stream.getAudioTracks().forEach(tr => tr.enabled = _vcState.micOn);
  }
  const btn = document.getElementById('vc-mic-btn');
  btn.classList.toggle('off', !_vcState.micOn);
  btn.innerHTML = _vcState.micOn ? '<i class="fas fa-microphone"></i>' : '<i class="fas fa-microphone-slash"></i>';
}

function vcToggleCam() {
  _vcState.camOn = !_vcState.camOn;
  if (_vcState.stream) {
    _vcState.stream.getVideoTracks().forEach(tr => tr.enabled = _vcState.camOn);
  }
  const btn = document.getElementById('vc-cam-btn');
  btn.classList.toggle('off', !_vcState.camOn);
  btn.innerHTML = _vcState.camOn ? '<i class="fas fa-video"></i>' : '<i class="fas fa-video-slash"></i>';
  document.getElementById('vc-local-off').classList.toggle('hidden', _vcState.camOn);
}

function closeVideoCall() {
  _vcState.ringTimeouts.forEach(clearTimeout);
  _vcState.ringTimeouts = [];
  if (_vcState.timerInt) clearInterval(_vcState.timerInt);
  _vcState.timerInt = null;
  if (_vcState.stream) {
    _vcState.stream.getTracks().forEach(tr => tr.stop());
    _vcState.stream = null;
  }
  const videoEl = document.getElementById('vc-local-video');
  if (videoEl) videoEl.srcObject = null;
  document.getElementById('vc-overlay').classList.remove('open');
  if (_vcState.connected) toast('Call ended', 'info');
  _vcState.connected = false;
  _vcState.seconds = 0;
}

document.getElementById('vc-overlay')?.addEventListener('click', function(e) {
  if (e.target === this) closeVideoCall();
});
document.addEventListener('keydown', function(e) {
  if (e.key === 'Escape' && document.getElementById('vc-overlay')?.classList.contains('open')) closeVideoCall();
});

/* Patient → Hospital detail page: show that hospital's bed availability + blood bank stock (read-only) */
window.renderHospDetailBedsBlood = function (h) {
  const name = h.hospitalName || h.name || '';
  // Beds
  const bedEl = document.getElementById('hd-beds');
  if (bedEl) {
    const bed = getBedEntryForHospital(h.id, name);
    bedEl.innerHTML = bedBadgesHtml(bed, false);
    const u = document.getElementById('hd-bed-updated');
    if (u) {
      const saved = (JSON.parse(localStorage.getItem('vcare_bed_stock') || '{}'))[h.id];
      u.textContent = saved && saved.updatedAt
        ? 'Updated ' + new Date(saved.updatedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
        : '';
    }
  }
  // Blood bank
  const bbEl = document.getElementById('hd-bloodbank');
  if (bbEl) {
    const saved = (JSON.parse(localStorage.getItem('vcare_bb_stock') || '{}'))[h.id];
    const stock = (saved && saved.stock) || generateDemoStock(h.id);
    const city = (saved && saved.city) || extractCity(h.address || '');
    const total = Object.values(stock).reduce((a, b) => a + b, 0);
    const avail = BB_GROUPS.filter(g => (stock[g] || 0) > 0).length;
    const cells = BB_GROUPS.map(g => {
      const units = stock[g] || 0, c = BB_COLORS[g];
      return `<div style="background:${units > 0 ? c.bg : '#f8fafc'};border:1.5px solid ${units > 0 ? c.border : '#e2e8f0'};border-radius:10px;padding:10px 6px;text-align:center;opacity:${units > 0 ? '1' : '.45'}">
        <div style="font-weight:800;color:${units > 0 ? c.badge : '#94a3b8'};font-size:.95rem">${g}</div>
        <div style="font-size:1rem;font-weight:700;color:${units > 0 ? c.text : '#94a3b8'};margin:2px 0">${units}</div>
        <div style="font-size:.65rem;color:#94a3b8">units</div></div>`;
    }).join('');
    bbEl.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px">${cells}</div>
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
        <span style="font-size:.8rem;font-weight:600;color:#166534">${avail} group${avail !== 1 ? 's' : ''} · ${total} total units</span>
        <button class="btn btn-outline btn-sm" style="border-color:#dc2626;color:#dc2626" onclick="openBloodRequestModal('${String(city).replace(/'/g, "\\'")}','','${h.id}')"><i class="fas fa-tint"></i> Request Blood Here</button>
      </div>`;
    const u2 = document.getElementById('hd-bb-updated');
    if (u2) u2.textContent = saved && saved.updatedAt
      ? 'Updated ' + new Date(saved.updatedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '';
  }
};
