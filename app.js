import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, onAuthStateChanged, RecaptchaVerifier, signInWithPhoneNumber } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc, getDocs, addDoc, updateDoc, collection, query, where, serverTimestamp, onSnapshot } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

function sortDesc(docs){ return docs.sort((a,b)=>{ const at=a.data().createdAt?.toMillis?.()??0; const bt=b.data().createdAt?.toMillis?.()??0; return bt-at; }); }
function sortAsc(docs){ return docs.sort((a,b)=>{ const at=a.data().createdAt?.toMillis?.()??0; const bt=b.data().createdAt?.toMillis?.()??0; return at-bt; }); }

const app = initializeApp({
  apiKey: "AIzaSyAicp9bxw9v0XlGKPcpLwzhHYdjcmCacT0",
  authDomain: "suremediq-8649d.firebaseapp.com",
  projectId: "suremediq-8649d",
  storageBucket: "suremediq-8649d.firebasestorage.app",
  messagingSenderId: "626863653024",
  appId: "1:626863653024:web:72297ff2f31ec23e6689c5"
});
const auth = getAuth(app);
const db = getFirestore(app);
window._db = db; window._updateDoc = updateDoc; window._doc = doc;
window._auth = auth;
window._RecaptchaVerifier = RecaptchaVerifier;
window._signInWithPhoneNumber = signInWithPhoneNumber;
window._addDoc = addDoc; window._collection = collection;

// Pre-initialize reCAPTCHA immediately so OTP sends without delay
let _recaptchaVerifier = null;
function initRecaptcha() {
  if (_recaptchaVerifier) return;
  try {
    _recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
      size: 'invisible', callback: () => {}
    });
    _recaptchaVerifier.render(); // pre-render so it's ready instantly
  } catch(e) { _recaptchaVerifier = null; }
}
// Init after DOM is ready
document.addEventListener('DOMContentLoaded', () => setTimeout(initRecaptcha, 500));

let CU = null, UD = null;
window._CU = null;
let selDate = new Date(), selSlot = null;
let chatHospId = null, chatUnsub = null;
let allHospitals = [];

/* HELPERS */
function toast(msg, type='info') {
  const el = document.getElementById('toast');
  el.textContent = msg; el.className = `show ${type}`;
  setTimeout(() => { el.className = ''; }, 3500);
}
function spin(on) { document.getElementById('spinner').style.display = on ? 'flex' : 'none'; }

function showPage(id) {
  ['page-landing','page-auth','page-hospital','page-patient','page-doctor','page-admin'].forEach(p => document.getElementById(p).classList.add('hidden'));
  document.getElementById(id).classList.remove('hidden');
  const showHeader = (id === 'page-hospital' || id === 'page-patient' || id === 'page-admin');
  document.getElementById('main-header').classList.toggle('hidden', !showHeader);
  document.getElementById('main-footer').classList.toggle('hidden', !(id === 'page-hospital' || id === 'page-patient'));
}

// Tab navigation history — one stack per portal
const _tabHistory = { hospital: [], patient: [], doctor: [] };

function goBack(portal) {
  const hist = _tabHistory[portal];
  if (hist.length < 2) return;
  hist.pop(); // remove current
  const prev = hist[hist.length - 1];
  _switchTabNoHistory(portal, prev);
}

function _switchTabNoHistory(portal, tabId) {
  try { _flushConsultNotes(); _stopDictation(); } catch (e) {}
  const section = portal === 'hospital' ? 'page-hospital' : portal === 'doctor' ? 'page-doctor' : 'page-patient';
  const detailEl = document.getElementById('p-hosp-detail');
  if (detailEl) detailEl.style.display = 'none';
  document.querySelectorAll(`#${section} .dash-content`).forEach(d => { d.classList.remove('active'); d.style.display = ''; });
  document.getElementById(tabId).classList.add('active');
  document.querySelectorAll(`#${section} .bnav-item`).forEach(b => b.classList.toggle('active', b.dataset.tab === (tabId === 'doc-patient-detail' ? 'doc-dashboard' : tabId)));
  _runTabInit(tabId);
  window.scrollTo(0, 0);
}

function _runTabInit(tabId) {
  if (tabId === 'h-dashboard')    loadHospitalDashboard();
  if (tabId === 'h-appointments') { renderHospCal(); loadHospAppts(); loadSOSAlerts(); }
  if (tabId === 'h-queries')      loadHospQueries();
  if (tabId === 'h-verification') prefillVerification();
  if (tabId === 'h-profile')      prefillHospProfile();
  if (tabId === 'h-doctors')      renderDoctorCards();
  if (tabId === 'p-hospitals')    loadHospitals();
  if (tabId === 'p-booking')      { renderCal('p-cal-grid','p-cal-month','p-time-slots'); fillHospSelect(); }
  if (tabId === 'p-queries')      loadChatList();
  if (tabId === 'p-medicine')     { medReset(); seedMockOrders(); setTimeout(loadMedOrders, 200); }
  if (tabId === 'p-profile')      prefillPatProfile();
  if (tabId === 'p-prescriptions') loadMyPrescriptions();
  if (tabId === 'p-appointments') { myApptFilter = 'all'; document.querySelectorAll('.appt-filter-btn').forEach(b => { b.style.background = b.dataset.filter === 'all' ? 'var(--primary)' : 'none'; b.style.color = b.dataset.filter === 'all' ? '#fff' : 'var(--gray)'; }); loadMyApptsFull(); }
  if (tabId === 'h-bloodbank')    initHospBloodBank();
  if (tabId === 'h-beds')         initHospBeds();
  if (tabId === 'p-bloodbank')    initPatientBloodBank();
  if (tabId === 'doc-dashboard')  loadDoctorDashboard();
  if (tabId === 'doc-referrals')  renderReferralsList();
}

function switchTab(portal, tabId) {
  const hist = _tabHistory[portal];
  // Don't duplicate consecutive same-tab entries
  if (!hist.length || hist[hist.length - 1] !== tabId) hist.push(tabId);
  _switchTabNoHistory(portal, tabId);
  // Update back-button visibility for this portal
  _updateBackBtns(portal);
}

function _updateBackBtns(portal) {
  const hist = _tabHistory[portal];
  const canGoBack = hist.length >= 2;
  document.querySelectorAll(`.page-back-btn[data-portal="${portal}"]`).forEach(btn => {
    btn.style.display = canGoBack ? 'inline-flex' : 'none';
  });
}

document.querySelectorAll('.bnav-item').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.portal, btn.dataset.tab));
});

/* ── BACK BUTTONS: inject into every page-hdr on both portals ── */
(function injectBackButtons() {
  // Map of tabId → portal
  const tabPortal = {
    'h-verification':'hospital','h-appointments':'hospital','h-queries':'hospital',
    'h-doctors':'hospital','h-bloodbank':'hospital','h-profile':'hospital',
    'p-hospitals':'patient','p-booking':'patient','p-queries':'patient',
    'p-medicine':'patient','p-rxdecoder':'patient','p-profile':'patient',
    'p-sos':'patient','p-bloodbank':'patient','p-appointments':'patient','p-prescriptions':'patient',
  };
  Object.entries(tabPortal).forEach(([tabId, portal]) => {
    const tab = document.getElementById(tabId);
    if (!tab) return;
    const hdr = tab.querySelector('.page-hdr');
    if (!hdr) return;
    const btn = document.createElement('button');
    btn.className = 'btn btn-outline btn-sm page-back-btn';
    btn.setAttribute('data-portal', portal);
    btn.style.cssText = 'display:none;gap:6px;align-items:center;margin-right:10px;flex-shrink:0';
    btn.innerHTML = '<i class="fas fa-arrow-left"></i> Back';
    btn.addEventListener('click', () => goBack(portal));
    hdr.insertBefore(btn, hdr.firstChild);
  });
})();

/* AUTH TABS */
document.getElementById('tab-login').addEventListener('click', () => {
  document.getElementById('tab-login').classList.add('active'); document.getElementById('tab-signup').classList.remove('active');
  document.getElementById('form-login').classList.add('active'); document.getElementById('form-signup').classList.remove('active');
});
document.getElementById('tab-signup').addEventListener('click', () => {
  document.getElementById('tab-signup').classList.add('active'); document.getElementById('tab-login').classList.remove('active');
  document.getElementById('form-signup').classList.add('active'); document.getElementById('form-login').classList.remove('active');
});
document.getElementById('su-role').addEventListener('change', function() {
  document.getElementById('su-hosp-fields').classList.toggle('hidden', this.value !== 'hospital');
  document.getElementById('su-pat-fields').classList.toggle('hidden', this.value !== 'patient');
});

/* LOGIN ROLE TOGGLE: doctors log in with a Doctor ID (no self-signup / no email) */
document.getElementById('login-role').addEventListener('change', function() {
  const isDoctor = this.value === 'doctor';
  document.getElementById('login-email-wrap').classList.toggle('hidden', isDoctor);
  document.getElementById('login-doctor-id-wrap').classList.toggle('hidden', !isDoctor);
  document.getElementById('login-doctor-hint').classList.toggle('hidden', !isDoctor);
  document.getElementById('login-email').required = !isDoctor;
  document.getElementById('login-doctor-id').required = isDoctor;
});

/* SIGNUP */
document.getElementById('form-signup').addEventListener('submit', async e => {
  e.preventDefault();
  const email = document.getElementById('su-email').value.trim();
  const password = document.getElementById('su-password').value;
  const role = document.getElementById('su-role').value;
  const name = document.getElementById('su-name').value.trim();
  if (!role) { toast('Please select a role', 'error'); return; }
  spin(true);
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    const uid = cred.user.uid;
    let data = { name, email, role, createdAt: serverTimestamp() };
    if (role === 'hospital') {
      data.hospitalName = document.getElementById('su-hname').value.trim();
      data.address = document.getElementById('su-haddr').value.trim();
      data.specialties = document.getElementById('su-hspec').value.trim();
      data.contact = document.getElementById('su-hphone').value.trim();
      data.hours = document.getElementById('su-hhours').value.trim();
      data.gstNumber = document.getElementById('su-hgst').value.trim().toUpperCase();
      data.regNumber = document.getElementById('su-hreg').value.trim();
      // Validate GST format on signup
      const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (data.gstNumber && !gstRegex.test(data.gstNumber)) {
        toast('Invalid GST number format. Please check and try again.', 'error'); spin(false); return;
      }
      if (!data.regNumber) {
        toast('Clinical Establishment Registration Number is required for hospitals (GST is optional).', 'error'); spin(false); return;
      }
      data.verified = false; data.verificationStatus = 'not_submitted'; data.verificationRequested = false; data.description = '';
    } else {
      data.phone = document.getElementById('su-pphone').value.trim();
      data.dob = ''; data.blood = 'O+'; data.address = '';
    }
    await setDoc(doc(db, 'users', uid), data);
    toast('Account created! Welcome 🎉', 'success');
    e.target.reset();
    document.getElementById('su-hosp-fields').classList.add('hidden');
    document.getElementById('su-pat-fields').classList.add('hidden');
  } catch (err) { toast(err.message, 'error'); }
  spin(false);
});

/* LOGIN */
document.getElementById('form-login').addEventListener('submit', async e => {
  e.preventDefault();
  const password = document.getElementById('login-password').value;
  const role = document.getElementById('login-role').value;
  if (!role) { toast('Please select your role', 'error'); return; }

  if (role === 'doctor') {
    const doctorId = document.getElementById('login-doctor-id').value.trim();
    await handleDoctorLogin(doctorId, password);
    return;
  }

  const email = document.getElementById('login-email').value.trim();
  spin(true);
  try {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    const snap = await getDoc(doc(db, 'users', cred.user.uid));
    if (!snap.exists()) { await signOut(auth); toast('Account not found.', 'error'); spin(false); return; }
    if (snap.data().role !== role) { await signOut(auth); toast(`This account is a ${snap.data().role}, not ${role}.`, 'error'); spin(false); return; }
  } catch (err) { toast('Wrong email or password.', 'error'); }
  spin(false);
});

/* ── DOCTOR LOGIN ──
 * Doctors don't have their own Firebase Auth account or self-signup. A hospital
 * creates the doctor record (with an auto-generated Doctor ID + password) from
 * its "Doctors" tab. Here we look that record up across all hospitals' doctor
 * lists, and — critically — confirm the owning hospital is one of VeraCare's
 * verified hospitals before letting the doctor in. */
let DOC_SESSION = null;

async function handleDoctorLogin(doctorId, password) {
  doctorId = (doctorId || '').trim();
  password = (password || '').trim();
  if (!doctorId || !password) { toast('Enter your Doctor ID and password', 'error'); return; }
  spin(true);

  // ── DEMO LOGIN (for presentation/demo purposes) ──
  // Doctor ID: doc123  Password: 1234  -> logs straight in with sample data, no Firestore lookup.
  if (doctorId.toLowerCase() === 'doc123' && password === '1234') {
    const demoDoctor = {
      name: 'Dr. D. S. Rana', spec: 'Cardiologist & Chairman', qual: 'MBBS, DM (Cardiology), FACC, FESC',
      phone: '+91-98765-43210', email: 'ds.rana@sgrh.com',
      exp: '35', days: ['Mon','Tue','Wed','Thu','Fri'], timeStart: '09:00', timeEnd: '13:00',
      fee: '2000', photo: '', doctorId: 'doc123', password: '1234'
    };
    const demoHospital = {
      hospitalName: 'Sir Ganga Ram Hospital', address: 'Old Rajinder Nagar, New Delhi - 110060',
      contact: '+91-11-25750000', hours: '24/7 Emergency · OPD 8:00 AM – 5:00 PM', specialties: 'Cardiology, Gastroenterology, Neurosurgery, Rheumatology',
      regNumber: 'DL/CE/2011/002145',
      verified: true, role: 'hospital'
    };
    DOC_SESSION = { doctor: demoDoctor, doctorIdx: 0, hospitalId: 'demo_hospital', hospital: demoHospital };
    sessionStorage.setItem('vc_doctor_session', JSON.stringify(DOC_SESSION));
    document.getElementById('form-login').reset();
    showDoctorPortal();
    toast(`Welcome, ${demoDoctor.name}! 👋`, 'success');
    spin(false);
    return;
  }

  try {
    const snap = await getDocs(collection(db, 'hospital_doctors'));
    let foundDoctor = null, foundIdx = -1, foundHospId = null;
    snap.forEach(d => {
      const list = d.data().doctors || [];
      const idx = list.findIndex(dr =>
        (dr.doctorId || '').trim().toLowerCase() === doctorId.toLowerCase() &&
        (dr.password || '').trim() === password
      );
      if (idx > -1) { foundDoctor = list[idx]; foundIdx = idx; foundHospId = d.id; }
    });
    if (!foundDoctor) { toast('Invalid Doctor ID or password.', 'error'); spin(false); return; }

    const hospSnap = await getDoc(doc(db, 'users', foundHospId));
    if (!hospSnap.exists() || hospSnap.data().role !== 'hospital') {
      toast('Could not find your hospital record.', 'error'); spin(false); return;
    }
    const hospData = hospSnap.data();
    if (!hospData.verified) {
      toast('Your hospital is not yet a verified VeraCare hospital, so doctor login is disabled.', 'error');
      spin(false); return;
    }

    DOC_SESSION = { doctor: foundDoctor, doctorIdx: foundIdx, hospitalId: foundHospId, hospital: hospData };
    sessionStorage.setItem('vc_doctor_session', JSON.stringify(DOC_SESSION));
    document.getElementById('form-login').reset();
    showDoctorPortal();
    toast(`Welcome, Dr. ${foundDoctor.name}! 👋`, 'success');
  } catch (err) {
    console.error(err);
    toast('Doctor login failed. Please try again.', 'error');
  }
  spin(false);
}
window.handleDoctorLogin = handleDoctorLogin;

function showDoctorPortal() {
  if (!DOC_SESSION) return;
  const dr = DOC_SESSION.doctor, hosp = DOC_SESSION.hospital;
  const drName = /^dr\.?\s/i.test(dr.name || '') ? dr.name : `Dr. ${dr.name || ''}`;
  document.getElementById('doc-name').textContent = drName;
  document.getElementById('doc-spec').textContent = dr.spec || '';
  document.getElementById('doc-qual').textContent = dr.qual || '';
  document.getElementById('doc-login-id').textContent = dr.doctorId || '-';
  const photoEl = document.getElementById('doc-photo');
  if (dr.photo) { photoEl.innerHTML = `<img src="${dr.photo}" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`; }
  else { photoEl.innerHTML = '<i class="fas fa-user-md"></i>'; }
  document.getElementById('doc-phone').textContent = dr.phone || 'Not provided';
  document.getElementById('doc-email').textContent = dr.email || 'Not provided';
  document.getElementById('doc-exp').textContent = dr.exp ? `${dr.exp} years experience` : 'Not provided';
  document.getElementById('doc-days').textContent = (dr.days && dr.days.length) ? dr.days.join(', ') : 'Not set';
  document.getElementById('doc-time').textContent = (dr.timeStart && dr.timeEnd) ? `${dr.timeStart} – ${dr.timeEnd}` : 'Not set';
  document.getElementById('doc-fee').textContent = dr.fee ? `₹${dr.fee} consultation fee` : 'Not set';

  document.getElementById('doc-hosp-name').textContent = hosp.hospitalName || '-';
  document.getElementById('doc-hosp-license').textContent = hosp.regNumber || 'Not provided';
  document.getElementById('doc-hosp-addr').textContent = hosp.address || '-';
  document.getElementById('doc-hosp-phone').textContent = hosp.contact || '-';
  document.getElementById('doc-hosp-hours').textContent = hosp.hours || '-';
  document.getElementById('doc-hosp-spec').textContent = hosp.specialties || '-';

  // Greeting header
  const hr = new Date().getHours();
  const greeting = hr < 12 ? 'Good Morning' : hr < 17 ? 'Good Afternoon' : 'Good Evening';
  document.getElementById('doc-greet-name').textContent = `${greeting}, ${drName} 👋`;
  document.getElementById('doc-greet-spec').textContent = dr.spec || 'Doctor';
  document.getElementById('doc-greet-hosp').textContent = hosp.hospitalName || '-';

  showPage('page-doctor');
  loadDoctorDashboard();
}
window.showDoctorPortal = showDoctorPortal;

/* ===== DOCTOR DASHBOARD: overview, today's appointments, consultation requests ===== */
function _todayStr() { return new Date().toLocaleDateString(); }

// Demo/mock data used when no real Firestore appointments exist for this doctor's hospital.
const DEMO_DOC_TODAY = [
  { id: 'ddt1', time: '09:00 AM', patient: 'Aarav Sharma', type: 'In-person', status: 'confirmed', priority: 'high',
    report: { age: 52, gender: 'Male', complaint: 'Chest tightness & breathlessness on exertion', diagnosis: 'Stable Angina', vitals: 'BP 138/88 mmHg · Pulse 78 bpm · SpO2 97%', medicines: ['Tab. Ecosprin AV 75', 'Tab. Metoprolol 25mg (OD)', 'Tab. Atorvastatin 20mg (HS)'], notes: 'ECG and Echo advised. Review in 2 weeks with reports.', lastVisit: '24 Feb 2025',
      labs: [
        { test: 'Total Cholesterol', unit: 'mg/dL', range: [125,200], previous: 220, current: 245 },
        { test: 'LDL Cholesterol', unit: 'mg/dL', range: [0,100], previous: 140, current: 162 },
        { test: 'Hemoglobin (Hb)', unit: 'g/dL', range: [13,17], previous: 13.5, current: 13.2 },
        { test: 'Fasting Blood Sugar', unit: 'mg/dL', range: [70,100], previous: 98, current: 110 },
      ] } },
  { id: 'ddt2', time: '10:00 AM', patient: 'Priya Mehta', type: 'Video', status: 'confirmed', priority: 'normal',
    report: { age: 45, gender: 'Female', complaint: 'Routine cardiology check-up, family history of CAD', diagnosis: 'Borderline Hypertension', vitals: 'BP 132/84 mmHg · Pulse 74 bpm · SpO2 99%', medicines: ['Tab. Telmisartan 20mg (OD)'], notes: 'Advised low-salt diet, brisk walk 30 mins/day. Lipid profile ordered.', lastVisit: '10 Feb 2025',
      labs: [
        { test: 'BP Systolic', unit: 'mmHg', range: [90,120], previous: 128, current: 132 },
        { test: 'Fasting Blood Sugar', unit: 'mg/dL', range: [70,100], previous: 92, current: 96 },
        { test: 'Total Cholesterol', unit: 'mg/dL', range: [125,200], previous: 195, current: 208 },
        { test: 'Creatinine', unit: 'mg/dL', range: [0.6,1.1], previous: 0.8, current: 0.8 },
      ] } },
  { id: 'ddt3', time: '11:30 AM', patient: 'Rahul Verma', type: 'In-person', status: 'confirmed', priority: 'followup',
    report: { age: 60, gender: 'Male', complaint: 'Follow-up post angioplasty', diagnosis: 'Post-PTCA (LAD stent) — stable', vitals: 'BP 126/80 mmHg · Pulse 70 bpm · SpO2 98%', medicines: ['Tab. Clopidogrel 75mg (OD)', 'Tab. Ecosprin 75mg (OD)', 'Tab. Rosuvastatin 10mg (HS)'], notes: 'Doing well. Continue DAPT for 12 months. Next review after 1 month.', lastVisit: '02 Jan 2025',
      labs: [
        { test: 'LDL Cholesterol', unit: 'mg/dL', range: [0,100], previous: 110, current: 92 },
        { test: 'Hemoglobin (Hb)', unit: 'g/dL', range: [13,17], previous: 13.8, current: 13.6 },
        { test: 'Platelet Count', unit: 'x10³/µL', range: [150,450], previous: 250, current: 210 },
        { test: 'BP Systolic', unit: 'mmHg', range: [90,120], previous: 130, current: 126 },
      ] } },
  { id: 'ddt4', time: '12:15 PM', patient: 'Sneha Patil', type: 'Video', status: 'pending', priority: 'emergency',
    report: { age: 34, gender: 'Female', complaint: 'Palpitations and occasional dizziness', diagnosis: 'Suspected SVT — under evaluation', vitals: 'BP 118/76 mmHg · Pulse 96 bpm · SpO2 99%', medicines: ['Tab. Metoprolol 25mg (SOS)'], notes: '24-hr Holter monitoring advised before final diagnosis.', lastVisit: 'New patient',
      labs: [
        { test: 'Hemoglobin (Hb)', unit: 'g/dL', range: [12,15.5], previous: 12.1, current: 9.8 },
        { test: 'Ferritin', unit: 'ng/mL', range: [20,200], previous: 45, current: 18 },
        { test: 'TSH', unit: 'µIU/mL', range: [0.4,4.0], previous: 2.1, current: 2.4 },
      ] } },
  { id: 'ddt5', time: '02:00 PM', patient: 'Karan Joshi', type: 'In-person', status: 'pending', priority: 'high',
    report: { age: 58, gender: 'Male', complaint: 'Uncontrolled BP despite medication', diagnosis: 'Resistant Hypertension', vitals: 'BP 156/98 mmHg · Pulse 82 bpm · SpO2 97%', medicines: ['Tab. Amlodipine 10mg (OD)', 'Tab. Telmisartan 40mg (OD)', 'Tab. Chlorthalidone 12.5mg (OD)'], notes: 'Dosage revised. Kidney function test and renal doppler advised.', lastVisit: '18 Jan 2025',
      labs: [
        { test: 'Creatinine', unit: 'mg/dL', range: [0.6,1.3], previous: 0.9, current: 1.4 },
        { test: 'Potassium', unit: 'mmol/L', range: [3.5,5.0], previous: 4.0, current: 5.2 },
        { test: 'BP Systolic', unit: 'mmHg', range: [90,120], previous: 148, current: 156 },
      ] } },
  { id: 'ddt6', time: '04:30 PM', patient: 'Anjali Nair', type: 'Video', status: 'completed', priority: 'normal',
    report: { age: 41, gender: 'Female', complaint: 'Annual cardiac wellness check-up', diagnosis: 'Normal — no significant findings', vitals: 'BP 118/78 mmHg · Pulse 72 bpm · SpO2 99%', medicines: ['None prescribed'], notes: 'ECG and lipid profile normal. Advised routine follow-up after 1 year.', lastVisit: '15 Feb 2024',
      labs: [
        { test: 'Hemoglobin (Hb)', unit: 'g/dL', range: [12,15.5], previous: 13.0, current: 13.1 },
        { test: 'Total Cholesterol', unit: 'mg/dL', range: [125,200], previous: 180, current: 175 },
        { test: 'Fasting Blood Sugar', unit: 'mg/dL', range: [70,100], previous: 88, current: 90 },
      ] } },
];
let DOC_TODAY_EXTRA = []; // requests accepted during this session get pushed here
const DEMO_DOC_REQUESTS = [
  { id: 'ddr1', patient: 'Vikram Singh', requestedFor: 'Today, 4:00 PM', type: 'Video' },
  { id: 'ddr2', patient: 'Neha Kapoor', requestedFor: 'Today, 5:30 PM', type: 'In-person' },
  { id: 'ddr3', patient: 'Rohan Malhotra', requestedFor: 'Tomorrow, 9:30 AM', type: 'Video' },
  { id: 'ddr4', patient: 'Divya Iyer', requestedFor: 'Tomorrow, 11:00 AM', type: 'In-person' },
  { id: 'ddr5', patient: 'Amit Khanna', requestedFor: 'Tomorrow, 3:00 PM', type: 'Video' },
  { id: 'ddr6', patient: 'Pooja Reddy', requestedFor: 'Day after, 10:00 AM', type: 'In-person' },
];
let DOC_REQUESTS_REMOVED = new Set();
let DOC_HIDDEN_TODAY = new Set();   // appointments declined / moved during this session (demo data)
let DOC_UPCOMING_EXTRA = 0;         // demo appointments rescheduled to a later date
const DOC_COMPLETED_BASE = 12;
const DOC_UPCOMING_BASE = 5;

async function _fetchRealDoctorAppts() {
  if (!DOC_SESSION || !DOC_SESSION.hospitalId || DOC_SESSION.hospitalId === 'demo_hospital') return [];
  try {
    const raw = await getDocs(collection(db, 'appointments'));
    return raw.docs
      .filter(d => d.data().hospitalId === DOC_SESSION.hospitalId && _apptVisibleToDoctor(d.data()))
      .map(d => ({ id: d.id, ...d.data(), _real: true }));
  } catch (e) { return []; }
}

async function _computeDoctorData() {
  const real = await _fetchRealDoctorAppts();
  const today = _todayStr();

  const realToday = real.filter(a => a.date === today && a.status !== 'rejected');
  const realFuturePending = real.filter(a => a.date !== today && (a.status === 'pending' || !a.status));
  const realCompleted = real.filter(a => a.status === 'completed').length;
  const realUpcoming = real.filter(a => a.date !== today && a.status === 'confirmed').length;

  const todayItems = [
    ...DEMO_DOC_TODAY,
    ...DOC_TODAY_EXTRA,
    ...realToday.map(a => ({
      id: a.id, time: a.timeSlot || '-', patient: a.patientName || 'Patient',
      type: /video/i.test(a.purpose || '') ? 'Video' : 'In-person',
      status: a.status || 'pending',
      priority: a.priority || (/emergency/i.test(a.purpose || '') ? 'emergency' : /follow[- ]?up/i.test(a.purpose || '') ? 'followup' : 'normal'),
      _real: true, _raw: a
    }))
  ].filter(i => !DOC_HIDDEN_TODAY.has(i.id));

  const requestItems = [
    ...DEMO_DOC_REQUESTS.filter(r => !DOC_REQUESTS_REMOVED.has(r.id)),
    ...(() => {
      // One card per patient: repeat requests from the same person are merged into the first one
      const seen = new Map();
      realFuturePending.forEach(a => {
        const key = String(a.patientEmail || a.patientName || a.id).trim().toLowerCase();
        if (seen.has(key)) { seen.get(key)._dupIds.push(a.id); return; }
        seen.set(key, {
          id: a.id, patient: a.patientName || 'Patient',
          requestedFor: `${a.date || ''}, ${a.timeSlot || ''}`,
          type: /video/i.test(a.purpose || '') ? 'Video' : 'In-person', _real: true, _dupIds: []
        });
      });
      return [...seen.values()];
    })()
  ];

  return { todayItems, requestItems, realCompleted, realUpcoming };
}

async function loadDoctorDashboard() {
  const { todayItems, requestItems, realCompleted, realUpcoming } = await _computeDoctorData();
  renderDoctorOverview(todayItems, requestItems, realCompleted, realUpcoming);
  renderDoctorTodayAppts(todayItems);
  renderDoctorRequests(requestItems);
  renderFollowupDue();
  renderReferralsList();
  _lastRequestItems = requestItems;
  refreshDoctorNotifications(todayItems, requestItems);
}
window.loadDoctorDashboard = loadDoctorDashboard;

function renderDoctorOverview(todayItems, requestItems, realCompleted, realUpcoming) {
  const pendingCount = todayItems.filter(i => i.status === 'pending').length + requestItems.length;
  document.getElementById('doc-ov-today').textContent = todayItems.length;
  document.getElementById('doc-ov-pending').textContent = pendingCount;
  document.getElementById('doc-ov-completed').textContent = DOC_COMPLETED_BASE + realCompleted;
  document.getElementById('doc-ov-upcoming').textContent = DOC_UPCOMING_BASE + DOC_UPCOMING_EXTRA + realUpcoming;
}

/* ===== EMERGENCY PATIENT PRIORITY QUEUE ===== */
const PRIORITY_META = {
  emergency: { label: 'Emergency', icon: '🚨', rank: 0, cls: 'prio-emergency' },
  high:      { label: 'High Priority', icon: '🔴', rank: 1, cls: 'prio-high' },
  normal:    { label: 'Normal', icon: '🟡', rank: 2, cls: 'prio-normal' },
  followup:  { label: 'Follow-up', icon: '🟢', rank: 3, cls: 'prio-followup' },
};
let docPriorityFilter = 'all';
let CURRENT_DOCTOR_TODAY_ITEMS = [];

function _prioMeta(p) { return PRIORITY_META[p] || PRIORITY_META.normal; }

// Stable-sorts so the most urgent patients always surface first automatically
function _sortByPriority(items) {
  return [...items].sort((a, b) => _prioMeta(a.priority).rank - _prioMeta(b.priority).rank);
}

function _updateEmergencyBanner(items) {
  const banner = document.getElementById('doc-emergency-banner');
  if (!banner) return;
  const activeEmergencies = items.filter(i => i.priority === 'emergency' && i.status !== 'completed');
  if (!activeEmergencies.length) { banner.classList.remove('show'); banner.innerHTML = ''; return; }
  const names = activeEmergencies.map(i => i.patient).join(', ');
  banner.innerHTML = `<i class="fas fa-triangle-exclamation"></i> ${activeEmergencies.length} Emergency patient${activeEmergencies.length > 1 ? 's' : ''} waiting — see ${names} first.`;
  banner.classList.add('show');
}

function setAppointmentPriority(it, priority) {
  it.priority = priority;
  if (it._real) {
    updateDoc(doc(db, 'appointments', it.id), { priority }).catch(() => {});
  } else {
    const d = DEMO_DOC_TODAY.find(x => x.id === it.id) || DOC_TODAY_EXTRA.find(x => x.id === it.id);
    if (d) d.priority = priority;
  }
}

function renderDoctorTodayAppts(items) {
  CURRENT_DOCTOR_TODAY_ITEMS = items;
  const list = document.getElementById('doc-today-list');
  _updateEmergencyBanner(items);
  const sorted = _sortByPriority(items);
  const filtered = docPriorityFilter === 'all' ? sorted : sorted.filter(i => (i.priority || 'normal') === docPriorityFilter);
  if (!filtered.length) { list.innerHTML = `<p style="color:var(--gray)">No ${docPriorityFilter === 'all' ? '' : _prioMeta(docPriorityFilter).label.toLowerCase() + ' '}appointments today.</p>`; return; }
  list.innerHTML = '';
  filtered.forEach(it => {
    const priority = it.priority || 'normal';
    const pm = _prioMeta(priority);
    const row = document.createElement('div');
    row.className = `doc-appt-row ${pm.cls} ${it.status === 'pending' ? 'pending' : it.status === 'completed' ? 'completed' : ''}`;
    const typeClass = it.type === 'Video' ? 'video' : 'in-person';
    const typeIcon = it.type === 'Video' ? 'fa-video' : 'fa-hospital-user';
    let actionHtml = '';
    if (it.status === 'pending') actionHtml = `<button class="btn btn-secondary btn-sm doc-accept-today-btn" data-id="${it.id}" data-real="${!!it._real}"><i class="fas fa-check"></i> Accept</button>`;
    else if (it.status === 'confirmed' && it.type === 'Video') actionHtml = `<button class="btn btn-secondary btn-sm doc-join-btn" data-id="${it.id}"><i class="fas fa-video"></i> Join</button>`;
    const rp = it.report || {};
    const sub = [rp.age ? rp.age + ' yrs' : '', rp.gender || '', rp.complaint || ''].filter(Boolean).join(' · ');
    row.innerHTML = `
      <div class="doc-appt-time"><i class="fas fa-clock"></i> ${_esc(it.time)}</div>
      <div class="doc-appt-patient">
        <span class="doc-appt-avatar">${_esc((it.patient || '?').charAt(0))}</span>
        <div class="doc-appt-who"><span class="doc-appt-name">${_esc(it.patient)}</span>${sub ? `<span class="doc-appt-sub">${_esc(sub)}</span>` : ''}</div>
      </div>
      <div class="doc-appt-meta">
        <span class="prio-badge ${pm.cls}">${pm.icon} ${pm.label}</span>
        <span class="doc-type-badge ${typeClass}"><i class="fas ${typeIcon}"></i> ${_esc(it.type)}</span>
        <span class="status ${it.status}">${it.status}</span>
      </div>
      <div class="doc-appt-actions"><button class="btn btn-outline btn-sm doc-details-btn" data-id="${it.id}">View Details <i class="fas fa-arrow-right"></i></button></div>`;
    list.appendChild(row);

    row.querySelector('.doc-details-btn').addEventListener('click', e => { e.stopPropagation(); openPatientReportModal(it); });
    row.addEventListener('click', e => { if (!e.target.closest('button')) openPatientReportModal(it); });
    row.querySelector('.doc-join-btn')?.addEventListener('click', () => {
      openVideoCall({ portal: 'hospital', peerName: it.patient, purpose: 'Consultation', date: _todayStr(), time: it.time });
    });
    row.querySelector('.doc-view-btn')?.addEventListener('click', () => {
      toast(`${it.patient} — ${it.type} appointment at ${it.time}`, 'info');
    });
    row.querySelector('.doc-accept-today-btn')?.addEventListener('click', async (e) => {
      const isReal = e.currentTarget.dataset.real === 'true';
      if (isReal) {
        spin(true);
        try { await updateDoc(doc(db, 'appointments', it.id), { status: 'confirmed' }); }
        catch (err) { toast('Error accepting appointment', 'error'); spin(false); return; }
        spin(false);
      } else {
        const d = DEMO_DOC_TODAY.find(x => x.id === it.id) || DOC_TODAY_EXTRA.find(x => x.id === it.id);
        if (d) d.status = 'confirmed';
      }
      toast('Appointment accepted ✅', 'success');
      loadDoctorDashboard();
    });
  });
}

document.querySelectorAll('.prio-filter-chip').forEach(btn => {
  btn.addEventListener('click', () => {
    docPriorityFilter = btn.dataset.prio;
    document.querySelectorAll('.prio-filter-chip').forEach(b => b.classList.toggle('active', b === btn));
    renderDoctorTodayAppts(CURRENT_DOCTOR_TODAY_ITEMS);
  });
});


/* ===== FOLLOW-UP AUTOMATION (set from patient report modal, tracked on doctor dashboard) ===== */
const FOLLOWUP_LABELS = { 7: '7 days', 15: '15 days', 30: '1 month' };

function _addDays(date, days) { const d = new Date(date); d.setDate(d.getDate() + days); return d; }

// Demo follow-ups (relative to real "today" so overdue/due-today items always show live)
let DOC_FOLLOWUPS = [
  { id: 'ddt1', patient: 'Aarav Sharma', days: 15, setDate: _addDays(new Date(), -17), dueDate: _addDays(new Date(), -2), reminderSent: false, completed: false },
  { id: 'ddt3', patient: 'Rahul Verma', days: 30, setDate: _addDays(new Date(), -30), dueDate: new Date(), reminderSent: false, completed: false },
  { id: 'ddt6', patient: 'Anjali Nair', days: 7, setDate: _addDays(new Date(), -2), dueDate: _addDays(new Date(), 5), reminderSent: false, completed: false },
];

function setFollowup(it, days) {
  const dueDate = _addDays(new Date(), days);
  let f = DOC_FOLLOWUPS.find(x => x.id === it.id);
  if (f) { f.days = days; f.patient = it.patient; f.setDate = new Date(); f.dueDate = dueDate; f.reminderSent = false; f.completed = false; }
  else { f = { id: it.id, patient: it.patient, days, setDate: new Date(), dueDate, reminderSent: false, completed: false }; DOC_FOLLOWUPS.push(f); }
  return f;
}
window.setFollowup = setFollowup;

function _followupStatusHtml(f) {
  if (!f) return '';
  const dateStr = new Date(f.dueDate).toLocaleDateString();
  const label = FOLLOWUP_LABELS[f.days] || f.days + ' days';
  return `<i class="fas fa-calendar-check"></i> Follow-up set (${label}) — due ${dateStr}`;
}

function renderFollowupDue() {
  const listEl = document.getElementById('followup-due-list');
  const badgeEl = document.getElementById('followup-due-count-badge');
  if (!listEl) return;

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const due = DOC_FOLLOWUPS.filter(f => !f.completed && new Date(f.dueDate).setHours(0, 0, 0, 0) <= today.getTime());
  due.sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));

  // System automatically sends the reminder the moment a follow-up becomes due
  let autoSentCount = 0;
  due.forEach(f => { if (!f.reminderSent) { f.reminderSent = true; autoSentCount++; } });

  if (badgeEl) {
    if (due.length) { badgeEl.style.display = 'inline-flex'; badgeEl.textContent = due.length + ' Due'; }
    else badgeEl.style.display = 'none';
  }

  if (!due.length) {
    listEl.innerHTML = '<p style="color:var(--gray)">No follow-ups due right now.</p>';
  } else {
    listEl.innerHTML = '';
    due.forEach(f => {
      const dueMid = new Date(f.dueDate); dueMid.setHours(0, 0, 0, 0);
      const diffDays = Math.round((today - dueMid) / 86400000);
      const overdue = diffDays > 0;
      const row = document.createElement('div');
      row.className = `lab-row ${overdue ? 'abnormal' : 'normal'}`;
      row.innerHTML = `
        <div class="doc-appt-patient" style="flex:1;min-width:180px">
          <span class="doc-appt-avatar">${(f.patient || '?').charAt(0)}</span>
          <span class="doc-appt-name">${f.patient}</span>
        </div>
        <div class="doc-appt-meta">
          <span class="status ${overdue ? 'pending' : 'confirmed'}">${overdue ? '⏰ Overdue by ' + diffDays + 'd' : '📅 Due Today'}</span>
          <span class="status verified" style="font-size:.76rem"><i class="fas fa-paper-plane"></i> Reminder Sent</span>
          <button class="btn btn-outline btn-sm followup-done-btn" data-id="${f.id}"><i class="fas fa-check-circle"></i> Mark Done</button>
        </div>`;
      listEl.appendChild(row);
      row.querySelector('.followup-done-btn').addEventListener('click', () => {
        f.completed = true;
        toast(`Follow-up marked complete for ${f.patient} ✅`, 'success');
        renderFollowupDue();
      });
    });
  }

  if (autoSentCount) toast(`🔔 Follow-up reminder auto-sent to ${autoSentCount} patient${autoSentCount > 1 ? 's' : ''}`, 'info');
}
window.renderFollowupDue = renderFollowupDue;

/* ===== SMART SPECIALIST REFERRAL ===== */
const REFERRAL_SPECIALISTS = [
  { name: 'Dr. Sameer Kulkarni', spec: 'Nephrologist' },
  { name: 'Dr. Ritu Bhatia', spec: 'Endocrinologist' },
  { name: 'Dr. Arjun Nair', spec: 'Neurologist' },
  { name: 'Dr. Fatima Sheikh', spec: 'Pulmonologist' },
  { name: 'Dr. Manav Chopra', spec: 'Orthopedic Surgeon' },
  { name: 'Dr. Kavya Iyengar', spec: 'Cardiac Surgeon' },
];

/* ===== REFERRAL COMMAND CENTER (data + helpers) ===== */
const REF_SLA_HOURS = { urgent: 6, routine: 48 };   // response SLA in hours
const REF_STEPS = [
  { key: 'created',   label: 'Created',                       icon: 'fa-file-circle-plus' },
  { key: 'sent',      label: 'Sent',                          icon: 'fa-paper-plane' },
  { key: 'viewed',    label: 'Received by specialist',        icon: 'fa-inbox' },
  { key: 'accepted',  label: 'Accepted',                      icon: 'fa-handshake' },
  { key: 'booked',    label: 'Appointment scheduled',         icon: 'fa-calendar-check' },
  { key: 'consulted', label: 'Consultation completed',        icon: 'fa-user-doctor' },
  { key: 'followup',  label: 'Follow-up',                     icon: 'fa-clipboard-check' },
];
// Stage SLAs (hours): how long a referral may sit while WE are waiting for this step, measured from the step named in `from`.
const REF_STAGES = {
  viewed:    { from: 'sent',      urgent: 3,  routine: 24,  awaiting: 'specialist to receive it' },
  accepted:  { from: 'sent',      urgent: 6,  routine: 48,  awaiting: 'specialist to accept' },
  booked:    { from: 'accepted',  urgent: 12, routine: 72,  awaiting: 'appointment to be scheduled' },
  consulted: { from: 'booked',    urgent: 48, routine: 168, awaiting: 'consultation to be completed' },
  followup:  { from: 'consulted', urgent: 72, routine: 168, awaiting: 'follow-up to be arranged' },
};
// Responsible staff (demo directory) — each referral has an owner who gets the overdue alerts; level-2 alerts escalate to the supervisor.
const REF_STAFF = [
  { name: 'Priya Menon',  role: 'Referral Coordinator' },
  { name: 'Anil Desai',   role: 'Front Desk' },
  { name: 'Sr. Kavita Rao', role: 'Nursing In-charge' },
];
const REF_ESCALATE_TO = { name: 'Dr. In-charge', role: 'Referral Supervisor' };
const _hAgo = h => new Date(Date.now() - h * 3600000);
const _ev = (type, h, note) => ({ type, ts: _hAgo(h), note: note || '' });


/* ===== PATIENT BARRIER CATALOG (India-focused; start with the 5 most common) ===== */
const REF_BARRIERS = {
  late_appt: { icon: 'fa-calendar-times', short: 'Late appointment', en: 'Specialist appointment is too far away', hi: 'स्पेशलिस्ट का अपॉइंटमेंट बहुत देर से मिल रहा है',
    task: 'Call the specialist office for an earlier / cancellation slot; offer an alternate specialist if the wait is long.',
    msg: { en: 'Hello {p}, we are trying to get you an earlier appointment with {s}. Our staff will call you soon. If a sooner slot opens, we will message you.',
           hi: 'नमस्ते {p}, हम {s} के साथ आपका जल्दी का अपॉइंटमेंट दिलाने की कोशिश कर रहे हैं। हमारा स्टाफ़ जल्द ही आपको कॉल करेगा। जल्दी की तारीख़ मिलते ही हम आपको मैसेज करेंगे।' } },
  distance: { icon: 'fa-road', short: 'Far / travel difficult', en: 'Hospital is far or travel is difficult', hi: 'अस्पताल दूर है या आने-जाने में मुश्किल है',
    task: 'Call the patient: look for a nearer centre, help plan travel and, where suitable, arrange a phone/video consult.',
    msg: { en: 'Hello {p}, we know travelling to {s} is difficult for you. Our staff will help you plan the trip, check a nearer centre, or see if some visits can be done by phone or video. Please wait for our call.',
           hi: 'नमस्ते {p}, हम समझते हैं कि {s} तक जाना आपके लिए मुश्किल है। हमारा स्टाफ़ यात्रा की योजना बनाने, नज़दीकी केंद्र ढूँढने या कुछ विज़िट फ़ोन/वीडियो पर कराने में मदद करेगा। कृपया हमारे कॉल का इंतज़ार करें।' } },
  cost: { icon: 'fa-rupee-sign', short: 'Cost worry', en: 'Patient is worried about cost', hi: 'मरीज़ को ख़र्च की चिंता है',
    task: 'Financial counselling call: explain the estimate and check eligibility for a government health scheme or hospital financial aid.',
    msg: { en: 'Hello {p}, if cost is a worry, please tell us. Our staff will explain the estimated charges and check whether a government health scheme or hospital financial help can apply to you. Please do not skip your visit because of cost.',
           hi: 'नमस्ते {p}, अगर इलाज के ख़र्च की चिंता है तो हमें बताइए। हमारा स्टाफ़ अनुमानित ख़र्च समझाएगा और देखेगा कि कोई सरकारी स्वास्थ्य योजना या अस्पताल की आर्थिक मदद आपके लिए मिल सकती है या नहीं। ख़र्च की वजह से अपनी विज़िट न छोड़ें।' } },
  instructions: { icon: 'fa-comment-dots', short: 'Instructions unclear', en: 'Patient did not understand the instructions', hi: 'मरीज़ को निर्देश समझ नहीं आए',
    task: 'Call the patient and explain the next steps in their language; ask them to repeat back (teach-back).',
    msg: { en: 'Hello {p}. Simple steps: 1) Go to {s} on your appointment day. 2) Carry your ID, old reports and medicines. 3) If anything is unclear, call us and we will explain again.',
           hi: 'नमस्ते {p}। आसान स्टेप: 1) अपॉइंटमेंट के दिन {s} के पास जाएँ। 2) अपना पहचान पत्र, पुरानी रिपोर्ट और दवाइयाँ साथ लें। 3) कुछ समझ न आए तो हमें कॉल करें, हम फिर से समझा देंगे।' } },
  no_digital: { icon: 'fa-mobile-alt', short: 'No smartphone / internet', en: 'No internet or smartphone access', hi: 'इंटरनेट या स्मार्टफ़ोन उपलब्ध नहीं है',
    task: 'Switch to phone-call follow-up: book and confirm by call, share updates by plain SMS, point the patient to the hospital help desk.',
    msg: { en: 'Hello {p}, you do not need a smartphone or internet. Our staff will call you with appointment details and follow-up. You can also visit the hospital help desk. We will send updates by normal SMS.',
           hi: 'नमस्ते {p}, आपको स्मार्टफ़ोन या इंटरनेट की ज़रूरत नहीं है। अपॉइंटमेंट और फ़ॉलो-अप की जानकारी के लिए हमारा स्टाफ़ आपको कॉल करेगा। आप अस्पताल के हेल्प डेस्क पर भी आ सकते हैं। हम साधारण SMS से अपडेट भेजेंगे।' } },
};
const REF_REMINDER_MSG = {
  en: 'Reminder: {p}, you have a referral visit with {s}. Please carry your reports and ID. If you cannot attend or need help reaching, call us and we will help.',
  hi: 'याद दिलाना: {p}, {s} के साथ आपकी रेफ़रल विज़िट है। कृपया अपनी रिपोर्ट और पहचान पत्र साथ लाएँ। अगर आप नहीं आ सकते या पहुँचने में मदद चाहिए तो हमें कॉल करें, हम मदद करेंगे।',
};
const _BAR_LANG = { hi: 'Hindi', en: 'English' };
let _barSeq = 0;
// kind: 'sms' | 'staff' | 'resolved'
function _bar(key, hAgo, note, status, assists) {
  return { id: 'bar' + (++_barSeq), key, ts: _hAgo(hAgo), note: note || '', status: status || 'open',
    assists: (assists || []).map(a => ({ kind: a[0], ts: _hAgo(a[1]), lang: a[2] || null })) };
}

// Demo referrals so the dashboard shows every state live
let DOC_REFERRALS = [
  { id: 'refseed1', patientId: 'ddt5', patient: 'Karan Joshi', specialist: 'Dr. Sameer Kulkarni', specialization: 'Nephrologist', urgency: 'urgent',
    reason: 'Rising creatinine and hyperkalemia alongside resistant hypertension — needs nephrology evaluation.', summary: null, sentDate: _hAgo(9), status: 'pending',
    events: [_ev('sent', 9)] },
  { id: 'refseed2', patientId: 'seed-2', patient: 'Meena Kapoor', specialist: 'Dr. Kavya Iyengar', specialization: 'Cardiac Surgeon', urgency: 'urgent',
    reason: 'Severe triple-vessel disease on angiography, unstable angina — surgical opinion needed.', summary: null, sentDate: _hAgo(2), status: 'pending',
    events: [_ev('sent', 2)] },
  { id: 'refseed3', lang: 'hi', barriers: [_bar('cost', 26, 'Worried about insulin cost and monthly visits', 'open', [['sms', 25, 'hi']])], patientId: 'seed-3', patient: 'Rohit Verma', specialist: 'Dr. Ritu Bhatia', specialization: 'Endocrinologist', urgency: 'routine',
    reason: 'HbA1c 9.4% despite dual therapy — insulin initiation review.', summary: null, sentDate: _hAgo(30), status: 'accepted',
    events: [_ev('sent', 30), _ev('viewed', 28), _ev('accepted', 26, 'Please bring last 3 months glucose log.'), _ev('booked', 20, 'Booked for next OPD slot.')] },
  { id: 'refseed4', lang: 'hi', barriers: [_bar('distance', 100, 'Lives far from the hospital; needs help reaching the MRI centre', 'open', [])], patientId: 'seed-4', patient: 'Sunita Devi', specialist: 'Dr. Arjun Nair', specialization: 'Neurologist', urgency: 'urgent',
    reason: 'Recurrent episodes of transient weakness on left side — rule out TIA.', summary: null, sentDate: _hAgo(130), status: 'accepted',
    events: [_ev('sent', 130), _ev('viewed', 129.7), _ev('accepted', 129.5), _ev('booked', 126), _ev('consulted', 80, 'MRI brain advised.')] },
  { id: 'refseed5', patientId: 'seed-5', patient: 'Amit Sharma', specialist: 'Dr. Manav Chopra', specialization: 'Orthopedic Surgeon', urgency: 'routine',
    reason: 'Chronic lower back pain with radiculopathy, not responding to physiotherapy.', summary: null, sentDate: _hAgo(72), status: 'rejected',
    events: [_ev('sent', 72), _ev('viewed', 60), _ev('rejected', 58, 'Outside specialty — please refer to a spine surgeon.')] },
  { id: 'refseed6', lang: 'en', barriers: [_bar('instructions', 110, 'Unsure what to bring', 'resolved', [['sms', 108, 'en'], ['resolved', 100]])], patientId: 'seed-6', patient: 'Farhan Ali', specialist: 'Dr. Fatima Sheikh', specialization: 'Pulmonologist', urgency: 'routine',
    reason: 'Persistent cough for 6 weeks, abnormal chest X-ray.', summary: null, sentDate: _hAgo(120), status: 'completed',
    events: [_ev('sent', 120), _ev('viewed', 118), _ev('accepted', 115), _ev('booked', 100), _ev('consulted', 96), _ev('followup', 90, 'Report shared back: mild bronchiectasis, inhaler started. Review in 4 weeks.')] },
  { id: 'refseed7', lang: 'hi', barriers: [_bar('no_digital', 55, 'Keypad phone only', 'open', [['staff', 40]]), _bar('late_appt', 50, 'Specialist OPD is booked weeks ahead', 'open', [])], patientId: 'seed-7', patient: 'Pooja Nair', specialist: 'Dr. Ritu Bhatia', specialization: 'Endocrinologist', urgency: 'routine',
    reason: 'Thyroid nodule with elevated TSH — endocrine opinion requested.', summary: null, sentDate: _hAgo(60), status: 'pending',
    events: [_ev('sent', 60), _ev('reminder', 20, 'Reminder sent')] },
];
let _refFilter = 'all';
DOC_REFERRALS.forEach((r, i) => {
  if (!r.refId) r.refId = _newReferralId(r.sentDate);
  if (!r.owner) r.owner = REF_STAFF[i % REF_STAFF.length];
  if (!r.events.some(e => e.type === 'created')) r.events.unshift({ type: 'created', ts: new Date(new Date(r.sentDate) - 6 * 60000), note: '' });
  if (!r.barriers) r.barriers = [];
  if (!r.lang) r.lang = 'hi';
  r.barriers.forEach(b => {   // seed the activity log for demo barriers
    r.events.push({ type: 'barrier', ts: b.ts, key: b.key, note: 'Barrier noted: ' + REF_BARRIERS[b.key].en });
    b.assists.forEach(a => { a.owner = r.owner.name; r.events.push({ type: 'assist', ts: a.ts, key: b.key, kind: a.kind, note: _barAssistNote(a.kind, b.key, a.lang, a.owner) }); });
  });
});

function _refEvent(ref, type) {
  const e = (ref.events || []).find(e => e.type === type);
  if (e) return e;
  if (type === 'created') return { type: 'created', ts: ref.sentDate, note: '' };   // older referrals without a 'created' event
  return null;
}
function _refRespMs(ref) { const e = _refEvent(ref, 'accepted') || _refEvent(ref, 'rejected'); return e ? new Date(e.ts) - new Date(ref.sentDate) : null; }
function _refWaitMs(ref) { return Date.now() - new Date(ref.sentDate); }
function _refSla(ref) { return REF_SLA_HOURS[ref.urgency === 'urgent' ? 'urgent' : 'routine']; }
// The step we are currently waiting on, with its own SLA clock
function _refStage(ref) {
  if (ref.status === 'rejected' || ref.status === 'completed') return null;
  const cur = _refJourney(ref).find(s => s.state === 'current'); if (!cur) return null;
  const cfg = REF_STAGES[cur.key]; if (!cfg) return null;
  const base = _refEvent(ref, cfg.from), since = new Date(base ? base.ts : ref.sentDate);
  const slaH = cfg[ref.urgency === 'urgent' ? 'urgent' : 'routine'];
  const waitMs = Date.now() - since, overdueMs = waitMs - slaH * 3600000;
  return { key: cur.key, label: cur.label, awaiting: cfg.awaiting, slaH, since, waitMs, overdue: overdueMs > 0, overdueMs };
}
function _refDelayed(ref) { const s = _refStage(ref); return !!(s && s.overdue); }
function _refOwner(ref) { return ref.owner || REF_STAFF[0]; }
// 0 = on track, 1 = overdue (alert owner), 2 = overdue by more than 2x SLA (escalate to supervisor)
function _refAlertLevel(ref) { const s = _refStage(ref); if (!s || !s.overdue) return 0; return s.waitMs > 2 * s.slaH * 3600000 ? 2 : 1; }
let _refAlertsPrimed = false;
// Logs one alert per referral / stage / level to the responsible person, and toasts when a new one fires.
function _refCheckAlerts() {
  const fired = [];
  DOC_REFERRALS.forEach(ref => {
    const s = _refStage(ref), lvl = _refAlertLevel(ref); if (!s || !lvl) return;
    if ((ref.events || []).some(e => e.type === 'alert' && e.stage === s.key && e.level >= lvl)) return;
    const to = lvl === 2 ? REF_ESCALATE_TO : _refOwner(ref);
    ref.events.push({ type: 'alert', ts: new Date(), stage: s.key, level: lvl,
      note: `${lvl === 2 ? 'Escalated to' : 'Alert sent to'} ${to.name} (${to.role}) — ${s.awaiting}, overdue by ${_fmtDur(s.overdueMs)}` });
    fired.push({ ref, to, lvl });
  });
  if (_refAlertsPrimed && fired.length) {
    const f = fired[0];
    toast(`⏱ Referral ${f.lvl === 2 ? 'escalated' : 'overdue'}: ${f.ref.patient} — ${f.to.name} notified${fired.length > 1 ? ` (+${fired.length - 1} more)` : ''}`, 'error');
  }
  _refAlertsPrimed = true;
  return fired;
}
function _fmtDur(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return '<1m';
  if (m < 60) return m + 'm';
  const h = Math.floor(m / 60);
  if (h < 48) return h + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '');
  const d = Math.floor(h / 24);
  return d + 'd' + (h % 24 ? ' ' + (h % 24) + 'h' : '');
}
function _fmtTs(d) { return new Date(d).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); }
function _refRank(r) {
  const u = r.urgency === 'urgent', d = _refDelayed(r);
  if (r.status === 'pending' || r.status === 'accepted') return u && d ? 0 : d ? 1 : u ? 2 : r.status === 'pending' ? 3 : 4;
  return { rejected: 5, completed: 6 }[r.status] ?? 7;
}
function _refMatch(r, f) {
  if (f === 'all') return true;
  if (f === 'urgent') return r.urgency === 'urgent' && (r.status === 'pending' || r.status === 'accepted');
  if (f === 'delayed') return _refDelayed(r);
  if (f === 'barrier') return _refOpenBars(r).length > 0;
  return r.status === f;
}
function _refStats() {
  const L = DOC_REFERRALS, c = { pending: 0, accepted: 0, rejected: 0, completed: 0 };
  L.forEach(r => { if (c[r.status] != null) c[r.status]++; });
  const avgOf = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
  const resp = L.map(_refRespMs).filter(x => x != null);
  const respU = L.filter(r => r.urgency === 'urgent').map(_refRespMs).filter(x => x != null);
  return {
    c, total: L.length,
    urgentPending: L.filter(r => r.urgency === 'urgent' && r.status === 'pending').length,
    urgentOpen: L.filter(r => _refMatch(r, 'urgent')).length,
    delayed: L.filter(_refDelayed).length,
    escalated: L.filter(r => _refAlertLevel(r) === 2).length,
    avg: avgOf(resp), avgU: avgOf(respU), respN: resp.length,
  };
}

function _refJourney(ref) {
  const rejected = ref.status === 'rejected';
  const steps = []; let prevTs = null, currentSet = false;
  REF_STEPS.forEach(s => {
    let key = s.key, label = s.label, icon = s.icon;
    if (key === 'accepted' && rejected) { key = 'rejected'; label = 'Rejected by specialist'; icon = 'fa-circle-xmark'; }
    const ev = _refEvent(ref, key);
    let state;
    if (ev) state = key === 'rejected' ? 'rejected' : 'done';
    else if (rejected) state = 'skipped';
    else if (!currentSet) { state = 'current'; currentSet = true; }
    else state = 'todo';
    steps.push({ key, label, icon, ev, state, gap: ev && prevTs ? new Date(ev.ts) - prevTs : null });
    if (ev) prevTs = new Date(ev.ts);
  });
  return steps;
}

function buildReferralSummary(it) {
  const r = it.report || {};
  const history = `${it.patient}, ${r.age ? r.age + ' yrs' : 'age not recorded'}${r.gender ? ', ' + r.gender : ''}. Chief complaint: ${r.complaint || 'Not available'}. Diagnosis: ${r.diagnosis || 'Not available'}. Vitals: ${r.vitals || 'Not available'}. Last visit: ${r.lastVisit || 'Not available'}.`;
  const reports = (r.labs && r.labs.length)
    ? r.labs.map(l => `${l.test}: ${l.current}${l.unit ? ' ' + l.unit : ''} (ref ${l.range[0]}–${l.range[1]})`).join('; ')
    : 'No recent lab reports on file.';
  const medicines = (r.medicines && r.medicines.length) ? r.medicines.join(', ') : 'None currently prescribed.';
  const al = r.allergies;
  const allergies = (Array.isArray(al) ? al.join(', ') : String(al || '')).trim() || 'Not recorded';
  return { history, reports, medicines, allergies };
}

function sendReferral(it, specialistRaw, reason, urgency, extra) {
  extra = extra || {};
  const [specialist, specialization] = specialistRaw.split('|');
  const summary = extra.summary || buildReferralSummary(it);
  const now = new Date();
  const ref = { id: 'ref-' + Date.now(), refId: _newReferralId(now), patientId: it.id, patient: it.patient, specialist, specialization, reason, summary,
    urgency: urgency === 'urgent' ? 'urgent' : 'routine', sentDate: now, status: 'pending', events: [{ type: 'created', ts: now, note: '' }, { type: 'sent', ts: now, note: '' }],
    owner: extra.owner || REF_STAFF[0],
    referringDoctor: extra.referringDoctor || null, consent: extra.consent || null, attachments: extra.attachments || [], autoSummary: extra.autoSummary !== false, share: extra.share || null };
  _ppInit(ref);
  DOC_REFERRALS.unshift(ref);
  return ref;
}
window.sendReferral = sendReferral;

function _referralStatusHtml(ref) {
  if (!ref) return '';
  const dateStr = new Date(ref.sentDate).toLocaleDateString();
  return `<i class="fas fa-paper-plane"></i> ${ref.urgency === 'urgent' ? '🚨 Urgent referral' : 'Referred'} to ${ref.specialist} (${ref.specialization}) on ${dateStr} — structured summary sent.${ref.refId ? ` · ID <span class="ref-id">${ref.refId}</span>` : ''}`;
}

/* ===== Referral Command Center (render) ===== */
function renderReferralsList() {
  const listEl = document.getElementById('doc-referrals-list');
  if (!listEl) return;
  const st = _refStats();

  // Alerts: urgent + delayed, with the responsible staff member for each overdue referral
  _refCheckAlerts();
  _refUpdateTabBadge();
  const alertEl = document.getElementById('ref-alerts');
  if (alertEl) {
    const parts = [];
    if (st.urgentPending) parts.push(`<span>🚨 ${st.urgentPending} urgent referral${st.urgentPending > 1 ? 's' : ''} awaiting response</span><button data-f="urgent">View urgent</button>`);
    const bs = _refBarrierStats();
    if (bs.n) parts.push(`<span>🚧 ${bs.n} referral${bs.n > 1 ? 's' : ''} held up by patient barriers · most common: ${_esc(bs.top)}</span><button data-f="barrier">View barriers</button>`);
    if (st.delayed) parts.push(`<span>⏱ ${st.delayed} stalled beyond SLA${st.escalated ? ` · ${st.escalated} escalated` : ''}</span><button data-f="delayed">View delayed</button>`);
    const late = DOC_REFERRALS.filter(r => _refAlertLevel(r) > 0).sort((a, b) => _refRank(a) - _refRank(b)).slice(0, 4);
    const items = late.map(r => {
      const s = _refStage(r), lvl = _refAlertLevel(r), o = _refOwner(r);
      return `<div class="ref-al-item ${lvl === 2 ? 'l2' : ''}"><span>${lvl === 2 ? '🔺' : '⏱'} <b>${_esc(r.patient)}</b> — ${s.awaiting} · overdue <b>${_fmtDur(s.overdueMs)}</b></span>
        <span class="who"><i class="fas fa-user-shield"></i> ${lvl === 2 ? 'Escalated to ' + _esc(REF_ESCALATE_TO.name) + ' · owner ' : 'Owner: '}${_esc(o.name)}</span>
        <button type="button" onclick="openReferralJourney('${r.id}')">Open</button></div>`;
    }).join('');
    alertEl.innerHTML = (parts.length ? `<div class="ref-alert">${parts.join('')}</div>` : '') + (items ? `<div class="ref-al-list">${items}</div>` : '');
  }

  // KPI cards (click = filter)
  const kpiEl = document.getElementById('ref-kpis');
  if (kpiEl) {
    const k = (f, cls, n, label, sub) => `<button type="button" class="ref-kpi k-${cls} ${_refFilter === f ? 'on' : ''}" data-f="${f}"><div class="n">${n}</div><div class="l">${label}</div><div class="s">${sub}</div></button>`;
    kpiEl.innerHTML =
      k('pending', 'pending', st.c.pending, 'Pending', st.urgentPending ? st.urgentPending + ' urgent' : 'awaiting specialist') +
      k('accepted', 'accepted', st.c.accepted, 'Accepted', 'in progress') +
      k('rejected', 'rejected', st.c.rejected, 'Rejected', 'needs re-referral') +
      k('completed', 'completed', st.c.completed, 'Completed', 'follow-up done') +
      `<div class="ref-kpi k-avg"><div class="n">${st.avg == null ? '—' : _fmtDur(st.avg)}</div><div class="l">Avg response time</div><div class="s">${st.respN ? 'across ' + st.respN + ' responses' : 'no responses yet'}${st.avgU != null ? ' · urgent ' + _fmtDur(st.avgU) : ''}</div></div>`;
  }

  // Filter chips
  const chipEl = document.getElementById('ref-chips');
  if (chipEl) {
    const chips = [['all', 'All'], ['pending', 'Pending'], ['accepted', 'Accepted'], ['rejected', 'Rejected'], ['completed', 'Completed'], ['urgent', '🚨 Urgent'], ['delayed', '⏱ Delayed'], ['barrier', '🚧 Barriers']];
    chipEl.innerHTML = chips.map(([f, l]) => `<button type="button" class="ref-chip ${_refFilter === f ? 'on' : ''}" data-f="${f}">${l} (${DOC_REFERRALS.filter(r => _refMatch(r, f)).length})</button>`).join('');
  }
  document.querySelectorAll('#ref-hub [data-f]').forEach(b => b.onclick = () => { _refFilter = _refFilter === b.dataset.f && b.classList.contains('ref-kpi') ? 'all' : b.dataset.f; renderReferralsList(); });

  // List
  const rows = DOC_REFERRALS.filter(r => _refMatch(r, _refFilter)).sort((a, b) => _refRank(a) - _refRank(b) || new Date(b.sentDate) - new Date(a.sentDate));
  if (!DOC_REFERRALS.length) { listEl.innerHTML = '<p style="color:var(--gray)">No specialist referrals sent yet.</p>'; return; }
  if (!rows.length) { listEl.innerHTML = '<p style="color:var(--gray)">No referrals in this view.</p>'; return; }
  listEl.innerHTML = '<div class="ref-list"></div>';
  const wrap = listEl.firstChild;
  rows.forEach(ref => {
    const delayed = _refDelayed(ref), resp = _refRespMs(ref);
    const steps = _refJourney(ref);
    const dots = steps.map(s => `<i title="${s.label}" class="${s.state === 'done' ? 'd' : s.state === 'current' ? 'c' : s.state === 'rejected' ? 'r' : ''}"></i>`).join('');
    const stg = _refStage(ref), owner = _refOwner(ref);
    const statusLbl = { pending: '⏳ Pending', accepted: '✅ Accepted', rejected: '❌ Rejected', completed: '🏁 Completed' }[ref.status] || ref.status;
    let metaLine;
    if (stg) metaLine = `<span class="${delayed ? 'late' : ''}">Now: ${stg.awaiting} · <b>${_fmtDur(stg.waitMs)}</b> / SLA ${stg.slaH}h${delayed ? ' · overdue' : ''}</span>`;
    else if (ref.status === 'completed') metaLine = `Closed in <b>${_fmtDur(new Date((_refEvent(ref, 'followup') || {}).ts || Date.now()) - new Date(ref.sentDate))}</b>`;
    else metaLine = resp != null ? `Responded in <b>${_fmtDur(resp)}</b>` : '';
    const row = document.createElement('div');
    row.className = `ref-row s-${ref.status}${delayed ? ' is-delayed' : ''}`;
    row.innerHTML = `
      <div class="ref-main">
        <div class="ref-name">${_esc(ref.patient)}
          <span class="ref-badge ${ref.urgency === 'urgent' ? 'urgent' : 'routine'}">${ref.urgency === 'urgent' ? 'Urgent' : 'Routine'}</span>
          ${delayed ? '<span class="ref-badge delayed">Delayed</span>' : ''}
        </div>
        <div class="ref-sub">to ${_esc(ref.specialist)} · ${_esc(ref.specialization)}${ref.refId ? ` · <span class="ref-id">${ref.refId}</span>` : ''}</div>
        <div class="ref-reason" title="${_esc(ref.reason)}">${_esc(ref.reason)}</div>
        ${_refBarChipsHtml(ref)}
      </div>
      <div class="ref-meta">
        <span><b>${statusLbl}</b> · sent ${_fmtDur(_refWaitMs(ref))} ago</span>
        <span>${metaLine}</span>
        <span class="ref-owner"><i class="fas fa-user-shield"></i> ${_esc(owner.name)} · ${_esc(owner.role)}</span>
        <div class="ref-dots" title="Journey progress">${dots}</div>
      </div>
      <div class="ref-acts">
        <button class="btn btn-primary btn-sm" data-act="journey"><i class="fas fa-route"></i> Journey</button>
        <button class="btn btn-outline btn-sm" data-act="summary"><i class="fas fa-file-medical"></i> Summary</button>
        <button class="btn btn-outline btn-sm" data-act="passport" style="border-color:#7c3aed;color:#6d28d9"><i class="fas fa-passport"></i> Passport</button>
        ${ref.status === 'completed' ? '' : `<button class="btn btn-outline btn-sm" data-act="barrier" style="${_refOpenBars(ref).length ? 'border-color:#fb923c;color:#c2410c' : ''}"><i class="fas fa-hand-holding-heart"></i> Barriers${_refOpenBars(ref).length ? ' (' + _refOpenBars(ref).length + ')' : ''}</button>`}
        ${ref.status === 'pending' ? `<button class="btn btn-outline btn-sm" data-act="remind" style="${delayed ? 'border-color:#fb923c;color:#c2410c' : ''}"><i class="fas fa-bell"></i> Remind</button>` : ''}
      </div>`;
    row.querySelector('[data-act="journey"]').onclick = () => openReferralJourney(ref.id);
    row.querySelector('[data-act="summary"]').onclick = () => openReferralSummaryModal(ref);
    row.querySelector('[data-act="passport"]').onclick = () => openReferralPassport(ref.id);
    row.querySelector('[data-act="barrier"]')?.addEventListener('click', () => openBarrierModal(ref.id));
    row.querySelector('[data-act="remind"]')?.addEventListener('click', () => refAction(ref.id, 'reminder'));
    wrap.appendChild(row);
  });
}
window.renderReferralsList = renderReferralsList;

function _refUpdateTabBadge() {
  const b = document.getElementById('ref-tab-badge'); if (!b) return;
  let n = 0; try { n = DOC_REFERRALS.filter(r => _refAlertLevel(r) > 0).length; } catch (e) {}
  b.textContent = n ? String(n) : '';
}

/* ===== Referral status changes ===== */
const _REF_ORDER = ['accepted', 'booked', 'consulted', 'followup'];
function refAction(id, type) {
  const ref = DOC_REFERRALS.find(r => r.id === id); if (!ref) return;
  let note = '';
  if (type === 'reminder') {
    if (ref.status !== 'pending') return;
    ref.events.push({ type: 'reminder', ts: new Date(), note: 'Reminder sent' });
    toast(`Reminder sent to ${ref.specialist} 🔔`, 'success');
  } else if (type === 'viewed') {
    if (ref.status !== 'pending' || _refEvent(ref, 'viewed')) return;
    ref.events.push({ type: 'viewed', ts: new Date(), note: '' });
    toast('Marked as received by specialist 📥', 'success');
  } else {
    if ((type === 'accepted' || type === 'rejected') && ref.status !== 'pending') return;
    const idx = _REF_ORDER.indexOf(type);
    if (idx > 0 && (ref.status !== 'accepted' || !_refEvent(ref, _REF_ORDER[idx - 1]) || _refEvent(ref, type))) { toast('Complete the previous step first', 'error'); return; }
    if (type === 'rejected') { const r = prompt('Reason for rejection (optional):', ''); if (r === null) return; note = r.trim(); }
    if (type === 'booked') { const r = prompt('Appointment date / time (optional):', ''); if (r === null) return; note = r.trim() ? 'Scheduled: ' + r.trim() : ''; }
    if (type === 'followup') { const r = prompt('Follow-up plan, e.g. review in 4 weeks (optional):', ''); if (r === null) return; note = r.trim(); }
    if ((type === 'accepted' || type === 'rejected') && !_refEvent(ref, 'viewed')) ref.events.push({ type: 'viewed', ts: new Date(), note: '' });
    ref.events.push({ type, ts: new Date(), note });
    if (type === 'accepted' || type === 'rejected') ref.status = type;
    if (type === 'followup') ref.status = 'completed';
    toast({ accepted: 'Referral accepted ✅', rejected: 'Referral rejected', booked: 'Appointment scheduled 📅', consulted: 'Consultation completed', followup: 'Follow-up recorded — referral closed 🏁' }[type], 'success');
  }
  if (type === 'viewed' || type === 'accepted' || type === 'rejected') _ppAutoAccess(ref);
  renderReferralsList();
  if (document.getElementById('referral-journey-modal-overlay')?.classList.contains('open')) openReferralJourney(id);
  if (window._tlRefresh) window._tlRefresh();
  _refSyncNotifs();
}
window.refAction = refAction;
function refAssign(id, i) {
  const ref = DOC_REFERRALS.find(r => r.id === id), o = REF_STAFF[+i]; if (!ref || !o) return;
  ref.owner = o;
  ref.events.push({ type: 'assigned', ts: new Date(), note: `Assigned to ${o.name} (${o.role})` });
  toast(`Referral assigned to ${o.name}`, 'success');
  renderReferralsList(); openReferralJourney(id); _refSyncNotifs();
}
window.refAssign = refAssign;
function _refSyncNotifs() {
  try { if (typeof refreshDoctorNotifications === 'function') refreshDoctorNotifications(CURRENT_DOCTOR_TODAY_ITEMS, _lastRequestItems); } catch (e) {}
}


/* ===== PATIENT BARRIER & ASSISTANCE TRACKER (functions) ===== */
function _refBars(ref) { return ref.barriers || (ref.barriers = []); }
function _refOpenBars(ref) { return _refBars(ref).filter(b => b.status === 'open'); }
function _barText(ref, key, lang) {
  const m = REF_BARRIERS[key].msg[lang] || REF_BARRIERS[key].msg.en;
  return m.replace(/\{p\}/g, ref.patient).replace(/\{s\}/g, ref.specialist);
}
function _barAssistNote(kind, key, lang, owner) {
  const b = REF_BARRIERS[key] ? REF_BARRIERS[key].short : '';
  if (kind === 'sms') return `Simple instructions sent by SMS in ${_BAR_LANG[lang] || 'English'} — ${b}`;
  if (kind === 'staff') return `Staff follow-up assigned to ${owner} — ${b}`;
  if (kind === 'reminder') return `Appointment reminder SMS sent in ${_BAR_LANG[lang] || 'English'}`;
  if (kind === 'resolved') return `Barrier resolved — ${b}`;
  return kind;
}
function _refBarChipsHtml(ref) {
  const o = _refOpenBars(ref); if (!o.length) return '';
  return `<div class="bar-chips">${o.map(b => `<span class="bar-chip ${b.assists.length ? 'helped' : ''}" title="${_esc(REF_BARRIERS[b.key].hi)}"><i class="fas ${REF_BARRIERS[b.key].icon}"></i> ${_esc(REF_BARRIERS[b.key].short)}${b.assists.length ? ' · help started' : ''}</span>`).join('')}</div>`;
}
function _refBarrierStats() {
  const cnt = {}; let n = 0;
  DOC_REFERRALS.forEach(r => { const o = _refOpenBars(r); if (o.length) n++; o.forEach(b => cnt[b.key] = (cnt[b.key] || 0) + 1); });
  const top = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
  return { n, top: top ? `${REF_BARRIERS[top].short} (${cnt[top]})` : '' };
}
function _barRefresh(id) {
  renderReferralsList();
  if (document.getElementById('referral-barrier-modal-overlay')?.classList.contains('open')) openBarrierModal(id);
  if (window._tlRefresh) window._tlRefresh();
  _refSyncNotifs();
}
function _barLog(ref, type, key, kind, note) { ref.events.push({ type, ts: new Date(), key, kind, note }); }

function openBarrierModal(id) {
  const ref = DOC_REFERRALS.find(r => r.id === id); if (!ref) return;
  const lang = ref.lang || 'hi', owner = _refOwner(ref);
  const bars = _refBars(ref), open = bars.filter(b => b.status === 'open'), done = bars.filter(b => b.status === 'resolved');
  const picks = Object.entries(REF_BARRIERS).map(([k, b]) => {
    const on = open.some(x => x.key === k);
    return `<button type="button" class="bar-pick" ${on ? 'disabled' : ''} onclick="refBarrierAdd('${ref.id}','${k}')"><i class="fas ${b.icon}"></i><span>${_esc(b.en)}<small>${_esc(b.hi)}</small></span>${on ? '<i class="fas fa-check bar-tick"></i>' : ''}</button>`;
  }).join('');
  const cards = open.map(b => {
    const c = REF_BARRIERS[b.key];
    const asl = b.assists.filter(a => a.kind !== 'resolved').map(a => a.kind === 'sms'
      ? `<div>📱 Instructions sent by SMS (${_BAR_LANG[a.lang] || 'English'}) · ${_fmtTs(a.ts)}</div>`
      : `<div>📞 Staff follow-up assigned to ${_esc(a.owner || owner.name)} · ${_fmtTs(a.ts)}</div>`).join('');
    return `<div class="bar-card">
      <div class="bar-card-h"><i class="fas ${c.icon}"></i><div><b>${_esc(c.en)}</b><small>${_esc(c.hi)}</small></div></div>
      <input class="bar-note" value="${_esc(b.note)}" placeholder="Add a note (e.g. lives 60 km away)" onchange="refBarrierNote('${ref.id}','${b.id}',this.value)">
      <div class="bar-msg"><span>Patient message · ${_BAR_LANG[lang]}</span>${_esc(_barText(ref, b.key, lang))}</div>
      <div class="bar-task"><i class="fas fa-user-shield"></i> <b>Staff task:</b> ${_esc(c.task)}</div>
      ${asl ? `<div class="bar-asl">${asl}</div>` : ''}
      <div class="bar-btns">
        <button class="btn btn-primary" onclick="refBarrierAssist('${ref.id}','${b.id}','sms')"><i class="fas fa-sms"></i> Send simple instructions</button>
        <button class="btn btn-outline" onclick="refBarrierAssist('${ref.id}','${b.id}','staff')"><i class="fas fa-phone"></i> Staff follow-up</button>
        <button class="btn btn-outline" onclick="refBarrierCopy('${ref.id}','${b.id}')"><i class="fas fa-copy"></i> Copy</button>
        <button class="btn btn-secondary" onclick="refBarrierResolve('${ref.id}','${b.id}')"><i class="fas fa-check"></i> Resolved</button>
        <button class="btn btn-outline" style="border-color:#fca5a5;color:#b91c1c" onclick="refBarrierRemove('${ref.id}','${b.id}')"><i class="fas fa-trash"></i></button>
      </div></div>`;
  }).join('');
  const doneHtml = done.map(b => `<div class="bar-done"><i class="fas fa-circle-check"></i> ${_esc(REF_BARRIERS[b.key].short)} — resolved${b.note ? ' · ' + _esc(b.note) : ''}</div>`).join('');
  const rem = (ref.events || []).filter(e => e.type === 'assist' && e.kind === 'reminder').length;
  document.getElementById('referral-barrier-modal').innerHTML = `
    <div style="padding:20px 22px 22px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
        <h3 style="display:flex;align-items:center;gap:8px;font-size:1.05rem"><i class="fas fa-hand-holding-heart" style="color:#ea580c"></i> Patient Barriers &amp; Assistance</h3>
        <button onclick="closeBarrierModal()" style="background:#f1f5f9;border:none;color:#475569;width:30px;height:30px;border-radius:50%;cursor:pointer"><i class="fas fa-times"></i></button>
      </div>
      <div style="font-size:.9rem;font-weight:700">${_esc(ref.patient)} <span style="font-weight:500;color:var(--gray);font-size:.82rem">→ ${_esc(ref.specialist)} (${_esc(ref.specialization)})</span></div>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px">
        <span style="font-size:.78rem;font-weight:700;color:#475569">Patient language</span>
        <div class="bar-lang"><button class="${lang === 'hi' ? 'on' : ''}" onclick="refSetLang('${ref.id}','hi')">हिन्दी</button><button class="${lang === 'en' ? 'on' : ''}" onclick="refSetLang('${ref.id}','en')">English</button></div>
      </div>
      <div class="bar-h">Why is the referral not moving? Tap to record</div>
      <div class="bar-picks">${picks}</div>
      ${open.length ? `<div class="bar-h">Open barriers (${open.length})</div>${cards}` : '<p style="font-size:.82rem;color:var(--gray);margin-top:14px">No open barriers. Record one above if the patient is facing a difficulty.</p>'}
      ${done.length ? `<div class="bar-h">Resolved</div>${doneHtml}` : ''}
      ${ref.status !== 'rejected' && ref.status !== 'completed' ? `<div class="bar-h">Reminders</div>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><button class="btn btn-outline btn-sm" onclick="refReminderSms('${ref.id}')"><i class="fas fa-bell"></i> Send reminder SMS (${_BAR_LANG[lang]})</button>
        <span style="font-size:.76rem;color:var(--gray)">${rem ? rem + ' sent' : 'None sent yet'}</span></div>` : ''}
      <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap">
        <button class="btn btn-outline btn-sm" style="flex:1;min-width:140px" onclick="closeBarrierModal();openReferralJourney('${ref.id}')"><i class="fas fa-route"></i> Referral journey</button>
      </div>
      <p style="font-size:.72rem;color:var(--gray);margin-top:10px">Demo: SMS sending is simulated and logged in the referral journey; connect an SMS gateway to send for real.</p>
    </div>`;
  document.getElementById('referral-barrier-modal-overlay').classList.add('open');
}
function closeBarrierModal() { document.getElementById('referral-barrier-modal-overlay').classList.remove('open'); }
window.openBarrierModal = openBarrierModal; window.closeBarrierModal = closeBarrierModal;

function refSetLang(id, lang) {
  const ref = DOC_REFERRALS.find(r => r.id === id); if (!ref) return;
  ref.lang = lang; openBarrierModal(id);
}
function refBarrierAdd(id, key) {
  const ref = DOC_REFERRALS.find(r => r.id === id); if (!ref || !REF_BARRIERS[key] || _refOpenBars(ref).some(b => b.key === key)) return;
  _refBars(ref).push({ id: 'bar' + (++_barSeq), key, ts: new Date(), note: '', status: 'open', assists: [] });
  _barLog(ref, 'barrier', key, null, 'Barrier noted: ' + REF_BARRIERS[key].en);
  toast('Barrier recorded 🚧', 'info'); _barRefresh(id);
}
function refBarrierNote(id, bid, val) {
  const ref = DOC_REFERRALS.find(r => r.id === id), b = ref && _refBars(ref).find(x => x.id === bid); if (!b) return;
  b.note = String(val || '').trim(); renderReferralsList();
}
function refBarrierAssist(id, bid, kind) {
  const ref = DOC_REFERRALS.find(r => r.id === id), b = ref && _refBars(ref).find(x => x.id === bid); if (!b) return;
  const lang = ref.lang || 'hi', owner = _refOwner(ref);
  if (kind === 'sms') {
    b.assists.push({ kind, ts: new Date(), lang });
    toast(`📱 Simple instructions sent to ${ref.patient} in ${_BAR_LANG[lang]} (demo)`, 'success');
  } else {
    if (b.assists.some(a => a.kind === 'staff')) { toast('Staff follow-up is already assigned', 'info'); return; }
    b.assists.push({ kind, ts: new Date(), owner: owner.name });
    toast(`📞 Staff follow-up assigned to ${owner.name}`, 'success');
  }
  _barLog(ref, 'assist', b.key, kind, _barAssistNote(kind, b.key, lang, owner.name)); _barRefresh(id);
}
function refBarrierCopy(id, bid) {
  const ref = DOC_REFERRALS.find(r => r.id === id), b = ref && _refBars(ref).find(x => x.id === bid); if (!b) return;
  const txt = _barText(ref, b.key, ref.lang || 'hi');
  (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast('Message copied — paste into WhatsApp / print', 'success'), () => toast('Could not copy', 'error'));
}
function refBarrierResolve(id, bid) {
  const ref = DOC_REFERRALS.find(r => r.id === id), b = ref && _refBars(ref).find(x => x.id === bid); if (!b) return;
  b.status = 'resolved'; b.assists.push({ kind: 'resolved', ts: new Date() });
  _barLog(ref, 'assist', b.key, 'resolved', _barAssistNote('resolved', b.key)); toast('Barrier resolved ✅', 'success'); _barRefresh(id);
}
function refBarrierRemove(id, bid) {
  const ref = DOC_REFERRALS.find(r => r.id === id); if (!ref) return;
  const i = _refBars(ref).findIndex(x => x.id === bid); if (i < 0) return;
  if (!confirm('Remove this barrier?')) return;
  const b = ref.barriers.splice(i, 1)[0];
  _barLog(ref, 'barrier', b.key, null, 'Barrier removed: ' + REF_BARRIERS[b.key].en); _barRefresh(id);
}
function refReminderSms(id) {
  const ref = DOC_REFERRALS.find(r => r.id === id); if (!ref) return;
  const lang = ref.lang || 'hi';
  _barLog(ref, 'assist', null, 'reminder', _barAssistNote('reminder', null, lang));
  toast(`📱 Reminder SMS sent to ${ref.patient} in ${_BAR_LANG[lang]} (demo)`, 'success'); _barRefresh(id);
}
Object.assign(window, { refSetLang, refBarrierAdd, refBarrierNote, refBarrierAssist, refBarrierCopy, refBarrierResolve, refBarrierRemove, refReminderSms });

/* ===== Patient referral journey ===== */
function openReferralJourney(id) {
  const ref = DOC_REFERRALS.find(r => r.id === id); if (!ref) return;
  const body = document.getElementById('referral-journey-modal');
  const steps = _refJourney(ref), delayed = _refDelayed(ref), resp = _refRespMs(ref), stg = _refStage(ref), owner = _refOwner(ref), lvl = _refAlertLevel(ref);
  const doneEv = _refEvent(ref, 'followup') || _refEvent(ref, 'rejected');
  const totalMs = (doneEv ? new Date(doneEv.ts) : new Date()) - new Date(ref.sentDate);
  const stepHtml = steps.map(s => {
    let meta;
    if (s.ev) meta = _fmtTs(s.ev.ts);
    else if (s.state === 'current' && stg) meta = `Waiting ${_fmtDur(stg.waitMs)} · SLA ${stg.slaH}h${delayed ? ' · overdue by ' + _fmtDur(stg.overdueMs) : ''}`;
    else if (s.state === 'current') meta = 'Next step';
    else if (s.state === 'skipped') meta = 'Not applicable';
    else meta = 'Not started';
    return `<div class="ref-tl-step ${s.state}${s.state === 'current' && delayed ? ' late' : ''}">
      <div class="ref-tl-dot"><i class="fas ${s.icon}"></i></div>
      <div><div class="ref-tl-title">${s.label}${s.gap != null ? `<span class="ref-tl-gap">+${_fmtDur(s.gap)}</span>` : ''}</div>
        <div class="ref-tl-meta ${s.state === 'current' && delayed ? 'late' : ''}">${meta}</div>
        ${s.ev && s.ev.note ? `<div class="ref-tl-note">${_esc(s.ev.note)}</div>` : ''}</div></div>`;
  }).join('');
  const reminders = (ref.events || []).filter(e => e.type === 'reminder');
  const openBars = _refOpenBars(ref);
  const barBox = openBars.length
    ? `<div class="bar-box"><i class="fas fa-hand-holding-heart"></i><span><b>Patient barriers:</b> ${openBars.map(b => _esc(REF_BARRIERS[b.key].short)).join(' · ')}</span><button type="button" onclick="closeReferralJourney();openBarrierModal('${ref.id}')">Help patient</button></div>`
    : `<div class="bar-box none"><i class="fas fa-hand-holding-heart"></i><span>No patient barriers recorded</span><button type="button" onclick="closeReferralJourney();openBarrierModal('${ref.id}')">Record barrier</button></div>`;
  const alertLog = (ref.events || []).filter(e => e.type === 'alert' || e.type === 'assigned' || e.type === 'barrier' || e.type === 'assist').slice().reverse();
  const nextKey = { accepted: 'booked', booked: 'consulted', consulted: 'followup' };
  let lastStep = 'accepted';
  _REF_ORDER.forEach(k => { if (_refEvent(ref, k)) lastStep = k; });
  const nextLbl = { booked: 'Appointment scheduled', consulted: 'Consultation completed', followup: 'Record follow-up' };
  let actions = '';
  if (ref.status === 'pending') actions = `
    ${_refEvent(ref, 'viewed') ? '' : `<button class="btn btn-outline btn-sm" style="flex:1;min-width:120px" onclick="refAction('${ref.id}','viewed')"><i class="fas fa-inbox"></i> Mark received</button>`}
    <button class="btn btn-sm" style="background:#15803d;color:#fff;flex:1;min-width:120px" onclick="refAction('${ref.id}','accepted')"><i class="fas fa-check"></i> Accept</button>
    <button class="btn btn-sm" style="background:#dc2626;color:#fff;flex:1;min-width:120px" onclick="refAction('${ref.id}','rejected')"><i class="fas fa-xmark"></i> Reject</button>
    <button class="btn btn-outline btn-sm" style="flex:1;min-width:120px" onclick="refAction('${ref.id}','reminder')"><i class="fas fa-bell"></i> Send reminder</button>`;
  else if (ref.status === 'accepted' && nextKey[lastStep]) actions = `
    <button class="btn btn-primary btn-sm" style="flex:1;min-width:180px" onclick="refAction('${ref.id}','${nextKey[lastStep]}')"><i class="fas fa-forward-step"></i> ${nextLbl[nextKey[lastStep]]}</button>`;
  body.innerHTML = `
    <div style="padding:20px 22px 6px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
        <h3 style="display:flex;align-items:center;gap:8px;font-size:1.05rem"><i class="fas fa-route" style="color:var(--primary)"></i> Referral Journey</h3>
        <button onclick="closeReferralJourney()" style="background:#f1f5f9;border:none;color:#475569;width:30px;height:30px;border-radius:50%;cursor:pointer"><i class="fas fa-times"></i></button>
      </div>
      <div style="font-size:.9rem;font-weight:700">${_esc(ref.patient)}
        <span class="ref-badge ${ref.urgency === 'urgent' ? 'urgent' : 'routine'}" style="margin-left:6px">${ref.urgency === 'urgent' ? 'Urgent' : 'Routine'}</span>
        ${delayed ? '<span class="ref-badge delayed">Delayed</span>' : ''}</div>
      <div style="color:var(--gray);font-size:.83rem">→ ${_esc(ref.specialist)} (${_esc(ref.specialization)})</div>
      ${ref.refId ? `<div style="margin-top:4px"><span class="ref-id">${ref.refId}</span></div>` : ''}
      <div class="ref-sum3">
        <div><span>Total time</span><b>${_fmtDur(totalMs)}</b></div>
        <div><span>Response time</span><b>${resp != null ? _fmtDur(resp) : 'Awaiting'}</b></div>
        <div><span>Stage SLA</span><b>${stg ? stg.slaH + 'h' : '—'}</b></div>
      </div>
      <div class="ref-own-box"><i class="fas fa-user-shield" style="color:var(--primary)"></i> <span>Responsible: <b>${_esc(owner.name)}</b> · ${_esc(owner.role)}${lvl === 2 ? ` <span class="ref-badge delayed" style="margin-left:4px">Escalated → ${_esc(REF_ESCALATE_TO.name)}</span>` : ''}</span>
        <select aria-label="Reassign owner" onchange="refAssign('${ref.id}', this.value)">${REF_STAFF.map((o, i) => `<option value="${i}" ${o.name === owner.name ? 'selected' : ''}>${_esc(o.name)} — ${_esc(o.role)}</option>`).join('')}</select></div>
      ${barBox}
      <div class="ref-tl">${stepHtml}</div>
      ${alertLog.length ? `<div class="ref-log">${alertLog.map(e => `<div><b>${{ alert: '⏱ Alert', assigned: '👤 Assigned', barrier: '🚧 Barrier', assist: '🤝 Assistance' }[e.type]}</b> · ${_fmtTs(e.ts)} — ${_esc(e.note)}</div>`).join('')}</div>` : ''}
      ${reminders.length ? `<div style="font-size:.78rem;color:var(--gray);margin:2px 0 8px"><i class="fas fa-bell"></i> ${reminders.length} reminder${reminders.length > 1 ? 's' : ''} sent · last ${_fmtTs(reminders[reminders.length - 1].ts)}</div>` : ''}
    </div>
    <div style="padding:6px 22px 22px">
      <div style="display:flex;gap:10px;flex-wrap:wrap">${actions}
        <button class="btn btn-outline btn-sm" style="flex:1;min-width:120px" onclick="closeReferralJourney();openReferralSummaryModal(DOC_REFERRALS.find(r=>r.id==='${ref.id}'))"><i class="fas fa-file-medical"></i> Summary</button>
        <button class="btn btn-outline btn-sm" style="flex:1;min-width:120px;border-color:#7c3aed;color:#6d28d9" onclick="closeReferralJourney();openReferralPassport('${ref.id}')"><i class="fas fa-passport"></i> Passport</button>
      </div>
      ${actions ? '<p style="font-size:.72rem;color:var(--gray);margin-top:10px">Demo: these buttons simulate the specialist\'s responses until the specialist-side flow is connected.</p>' : ''}
    </div>`;
  document.getElementById('referral-journey-modal-overlay').classList.add('open');
}
window.openReferralJourney = openReferralJourney;
function closeReferralJourney() { document.getElementById('referral-journey-modal-overlay').classList.remove('open'); }
window.closeReferralJourney = closeReferralJourney;

// keep waiting times / delayed flags fresh while the doctor dashboard is open
setInterval(() => {
  const pg = document.getElementById('page-doctor');
  if (pg && !pg.classList.contains('hidden') && document.getElementById('ref-hub')) { renderReferralsList(); _refSyncNotifs(); }
}, 60000);

function _refExtraHtml(ref) {
  const box = (icon, title, inner) => `<div style="background:#f8fafc;border-radius:12px;padding:12px 14px;border:1px solid #e8eef5"><div style="font-size:.68rem;color:#64748b;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px"><i class="fas ${icon}" style="color:var(--primary)"></i> ${title}</div><div style="font-size:.86rem;color:#1e293b;line-height:1.5">${inner}</div></div>`;
  const d = ref.referringDoctor;
  const docHtml = d ? `${_esc(d.name)}${d.spec ? ' · ' + _esc(d.spec) : ''}${d.hospital ? '<br>' + _esc(d.hospital) : ''}${d.phone || d.email ? '<br>' + _esc([d.phone, d.email].filter(Boolean).join(' · ')) : ''}` : 'Not recorded';
  const consentHtml = ref.consent ? `${_esc(ref.consent.label)}${ref.consent.ts ? ' · ' + _fmtTs(ref.consent.ts) : ''}` : 'Not recorded';
  const att = ref.attachments || [];
  const attHtml = (att.length ? att.map(a => `<i class="fas fa-paperclip" style="color:var(--gray)"></i> ${_esc(a.name)} <span style="color:var(--gray)">(${_fmtSize(a.size)})</span>`).join('<br>') : 'No documents attached')
    + (ref.consent ? `<br><i class="fas fa-file-medical" style="color:var(--gray)"></i> Clinical summary ${ref.autoSummary === false ? 'not attached' : 'attached'}` : '');
  return box('fa-id-badge', 'Referring Doctor', docHtml) + box('fa-user-check', 'Patient Consent', consentHtml) + box('fa-paperclip', 'Attached Documents', attHtml);
}
window._refExtraHtml = _refExtraHtml;

function openReferralSummaryModal(ref) {
  const summary = ref.summary || buildReferralSummary({ patient: ref.patient, report: {} });
  const body = document.getElementById('referral-summary-modal');
  body.innerHTML = `
    <div style="padding:20px 22px 4px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
        <h3 style="display:flex;align-items:center;gap:8px;font-size:1.05rem"><i class="fas fa-user-doctor" style="color:var(--primary)"></i> Referral Summary</h3>
        <button onclick="closeReferralSummaryModal()" style="background:#f1f5f9;border:none;color:#475569;width:30px;height:30px;border-radius:50%;cursor:pointer"><i class="fas fa-times"></i></button>
      </div>
      <div style="color:var(--gray);font-size:.85rem;margin-bottom:14px">${ref.refId ? `<span class="ref-id">${ref.refId}</span> · ` : ''}${_esc(ref.patient)} → ${_esc(ref.specialist)} (${_esc(ref.specialization)}) · Sent ${new Date(ref.sentDate).toLocaleDateString()} · ${ref.urgency === 'urgent' ? '🚨 Urgent' : 'Routine'} · ${ref.status}</div>
      <div style="display:flex;flex-direction:column;gap:10px">
        <div style="background:#f8fafc;border-radius:12px;padding:12px 14px;border:1px solid #e8eef5">
          <div style="font-size:.68rem;color:#64748b;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px"><i class="fas fa-clock-rotate-left" style="color:var(--primary)"></i> Patient History</div>
          <div style="font-size:.86rem;color:#1e293b;line-height:1.5;white-space:pre-line">${_esc(summary.history)}</div>
        </div>
        <div style="background:#f8fafc;border-radius:12px;padding:12px 14px;border:1px solid #e8eef5">
          <div style="font-size:.68rem;color:#64748b;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px"><i class="fas fa-flask" style="color:var(--primary)"></i> Important Reports</div>
          <div style="font-size:.86rem;color:#1e293b;line-height:1.5;white-space:pre-line">${_esc(summary.reports)}</div>
        </div>
        <div style="background:#f8fafc;border-radius:12px;padding:12px 14px;border:1px solid #e8eef5">
          <div style="font-size:.68rem;color:#64748b;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px"><i class="fas fa-pills" style="color:var(--primary)"></i> Current Medicines</div>
          <div style="font-size:.86rem;color:#1e293b;line-height:1.5;white-space:pre-line">${_esc(summary.medicines)}</div>
        </div>
        <div style="background:#f8fafc;border-radius:12px;padding:12px 14px;border:1px solid #e8eef5">
          <div style="font-size:.68rem;color:#64748b;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px"><i class="fas fa-comment-medical" style="color:var(--primary)"></i> Reason for Referral</div>
          <div style="font-size:.86rem;color:#1e293b;line-height:1.5;white-space:pre-line">${_esc(ref.reason)}</div>
        </div>
        ${_refExtraHtml(ref)}
      </div>
    </div>
    <div style="padding:16px 22px 22px;display:flex;gap:10px;flex-wrap:wrap">
      <button class="btn btn-primary btn-sm" style="flex:1;min-width:160px" onclick="closeReferralSummaryModal();openReferralJourney('${ref.id}')"><i class="fas fa-route"></i> View Journey</button>
      <button class="btn btn-outline btn-sm" style="flex:1;min-width:140px;border-color:#7c3aed;color:#6d28d9" onclick="closeReferralSummaryModal();openReferralPassport('${ref.id}')"><i class="fas fa-passport"></i> Passport</button>
      <button onclick="closeReferralSummaryModal()" class="btn btn-outline btn-sm" style="flex:1;min-width:120px"><i class="fas fa-times"></i> Close</button>
    </div>`;
  document.getElementById('referral-summary-modal-overlay').classList.add('open');
}
window.openReferralSummaryModal = openReferralSummaryModal;

function closeReferralSummaryModal() {
  document.getElementById('referral-summary-modal-overlay').classList.remove('open');
}
window.closeReferralSummaryModal = closeReferralSummaryModal;

/* ===== CONSENT-BASED REFERRAL PASSPORT ===== */
const PP_ITEMS = [
  { key: 'history',   label: 'Medical history',     icon: 'fa-clock-rotate-left' },
  { key: 'reports',   label: 'Reports & labs',      icon: 'fa-flask' },
  { key: 'medicines', label: 'Current medicines',   icon: 'fa-pills' },
  { key: 'allergies', label: 'Allergies',           icon: 'fa-triangle-exclamation' },
  { key: 'documents', label: 'Attached documents',  icon: 'fa-paperclip' },
];
// Demo clinical data + sharing choices for the seeded referrals (real referrals use what the doctor entered in the form)
const PP_DEMO = {
  refseed1: { sum: { history: 'Karan Joshi, 58 yrs, M. Hypertension for 12 years, type 2 diabetes. Creatinine has been rising over 3 months despite 3-drug BP therapy.', reports: 'Creatinine 2.4 mg/dL (ref 0.7–1.3); Potassium 5.9 mmol/L (ref 3.5–5.1); eGFR 29', medicines: 'Amlodipine 10 mg, Telmisartan 80 mg, Chlorthalidone 12.5 mg, Metformin 500 mg', allergies: 'Sulfa drugs — rash' } },
  refseed2: { sum: { history: 'Meena Kapoor, 63 yrs, F. Unstable angina for 2 weeks, diabetic, previous smoker.', reports: 'Angiography: severe triple-vessel disease; LVEF 45%; Troponin mildly raised', medicines: 'Aspirin 75 mg, Atorvastatin 40 mg, Metoprolol 50 mg, Metformin 500 mg', allergies: 'No known allergies' } },
  refseed3: { sum: { history: 'Rohit Verma, 41 yrs, M. Type 2 diabetes for 7 years, poor glycaemic control.', reports: 'HbA1c 9.4% (ref < 5.7); Fasting glucose 214 mg/dL (ref 70–100)', medicines: 'Metformin 1 g BD, Glimepiride 2 mg', allergies: 'Not recorded' }, share: { documents: false } },
  refseed4: { sum: { history: 'Sunita Devi, 67 yrs, F. Hypertension. Three episodes of transient left-sided weakness in 10 days, each < 30 min.', reports: 'CT head: no bleed; ECG: sinus rhythm; LDL 162 mg/dL', medicines: 'Amlodipine 5 mg, Aspirin 75 mg (started after episodes)', allergies: 'Not recorded' } },
  refseed5: { sum: { history: 'Amit Sharma, 46 yrs, M. 5 months of lower back pain radiating to the right leg; no relief after 8 weeks of physiotherapy.', reports: 'MRI L-spine: L4-L5 disc protrusion with nerve root compression', medicines: 'Naproxen 250 mg SOS, Pregabalin 75 mg HS', allergies: 'Diclofenac — gastric upset' } },
  refseed6: { sum: { history: 'Farhan Ali, 34 yrs, M. Dry cough for 6 weeks, non-smoker, no fever.', reports: 'Chest X-ray: right lower zone opacity; Sputum AFB negative x2', medicines: 'Cetirizine 10 mg SOS', allergies: 'No known allergies' } },
  refseed7: { sum: { history: 'Pooja Nair, 38 yrs, F. Fatigue and weight gain; 1.8 cm thyroid nodule on ultrasound.', reports: 'TSH 11.2 mIU/L (ref 0.4–4.0); Neck USG: TI-RADS 3 nodule', medicines: 'None currently prescribed', allergies: 'Not recorded' }, share: { documents: false, reports: true } },
};
function _ppAllowed(ref) { const s = (ref.passport || _ppInit(ref)).share; return PP_ITEMS.filter(i => s[i.key]).map(i => i.key); }
function _ppDoctor(ref) { return ref.referringDoctor || _referringDoctorInfo(); }
function _ppInit(ref) {
  if (ref.passport) return ref.passport;
  const demo = PP_DEMO[ref.id] || {};
  if (!ref.summary) ref.summary = Object.assign(buildReferralSummary({ patient: ref.patient, report: {} }), demo.sum || {});
  if (ref.summary.allergies == null) ref.summary.allergies = 'Not recorded';
  if (!ref.consent) ref.consent = { status: 'verbal', label: 'Obtained — verbal', ts: ref.sentDate };
  const share = Object.assign({ history: true, reports: true, medicines: true, allergies: true, documents: true }, ref.share || {}, demo.share || {});
  ref.passport = { share, log: [] };
  const d = _ppDoctor(ref), items = _ppAllowed(ref);
  // seeded demo referrals have no stored doctor — leave name/role empty so they resolve to the logged-in doctor at render time
  ref.passport.log.push({ kind: 'issue', ts: ref.sentDate, who: ref.referringDoctor ? d.name : null, role: ref.referringDoctor ? 'Referring doctor' + (d.hospital ? ' · ' + d.hospital : '') : null, action: 'Issued passport and shared it with ' + ref.specialist, items });
  const v = _refEvent(ref, 'viewed');
  if (v) ref.passport.log.push({ kind: 'access', ts: v.ts, who: ref.specialist, role: ref.specialization, action: 'Opened passport', items });
  return ref.passport;
}
function _ppAccess(ref, kind, who, role, action, items) {
  _ppInit(ref).log.push({ kind, ts: new Date(), who, role, action, items: items || null });
}
// Receiving the referral means the specialist opened the passport — log it once.
function _ppAutoAccess(ref) {
  const p = _ppInit(ref);
  if (!p.log.some(e => e.kind === 'access')) _ppAccess(ref, 'access', ref.specialist, ref.specialization, 'Opened passport', _ppAllowed(ref));
}
function _ppLabel(keys) { return (keys || []).map(k => PP_ITEMS.find(i => i.key === k).label).join(', '); }

function _ppItemHtml(ref, it) {
  const ok = ref.passport.share[it.key], head = `<b><i class="fas ${it.icon}"></i>${it.label}</b>`;
  if (!ok) return `<div class="pp-item">${head}<div class="pp-lock"><i class="fas fa-lock"></i> Not shared — the patient has not permitted this</div></div>`;
  if (it.key === 'documents') {
    const att = ref.attachments || [];
    const lines = att.map(a => `<i class="fas fa-paperclip" style="color:var(--gray)"></i> ${_esc(a.name)} <span style="color:var(--gray)">(${_fmtSize(a.size)})</span>`);
    if (ref.autoSummary !== false && ref.consent) lines.push('<i class="fas fa-file-medical" style="color:var(--gray)"></i> Auto-generated clinical summary');
    return `<div class="pp-item">${head}<div class="pp-txt">${lines.length ? lines.join('<br>') : 'No documents attached'}</div></div>`;
  }
  const v = ref.summary[it.key];
  const empty = it.key === 'allergies' && (!v || v === 'Not recorded');
  return `<div class="pp-item">${head}<div class="pp-txt" ${empty ? 'style="color:#94a3b8"' : ''}>${_esc(empty ? 'No allergies recorded' : v)}</div></div>`;
}

function _ppOutcomeHtml(ref) {
  const rowH = (state, icon, title, sub, note) => `<div class="pp-out ${state}"><div class="d"><i class="fas ${icon}"></i></div><div><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}${note ? `<div class="n">${_esc(note)}</div>` : ''}</div></div>`;
  const acc = _refEvent(ref, 'accepted'), rej = _refEvent(ref, 'rejected'), bk = _refEvent(ref, 'booked'), co = _refEvent(ref, 'consulted'), fu = _refEvent(ref, 'followup');
  const resp = _refRespMs(ref), out = [];
  if (acc) out.push(rowH('done', 'fa-handshake', `Accepted by ${_esc(ref.specialist)}`, `${_fmtTs(acc.ts)} · responded in ${_fmtDur(resp)}`, acc.note));
  else if (rej) out.push(rowH('bad', 'fa-circle-xmark', `Declined by ${_esc(ref.specialist)}`, `${_fmtTs(rej.ts)} · responded in ${_fmtDur(resp)}`, rej.note ? 'Reason: ' + rej.note : ''));
  else out.push(rowH('', 'fa-hourglass-half', 'Awaiting specialist response', `Response expected within ${_refSla(ref)}h (${ref.urgency === 'urgent' ? 'urgent' : 'routine'})`));
  if (!rej) {
    out.push(bk ? rowH('done', 'fa-calendar-check', 'Appointment scheduled', _fmtTs(bk.ts), bk.note) : rowH('', 'fa-calendar', 'Appointment', 'Not scheduled yet'));
    out.push(co ? rowH('done', 'fa-user-doctor', 'Consultation completed', _fmtTs(co.ts), co.note) : rowH('', 'fa-user-doctor', 'Consultation', 'Not completed yet'));
    out.push(fu ? rowH('done', 'fa-clipboard-check', 'Outcome & follow-up shared back', _fmtTs(fu.ts), fu.note || 'Follow-up recorded') : rowH('', 'fa-clipboard-check', 'Outcome & follow-up', 'Will appear here once the specialist shares it'));
  }
  return out.join('');
}

function openReferralPassport(id) {
  const ref = DOC_REFERRALS.find(r => r.id === id); if (!ref) return;
  const p = _ppInit(ref), d = _ppDoctor(ref);
  const statusLbl = { pending: 'Pending', accepted: 'Accepted', rejected: 'Declined', completed: 'Completed' }[ref.status] || ref.status;
  const emerg = ref.consent && ref.consent.status === 'emergency';
  const log = p.log.slice().sort((a, b) => new Date(b.ts) - new Date(a.ts));
  const logHtml = log.map(e => `<div class="pp-log-r ${e.kind}"><div class="d"><i class="fas ${{ issue: 'fa-share', access: 'fa-eye', consent: 'fa-user-check' }[e.kind] || 'fa-eye'}"></i></div>
    <div><b>${_esc(e.who || d.name)}</b> · ${_esc(e.role || 'Referring doctor' + (d.hospital ? ' · ' + d.hospital : ''))}<br>${_esc(e.action)}${e.items && e.items.length ? ` <span style="color:#64748b">— saw: ${_esc(_ppLabel(e.items))}</span>` : ''}<small>${_fmtTs(e.ts)}</small></div></div>`).join('');
  const allowedN = _ppAllowed(ref).length;
  document.getElementById('referral-passport-modal').innerHTML = `
    <div class="pp-hero">
      <button class="pp-x" onclick="closeReferralPassport()" aria-label="Close"><i class="fas fa-times"></i></button>
      <h3><i class="fas fa-passport"></i> Referral Passport</h3>
      <div class="pp-who">${_esc(ref.patient)}</div>
      <div class="pp-to">→ ${_esc(ref.specialist)} · ${_esc(ref.specialization)}</div>
      <div class="pp-meta">${ref.refId ? `<span class="ref-id">${ref.refId}</span>` : ''}
        <span class="pp-pill ${ref.urgency === 'urgent' ? 'u' : ''}">${ref.urgency === 'urgent' ? '🚨 Urgent' : 'Routine'}</span>
        <span class="pp-pill">${statusLbl}</span>
        <span style="font-size:.74rem;opacity:.85">Issued ${_fmtTs(ref.sentDate)} by ${_esc(d.name)}</span></div>
    </div>
    <div class="pp-body">
      <div class="pp-sec"><div class="pp-h"><i class="fas fa-bullseye"></i> Reason &amp; urgency</div>
        <div class="pp-txt">${_esc(ref.reason)}</div></div>

      <div class="pp-sec"><div class="pp-h"><i class="fas fa-notes-medical"></i> Shared clinical information <small>${allowedN} of ${PP_ITEMS.length} items shared</small></div>
        ${PP_ITEMS.map(i => _ppItemHtml(ref, i)).join('')}</div>

      <div class="pp-sec"><div class="pp-h"><i class="fas fa-user-check"></i> Consent &amp; sharing permissions</div>
        ${emerg ? '<div class="pp-warn"><i class="fas fa-triangle-exclamation"></i> Emergency — implied consent. Patient to confirm at the earliest opportunity.</div>' : ''}
        <div class="pp-txt">${_esc(ref.consent.label)} · ${_fmtTs(ref.consent.ts)}</div>
        <div class="pp-chips">${PP_ITEMS.map(i => `<button type="button" class="pp-chip ${p.share[i.key] ? '' : 'off'}" onclick="ppToggleShare('${ref.id}','${i.key}')" title="Tap to ${p.share[i.key] ? 'withdraw' : 'allow'}"><i class="fas ${p.share[i.key] ? 'fa-check' : 'fa-ban'}"></i> ${i.label}</button>`).join('')}</div>
        <div style="font-size:.72rem;color:#64748b;margin-top:8px">Tap an item to record the patient allowing or withdrawing it. Changes apply immediately and are logged.</div></div>

      <div class="pp-sec"><div class="pp-h"><i class="fas fa-shield-halved"></i> Who accessed this passport <small>${log.length} entr${log.length === 1 ? 'y' : 'ies'}</small></div>
        <div class="pp-log">${logHtml}</div>
        <button type="button" class="btn btn-outline btn-sm" style="margin-top:10px" onclick="ppSpecialistOpen('${ref.id}')"><i class="fas fa-eye"></i> Open as receiving specialist (demo)</button></div>

      <div class="pp-sec"><div class="pp-h"><i class="fas fa-reply"></i> Specialist response &amp; consultation outcome</div>
        ${_ppOutcomeHtml(ref)}</div>
    </div>
    <div class="pp-note"><i class="fas fa-circle-info"></i> One passport travels with the referral — the patient does not need to re-explain their history at the next hospital. Demo: access logging is simulated until specialist-side login is connected.</div>
    <div class="pp-foot">
      <button class="btn btn-primary btn-sm" style="flex:1;min-width:140px" onclick="ppCopy('${ref.id}')"><i class="fas fa-copy"></i> Copy passport</button>
      <button class="btn btn-outline btn-sm" style="flex:1;min-width:120px" onclick="closeReferralPassport();openReferralJourney('${ref.id}')"><i class="fas fa-route"></i> Journey</button>
      <button class="btn btn-outline btn-sm" style="flex:1;min-width:100px" onclick="closeReferralPassport()"><i class="fas fa-times"></i> Close</button>
    </div>`;
  document.getElementById('referral-passport-modal-overlay').classList.add('open');
}
function closeReferralPassport() { document.getElementById('referral-passport-modal-overlay').classList.remove('open'); }

function ppToggleShare(id, key) {
  const ref = DOC_REFERRALS.find(r => r.id === id); if (!ref) return;
  const p = _ppInit(ref), it = PP_ITEMS.find(i => i.key === key); if (!it) return;
  p.share[key] = !p.share[key];
  const d = _ppDoctor(ref);
  _ppAccess(ref, 'consent', d.name, 'Recorded on patient\'s request', `${it.label}: sharing ${p.share[key] ? 'allowed' : 'withdrawn'}`);
  ref.consent = Object.assign({}, ref.consent, { ts: new Date() });
  toast(`${it.label} ${p.share[key] ? 'will now be shared' : 'withdrawn from sharing'}`, p.share[key] ? 'success' : 'info');
  openReferralPassport(id);
}
function ppSpecialistOpen(id) {
  const ref = DOC_REFERRALS.find(r => r.id === id); if (!ref) return;
  if (ref.status === 'pending' && !_refEvent(ref, 'viewed')) refAction(id, 'viewed');
  else { _ppAccess(ref, 'access', ref.specialist, ref.specialization, 'Opened passport', _ppAllowed(ref)); toast(`${ref.specialist} opened the passport (logged)`, 'info'); }
  openReferralPassport(id);
}
function ppCopy(id) {
  const ref = DOC_REFERRALS.find(r => r.id === id); if (!ref) return;
  const p = _ppInit(ref), L = [];
  L.push(`REFERRAL PASSPORT ${ref.refId || ''}`, `Patient: ${ref.patient}`, `To: ${ref.specialist} (${ref.specialization})`, `Urgency: ${ref.urgency === 'urgent' ? 'URGENT' : 'Routine'}`, `Reason: ${ref.reason}`, '');
  PP_ITEMS.filter(i => i.key !== 'documents' && p.share[i.key]).forEach(i => L.push(`${i.label}: ${ref.summary[i.key]}`));
  L.push('', 'Shared with patient consent (' + ref.consent.label + '): ' + (_ppLabel(_ppAllowed(ref)) || 'nothing'));
  (navigator.clipboard ? navigator.clipboard.writeText(L.join('\n')) : Promise.reject()).then(() => toast('Passport copied — only consented items included', 'success'), () => toast('Could not copy', 'error'));
}
Object.assign(window, { openReferralPassport, closeReferralPassport, ppToggleShare, ppSpecialistOpen, ppCopy });
DOC_REFERRALS.forEach(_ppInit);

/* Patient medical report modal (doctor portal) */
/* ===== PATIENT DETAIL PAGE (doctor portal) — replaces the old report pop-up ===== */
function _pdVal(v) { return (v == null || String(v).trim() === '') ? 'Not available' : String(v); }
function _pdField(label, value, wide) { return `<div class="pd-field${wide ? ' wide' : ''}"><span>${label}</span><strong>${_esc(_pdVal(value))}</strong></div>`; }
function _pdCard(id, icon, color, title, sub, inner) {
  return `<section class="pd-card" id="pd-sec-${id}">
    <div class="pd-card-h"><span class="pd-ico" style="background:${color}1a;color:${color}"><i class="fas ${icon}"></i></span>
      <div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div></div>${inner}</section>`;
}

function _pdHeroInner(it, r) {
  const pm = _prioMeta(it.priority || 'normal');
  const typeClass = it.type === 'Video' ? 'video' : 'in-person', typeIcon = it.type === 'Video' ? 'fa-video' : 'fa-hospital-user';
  const meta = [r.age ? r.age + ' yrs' : '', r.gender || '', r.lastVisit ? 'Last visit: ' + r.lastVisit : ''].filter(Boolean).join(' · ');
  const open = it.status === 'pending' || it.status === 'confirmed';
  const primary = it.status === 'pending'
    ? '<button type="button" class="btn btn-secondary btn-sm" id="pd-accept"><i class="fas fa-check"></i> Accept</button>'
    : (it.status === 'confirmed' && it.type === 'Video') ? '<button type="button" class="btn btn-secondary btn-sm" id="pd-join"><i class="fas fa-video"></i> Join video call</button>' : '';
  const more = open
    ? '<button type="button" class="btn btn-sm pd-ghost" id="pd-resched"><i class="fas fa-calendar-days"></i> Reschedule</button>' +
      (it.status === 'pending' ? '<button type="button" class="btn btn-sm pd-ghost" id="pd-decline"><i class="fas fa-ban"></i> Decline</button>' : '')
    : '';
  return `<div class="pd-hero-main">
    <span class="pd-avatar">${_esc((it.patient || '?').charAt(0))}</span>
    <div class="pd-hero-info"><h1>${_esc(it.patient)}</h1>${meta ? `<div class="pd-sub">${_esc(meta)}</div>` : ''}
      <div class="pd-badges"><span class="prio-badge ${pm.cls}">${pm.icon} ${pm.label}</span><span class="doc-type-badge ${typeClass}"><i class="fas ${typeIcon}"></i> ${_esc(it.type)}</span><span class="status ${it.status}">${_esc(it.status)}</span><span class="pd-time"><i class="fas fa-clock"></i> Today, ${_esc(it.time)}</span></div></div>
    <div class="pd-hero-actions">${primary}${more}</div></div>`;
}

function _pdRenderHero(body, it) {
  body.querySelector('#pd-hero-slot').innerHTML = _pdHeroInner(it, it.report || {});
  const q = s => body.querySelector(s);
  const on = (s, fn) => { const el = q(s); if (el) el.addEventListener('click', fn); };
  on('#pd-accept', () => _pdAccept(body, it));
  on('#pd-join', () => openVideoCall({ portal: 'hospital', peerName: it.patient, purpose: 'Consultation', date: _todayStr(), time: it.time }));
  on('#pd-resched', () => openApptAction('reschedule', { kind: 'today', item: it }));
  on('#pd-decline', () => openApptAction('reject', { kind: 'today', item: it }));
}

async function _pdAccept(body, it) {
  if (it._real) {
    spin(true);
    try { await updateDoc(doc(db, 'appointments', it.id), { status: 'confirmed' }); }
    catch (err) { toast('Error accepting appointment', 'error'); spin(false); return; }
    spin(false);
  } else {
    const d = DEMO_DOC_TODAY.find(x => x.id === it.id) || DOC_TODAY_EXTRA.find(x => x.id === it.id);
    if (d) d.status = 'confirmed';
  }
  it.status = 'confirmed';
  toast('Appointment accepted ✅', 'success');
  _pdRenderHero(body, it);
  loadDoctorDashboard();
}

function _pdReportHtml(it, r) {
  const meds = (r.medicines && r.medicines.length) ? r.medicines.map(m => `<li>${_esc(m)}</li>`).join('') : '<li>Not available</li>';
  const labs = (r.labs || []).filter(l => l && l.range && l.range.length === 2);
  const labsHtml = labs.length ? `
    <div class="pd-sub-h">Lab results</div>
    <div style="overflow-x:auto"><table class="pd-labs"><thead><tr><th>Test</th><th>Previous</th><th>Current</th><th>Reference</th><th>Status</th></tr></thead><tbody>
      ${labs.map(l => { const f = _labFlag(l, l.current); return `<tr><td><strong>${_esc(l.test)}</strong></td><td>${_esc(l.previous)} ${_esc(l.unit)}</td><td><strong>${_esc(l.current)}</strong> ${_esc(l.unit)}</td><td>${_esc(l.range[0])} – ${_esc(l.range[1])}</td><td><span class="tl-lab ${f}">${f === 'high' ? 'High ↑' : f === 'low' ? 'Low ↓' : 'Normal'}</span></td></tr>`; }).join('')}
    </tbody></table></div>` : '';
  return `
    <div class="pd-sub-h" style="margin-top:0">Prescribed medicines</div>
    <ul id="pm-meds-list" class="pd-meds">${meds}</ul>
    ${labsHtml}
    <div class="pd-sub-h">AI Clinical Assistant</div>
    <div style="background:linear-gradient(135deg,#eef2ff,#e0e7ff);border-radius:14px;padding:16px 18px;border:1px solid #c7d2fe">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:6px">
        <div style="font-size:.78rem;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:#4338ca;display:flex;align-items:center;gap:6px"><i class="fas fa-brain"></i> Lab comparison &amp; risk flags</div>
        <label style="background:#fff;color:#4338ca;border:1px solid #c7d2fe;border-radius:20px;padding:5px 12px;font-size:.76rem;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:5px">
          <i class="fas fa-upload"></i> Upload Report
          <input type="file" id="ai-report-upload" accept="image/*,.pdf" style="display:none">
        </label>
      </div>
      <p style="font-size:.8rem;color:#4c51bf;margin:0 0 12px">Compares this patient's latest labs with their previous report to auto-flag abnormalities, risk factors and generate a summary.</p>
      <button id="ai-run-btn" class="btn btn-sm" style="background:#4338ca;color:#fff"><i class="fas fa-wand-magic-sparkles"></i> Run AI Analysis</button>
      <div id="ai-results" style="margin-top:14px"></div>
    </div>`;
}

function _fmtSize(b) { return b < 1024 ? b + ' B' : b < 1048576 ? Math.round(b / 1024) + ' KB' : (b / 1048576).toFixed(1) + ' MB'; }

function _newReferralId(d) {
  d = d ? new Date(d) : new Date();
  const ymd = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id;
  do { id = 'REF-' + ymd + '-' + Array.from({ length: 5 }, () => A[Math.floor(Math.random() * A.length)]).join(''); }
  while (DOC_REFERRALS.some(r => r.refId === id));
  return id;
}

function _referringDoctorInfo() {
  const dr = (DOC_SESSION && DOC_SESSION.doctor) || {}, hosp = (DOC_SESSION && DOC_SESSION.hospital) || {};
  const nm = dr.name || 'Doctor';
  return { name: /^dr\.?\s/i.test(nm) ? nm : 'Dr. ' + nm, spec: dr.spec || '', qual: dr.qual || '', phone: dr.phone || '', email: dr.email || '', doctorId: dr.doctorId || '', hospital: hosp.hospitalName || '' };
}

function _pdReferHtml(it, r) {
  const sum = buildReferralSummary({ patient: it.patient, report: r || it.report || {} });
  const d = _referringDoctorInfo();
  const ro = (l, v) => `<div class="sr-ro"><span>${l}</span><b>${_esc(v || 'Not provided')}</b></div>`;
  const sp0 = REFERRAL_SPECIALISTS[0];
  return `<div id="referral-quick-section" class="sr-root">
    <div id="referral-status" style="margin-bottom:12px;font-size:.82rem;font-weight:700;color:#166534"></div>

    <div class="sr-sec">
      <div class="sr-sec-h"><i class="fas fa-bullseye"></i> Referral reason &amp; urgency</div>
      <div class="sr-grid">
        <div class="sr-f wide"><label class="sr-l">Clinical urgency <span class="req">*</span></label>
          <div class="sr-urg" id="sr-urg">
            <label class="on"><input type="radio" name="sr-urgency" value="routine" checked><span>Routine<small>Specialist response within 48h</small></span></label>
            <label class="urgent"><input type="radio" name="sr-urgency" value="urgent"><span>🚨 Urgent<small>Specialist response within 6h</small></span></label>
          </div></div>
        <div class="sr-f wide"><label class="sr-l" for="sr-reason">Reason for referral <span class="req">*</span></label>
          <textarea id="sr-reason" rows="3" class="rx-input" placeholder="e.g. persistently high creatinine with resistant hypertension — needs nephrology evaluation"></textarea></div>
      </div>
    </div>

    <div class="sr-sec">
      <div class="sr-sec-h"><i class="fas fa-notes-medical"></i> Clinical information</div>
      <div class="sr-grid">
        <div class="sr-f wide"><label class="sr-l" for="sr-history">Relevant medical history</label>
          <textarea id="sr-history" rows="3" class="rx-input">${_esc(sum.history)}</textarea><div class="hint">Auto-filled from the patient record — edit if needed.</div></div>
        <div class="sr-f wide"><label class="sr-l" for="sr-reports">Relevant reports / lab results</label>
          <textarea id="sr-reports" rows="2" class="rx-input">${_esc(sum.reports)}</textarea></div>
        <div class="sr-f wide"><label class="sr-l" for="sr-meds">Current medicines</label>
          <textarea id="sr-meds" rows="2" class="rx-input">${_esc(sum.medicines)}</textarea></div>
        <div class="sr-f wide"><label class="sr-l" for="sr-allergies">Known allergies</label>
          <textarea id="sr-allergies" rows="1" class="rx-input" placeholder="e.g. Penicillin — rash; leave empty if none recorded">${_esc(sum.allergies === 'Not recorded' ? '' : sum.allergies)}</textarea><div class="hint">Shared only if available — leave blank when not known.</div></div>
      </div>
    </div>

    <div class="sr-sec">
      <div class="sr-sec-h"><i class="fas fa-user-doctor"></i> Referring doctor &amp; receiving specialist</div>
      <div class="sr-grid">
        ${ro('Referring doctor', d.name)}${ro('Specialization', d.spec)}${ro('Hospital', d.hospital)}${ro('Contact', [d.phone, d.email].filter(Boolean).join(' · '))}
      </div>
      <div class="sr-grid" style="margin-top:12px">
        <div class="sr-f"><label class="sr-l" for="referral-specialist-select">Receiving specialist <span class="req">*</span></label>
          <select id="referral-specialist-select" class="rx-input">${REFERRAL_SPECIALISTS.map(s => `<option value="${_esc(s.name)}|${_esc(s.spec)}">${_esc(s.name)} — ${_esc(s.spec)}</option>`).join('')}</select></div>
        <div class="sr-ro" id="sr-sp-ro"><span>Specialist details</span><b id="sr-sp-info">${_esc(sp0.name)} · ${_esc(sp0.spec)}</b></div>
      </div>
    </div>

    <div class="sr-sec">
      <div class="sr-sec-h"><i class="fas fa-user-check"></i> Consent &amp; documents</div>
      <div class="sr-grid">
        <div class="sr-f"><label class="sr-l" for="sr-consent">Patient consent to share records <span class="req">*</span></label>
          <select id="sr-consent" class="rx-input">
            <option value="verbal">Obtained — verbal</option>
            <option value="written">Obtained — written</option>
            <option value="emergency">Emergency — implied consent</option>
            <option value="pending">Pending (cannot send yet)</option>
          </select><div class="hint" id="sr-consent-hint"></div></div>
        <div class="sr-f"><label class="sr-l" for="sr-docs">Attach documents</label>
          <input type="file" id="sr-docs" class="rx-input" multiple accept="image/*,.pdf,.doc,.docx">
          <div class="hint">Reports, scans, prescriptions · up to 6 files, 5 MB each.</div></div>
      </div>
      <div class="sr-files" id="sr-files"></div>
      <div class="pp-pick" id="sr-share" role="group" aria-label="Information the patient permits to share">
        <span style="width:100%;font-size:.8rem;font-weight:700">What may the specialist see? <span class="req">*</span></span>
        ${PP_ITEMS.map(i => `<label><input type="checkbox" data-k="${i.key}" checked><i class="fas ${i.icon}"></i> ${i.label}</label>`).join('')}
        <div class="hint" style="width:100%">Only ticked items appear in the Referral Passport. The patient can change this later; every access is logged.</div>
      </div>
      <label style="display:flex;gap:8px;align-items:center;margin-top:12px;font-size:.84rem;font-weight:600;cursor:pointer"><input type="checkbox" id="sr-autosum" checked> Attach the auto-generated clinical summary</label>
    </div>

    <button id="referral-send-btn" class="btn btn-sm" style="background:#15803d;color:#fff"><i class="fas fa-paper-plane"></i> Submit Referral</button>
    <div class="sr-err" id="sr-err"></div>
  </div>`;
}

function _wireSmartReferral(body, it, r) {
  const root = body.querySelector('#referral-quick-section'); if (!root) return;
  const $ = s => root.querySelector(s);
  const files = [];

  const existing = DOC_REFERRALS.find(rf => rf.patientId === it.id && (rf.status === 'pending' || rf.status === 'accepted'));
  if (existing) $('#referral-status').innerHTML = _referralStatusHtml(existing);

  const spSel = $('#referral-specialist-select');
  spSel.addEventListener('change', () => { const [n, s] = spSel.value.split('|'); $('#sr-sp-info').textContent = n + ' · ' + s; });

  root.querySelectorAll('input[name="sr-urgency"]').forEach(inp => inp.addEventListener('change', () => {
    root.querySelectorAll('#sr-urg label').forEach(l => l.classList.toggle('on', l.querySelector('input').checked));
  }));

  const consentSel = $('#sr-consent'), consentHint = $('#sr-consent-hint');
  const syncConsent = () => {
    consentHint.textContent = { pending: 'Referral cannot be submitted until the patient consents.', emergency: 'Use only when the patient cannot consent in time. Will be flagged on the referral.', verbal: '', written: '' }[consentSel.value];
    consentHint.style.color = consentSel.value === 'pending' ? '#b91c1c' : '';
  };
  consentSel.addEventListener('change', syncConsent); syncConsent();

  const renderFiles = () => {
    $('#sr-files').innerHTML = files.map((f, i) => `<div class="sr-file"><i class="fas fa-file-medical" style="color:var(--primary)"></i><span title="${_esc(f.name)}">${_esc(f.name)}</span><small>${_fmtSize(f.size)}</small><button type="button" data-i="${i}" title="Remove"><i class="fas fa-times"></i></button></div>`).join('');
    root.querySelectorAll('#sr-files button').forEach(b => b.onclick = () => { files.splice(+b.dataset.i, 1); renderFiles(); });
  };
  $('#sr-docs').addEventListener('change', e => {
    Array.from(e.target.files || []).forEach(f => {
      if (files.length >= 6) { toast('Maximum 6 documents per referral', 'error'); return; }
      if (f.size > 5 * 1048576) { toast(`${f.name} is larger than 5 MB`, 'error'); return; }
      if (!files.some(x => x.name === f.name && x.size === f.size)) files.push(f);
    });
    e.target.value = ''; renderFiles();
  });

  const showErr = m => { $('#sr-err').textContent = m; if (m) toast(m, 'error'); };
  $('#referral-send-btn').addEventListener('click', () => {
    const reason = $('#sr-reason').value.trim();
    if (reason.length < 5) { showErr('Please enter the reason for referral.'); $('#sr-reason').focus(); return; }
    if (consentSel.value === 'pending') { showErr('Patient consent is pending — referral cannot be submitted yet.'); return; }
    const share = {}; let anyShare = false;
    root.querySelectorAll('#sr-share input[data-k]').forEach(c => { share[c.dataset.k] = c.checked; if (c.checked) anyShare = true; });
    if (!anyShare) { showErr('Select at least one item the patient permits to share.'); return; }
    showErr('');
    const urgency = (root.querySelector('input[name="sr-urgency"]:checked') || {}).value || 'routine';
    const consentLabel = consentSel.options[consentSel.selectedIndex].text;
    const extra = {
      summary: { history: $('#sr-history').value.trim() || 'Not available', reports: $('#sr-reports').value.trim() || 'No recent lab reports on file.', medicines: $('#sr-meds').value.trim() || 'None currently prescribed.', allergies: $('#sr-allergies').value.trim() || 'Not recorded' },
      share,
      referringDoctor: _referringDoctorInfo(),
      consent: { status: consentSel.value, label: consentLabel, ts: new Date() },
      attachments: files.map(f => ({ name: f.name, size: f.size, type: f.type })),
      autoSummary: $('#sr-autosum').checked,
    };
    const ref = sendReferral(it, spSel.value, reason, urgency, extra);
    toast(`Referral ${ref.refId} sent to ${ref.specialist} ✅`, 'success');
    renderReferralsList();
    if (window._tlRefresh) window._tlRefresh();

    root.innerHTML = `<div class="sr-done">
      <div style="font-size:2rem">✅</div>
      <div style="font-weight:800;font-size:1.05rem;color:#065f46">Referral submitted</div>
      <div style="font-size:.85rem;color:#047857">${_esc(ref.patient)} → ${_esc(ref.specialist)} (${_esc(ref.specialization)}) · ${ref.urgency === 'urgent' ? '🚨 Urgent' : 'Routine'}</div>
      <div class="sr-id"><span id="sr-id-text">${ref.refId}</span><button type="button" id="sr-copy" class="btn btn-outline btn-sm" style="padding:4px 10px"><i class="fas fa-copy"></i></button></div>
      <div style="font-size:.78rem;color:#047857;margin-bottom:12px">Referral ID — share it with the patient or specialist to track this referral.</div>
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
        <button type="button" class="btn btn-primary btn-sm" id="sr-journey"><i class="fas fa-route"></i> View journey</button>
        <button type="button" class="btn btn-outline btn-sm" id="sr-summary"><i class="fas fa-file-medical"></i> View summary</button>
        <button type="button" class="btn btn-outline btn-sm" id="sr-passport" style="border-color:#7c3aed;color:#6d28d9"><i class="fas fa-passport"></i> View passport</button>
        <button type="button" class="btn btn-outline btn-sm" id="sr-new"><i class="fas fa-plus"></i> New referral</button>
      </div></div>`;
    root.querySelector('#sr-copy').onclick = () => { try { navigator.clipboard.writeText(ref.refId); } catch (e) {} toast('Referral ID copied', 'info'); };
    root.querySelector('#sr-journey').onclick = () => openReferralJourney(ref.id);
    root.querySelector('#sr-summary').onclick = () => openReferralSummaryModal(ref);
    root.querySelector('#sr-passport').onclick = () => openReferralPassport(ref.id);
    root.querySelector('#sr-new').onclick = () => { root.outerHTML = _pdReferHtml(it, r); _wireSmartReferral(body, it, r); };
  });
}

function _pdFollowHtml() {
  return `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <select id="followup-days-select" class="rx-input" style="max-width:260px"><option value="7">Follow-up after 7 days</option><option value="15">Follow-up after 15 days</option><option value="30">Follow-up after 1 month</option></select>
      <button id="followup-set-btn" class="btn btn-sm" style="background:#c2410c;color:#fff"><i class="fas fa-bell"></i> Set Follow-up</button>
    </div>
    <div id="followup-status" style="margin-top:10px;font-size:.82rem;font-weight:700;color:#9a3412"></div>`;
}

const _PD_JUMP = [['info', 'Info', 'fa-id-card'], ['report', 'Report', 'fa-file-medical'], ['refer', 'Refer', 'fa-user-doctor'], ['rx', 'Prescribe', 'fa-prescription'], ['notes', 'Notes', 'fa-notes-medical'], ['history', 'History', 'fa-clock-rotate-left'], ['followup', 'Follow-up', 'fa-calendar-plus']];

function _pdPageHtml(it, r) {
  const info = `<div class="pd-grid">
      ${_pdField('Age', r.age ? r.age + ' yrs' : '')}${_pdField('Gender', r.gender)}
      ${_pdField('Appointment', 'Today, ' + it.time + ' · ' + it.type)}${_pdField('Last visit', r.lastVisit)}
      ${_pdField('Chief complaint', r.complaint, true)}${_pdField('Diagnosis', r.diagnosis, true)}${_pdField('Vitals', r.vitals, true)}
    </div>`;
  return `
    <div class="pd-hero"><button type="button" class="btn btn-sm pd-ghost" id="pd-back"><i class="fas fa-arrow-left"></i> Back to appointments</button><div id="pd-hero-slot"></div></div>
    <div class="pd-jump" id="pd-jump">${_PD_JUMP.map(([k, l, ic]) => `<button type="button" data-sec="${k}"><i class="fas ${ic}"></i> ${l}</button>`).join('')}</div>
    ${_pdCard('info', 'fa-id-card', '#2563eb', 'Patient Information', '', info)}
    ${_pdCard('report', 'fa-file-medical', '#0d9488', 'Medical Report', 'Medicines, lab results and AI analysis', _pdReportHtml(it, r))}
    ${_pdCard('refer', 'fa-user-doctor', '#16a34a', 'Smart Referral Form', 'Reason, urgency, history, reports, medicines, consent &amp; documents — a unique Referral ID is issued on submit', _pdReferHtml(it, r))}
    ${_pdCard('rx', 'fa-prescription', '#a21caf', 'E-Prescription', 'Write a digital prescription — preview it, print / save as PDF or share it', _rxSectionHtml(it))}
    ${_pdCard('notes', 'fa-notes-medical', '#475569', 'Consultation Notes', 'Editable — drafts auto-save as you type', _notesSectionHtml(it))}
    ${_pdCard('history', 'fa-clock-rotate-left', '#0369a1', 'Patient History Timeline', 'Visits, diagnoses, prescriptions, labs, follow-ups and referrals', _timelineSectionHtml(it))}
    ${_pdCard('followup', 'fa-calendar-plus', '#c2410c', 'Follow-up Automation', 'The patient is reminded automatically and it is flagged on your dashboard when due', _pdFollowHtml())}`;
}

function _pdShowTab(body, sec) {
  if (!body.querySelector('#pd-sec-' + sec)) sec = 'info';
  body.querySelectorAll('.pd-card').forEach(c => c.classList.toggle('active', c.id === 'pd-sec-' + sec));
  body.querySelectorAll('#pd-jump button').forEach(b => b.classList.toggle('active', b.dataset.sec === sec));
  window.scrollTo(0, 0);
}

function openPatientReportModal(it, scrollToReferral, scrollToRx, scrollToHistory) {
  const sec = scrollToReferral ? 'refer' : scrollToRx ? 'rx' : scrollToHistory ? 'history' : null;
  try { _flushConsultNotes(); _stopDictation(); } catch (e) {}
  const r0 = it.report || {};
  const _lrx = (_getConsult(it).rxList || [])[0];
  const r = _lrx ? Object.assign({}, r0, { medicines: _lrx.items.map(m => m.name + ' (' + m.freq + ')'), diagnosis: _lrx.diagnosis || r0.diagnosis }) : r0;
  const body = document.getElementById('pd-root');
  switchTab('doctor', 'doc-patient-detail');
  body.innerHTML = _pdPageHtml(it, r);
  _pdRenderHero(body, it);
  body.querySelector('#pd-back').addEventListener('click', closePatientReportModal);
  body.querySelectorAll('#pd-jump button').forEach(b => b.addEventListener('click', () => _pdShowTab(body, b.dataset.sec)));

  // Wire up AI Clinical Assistant
  const runBtn = body.querySelector('#ai-run-btn');
  const uploadInput = body.querySelector('#ai-report-upload');
  const resultsEl = body.querySelector('#ai-results');
  runBtn.addEventListener('click', () => runAIAnalysis(it, resultsEl, runBtn));
  uploadInput.addEventListener('change', () => {
    if (uploadInput.files && uploadInput.files.length) {
      toast('Report uploaded — running AI analysis…', 'info');
      runAIAnalysis(it, resultsEl, runBtn);
    }
  });

  // Wire up Follow-up Automation
  const fuSelect = body.querySelector('#followup-days-select');
  const fuBtn = body.querySelector('#followup-set-btn');
  const fuStatus = body.querySelector('#followup-status');
  const existingFollowup = DOC_FOLLOWUPS.find(f => f.id === it.id && !f.completed);
  if (existingFollowup) {
    fuSelect.value = String(existingFollowup.days);
    fuStatus.innerHTML = _followupStatusHtml(existingFollowup);
  }
  fuBtn.addEventListener('click', () => {
    const days = parseInt(fuSelect.value, 10);
    const f = setFollowup(it, days);
    fuStatus.innerHTML = _followupStatusHtml(f) + '<br>Reminder will be sent to the patient automatically.';
    toast(`Follow-up scheduled (${FOLLOWUP_LABELS[days]}) — patient will be reminded automatically ✅`, 'success');
    renderFollowupDue();
    if (window._tlRefresh) window._tlRefresh();
  });

  // Wire up Smart Referral Form
  _wireSmartReferral(body, it, r);

  // E-Prescription + editable consultation notes + history timeline
  _wireConsultTools(body, it, false, false);
  _pdShowTab(body, sec || 'info');
}
window.openPatientReportModal = openPatientReportModal;

function closePatientReportModal() {
  try { _flushConsultNotes(); _stopDictation(); } catch (e) {}
  const hist = _tabHistory.doctor;
  if (hist.length >= 2 && hist[hist.length - 1] === 'doc-patient-detail') goBack('doctor');
  else switchTab('doctor', 'doc-dashboard');
}
window.closePatientReportModal = closePatientReportModal;


/* ===== E-PRESCRIPTION + EDITABLE CONSULTATION NOTES (doctor portal) ===== */
const CONSULT_STORE_KEY = 'vc_doc_consult_v1';
let DOC_CONSULT = (function () { try { return JSON.parse(localStorage.getItem(CONSULT_STORE_KEY) || '{}'); } catch (e) { return {}; } })();
function _persistConsult() { try { localStorage.setItem(CONSULT_STORE_KEY, JSON.stringify(DOC_CONSULT)); } catch (e) {} }
function _consultKey(it) { return ((DOC_SESSION && DOC_SESSION.doctor && DOC_SESSION.doctor.doctorId) || 'doc') + '::' + it.id; }
function _getConsult(it) { const k = _consultKey(it); if (!DOC_CONSULT[k]) DOC_CONSULT[k] = { notes: null, rxList: [] }; return DOC_CONSULT[k]; }
function _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _fmtTime(ts) { return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
function _fmtDate(ts) { return new Date(ts).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); }

const RX_FREQ = [
  { v: 'OD', label: 'OD · Once daily' }, { v: 'BD', label: 'BD · Twice daily' }, { v: 'TDS', label: 'TDS · Thrice daily' },
  { v: 'QID', label: 'QID · 4 times daily' }, { v: 'HS', label: 'HS · At bedtime' }, { v: 'SOS', label: 'SOS · If needed' }, { v: 'STAT', label: 'STAT · Immediately' },
];
const RX_TIMING = ['After food', 'Before food', 'With food', 'Empty stomach', 'Any time'];
const RX_MED_SUGGESTIONS = [
  'Tab. Paracetamol 500mg', 'Tab. Paracetamol 650mg', 'Tab. Ibuprofen 400mg', 'Tab. Azithromycin 500mg', 'Cap. Amoxicillin 500mg',
  'Tab. Amoxicillin + Clavulanic Acid 625mg', 'Tab. Cetirizine 10mg', 'Tab. Levocetirizine 5mg', 'Tab. Montelukast 10mg',
  'Tab. Pantoprazole 40mg', 'Cap. Omeprazole 20mg', 'Tab. Domperidone 10mg', 'Tab. Ondansetron 4mg', 'Tab. Metformin 500mg',
  'Tab. Glimepiride 1mg', 'Tab. Amlodipine 5mg', 'Tab. Telmisartan 40mg', 'Tab. Atorvastatin 20mg', 'Tab. Rosuvastatin 10mg',
  'Tab. Metoprolol 25mg', 'Tab. Ecosprin 75mg', 'Tab. Clopidogrel 75mg', 'Tab. Levothyroxine 50mcg', 'Tab. Vitamin D3 60000 IU',
  'Tab. Iron + Folic Acid', 'ORS sachet', 'Syp. Cough syrup (as directed)',
];
const NOTE_TEMPLATES = {
  soap: 'S (Subjective): \nO (Objective): \nA (Assessment): \nP (Plan): ',
  viral: 'S: Fever, body ache, sore throat for __ days.\nO: Temp __ °F, throat congested, chest clear.\nA: Viral fever / URTI.\nP: Symptomatic treatment, hydration, rest. Review if fever persists beyond 3 days.',
  htn: 'S: Follow-up for hypertension; medicine compliance __.\nO: BP __/__ mmHg, Pulse __ bpm.\nA: Hypertension — controlled / uncontrolled.\nP: Continue / adjust medicines. Low-salt diet, daily walk. Review in __ weeks.',
  dm: 'S: Follow-up for diabetes; symptoms __.\nO: FBS __ mg/dL, PPBS __ mg/dL, HbA1c __ %.\nA: Type 2 diabetes — controlled / uncontrolled.\nP: Continue / adjust medicines. Diet and exercise counselling. Repeat HbA1c in 3 months.',
};

/* ---------- Editable consultation notes ---------- */
let _cnTimer = null, _cnFlush = null, _cnRec = null;

function _notesSectionHtml(it) {
  const c = _getConsult(it);
  const text = c.notes ? c.notes.text : ((it.report && it.report.notes) || '');
  const saved = c.notes ? '<i class="fas fa-check-circle"></i> Saved ' + _fmtTime(c.notes.updatedAt) : '';
  return `
  <div id="cn-wrap">
    <div style="text-align:right;min-height:18px;margin-bottom:6px"><span id="cn-status" class="rx-status">${saved}</span></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
      <button type="button" class="rx-chip" data-tpl="soap">SOAP</button>
      <button type="button" class="rx-chip" data-tpl="viral">Viral fever</button>
      <button type="button" class="rx-chip" data-tpl="htn">Hypertension f/u</button>
      <button type="button" class="rx-chip" data-tpl="dm">Diabetes f/u</button>
      <button type="button" class="rx-chip" id="cn-mic"><i class="fas fa-microphone"></i> Dictate</button>
    </div>
    <textarea id="cn-text" rows="5" class="rx-input" placeholder="Type consultation notes…" style="resize:vertical;line-height:1.5">${_esc(text)}</textarea>
    <div style="display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap">
      <button type="button" id="cn-save" class="btn btn-primary btn-sm"><i class="fas fa-save"></i> Save Notes</button>
      <span style="font-size:.74rem;color:#94a3b8">Drafts auto-save as you type.</span>
    </div>
  </div>`;
}

function _saveNotes(it, text, manual) {
  const c = _getConsult(it);
  c.notes = { text, updatedAt: Date.now() };
  if (it.report) it.report.notes = text;
  _persistConsult();
  if (manual && it._real && DOC_SESSION && DOC_SESSION.hospitalId !== 'demo_hospital') {
    updateDoc(doc(db, 'appointments', it.id), { doctorNotes: text }).catch(e => console.warn('Notes sync failed', e));
  }
}

function _stopDictation() { if (_cnRec) { try { _cnRec.stop(); } catch (e) {} _cnRec = null; } }
function _flushConsultNotes() { if (_cnFlush) { clearTimeout(_cnTimer); const f = _cnFlush; _cnFlush = null; f(); } }
window._flushConsultNotes = _flushConsultNotes;

function _wireNotes(body, it) {
  _stopDictation(); clearTimeout(_cnTimer); _cnFlush = null;
  const ta = body.querySelector('#cn-text'), st = body.querySelector('#cn-status');
  if (!ta) return;
  const doSave = (manual) => {
    _saveNotes(it, ta.value, manual); _cnFlush = null;
    st.className = 'rx-status'; st.innerHTML = '<i class="fas fa-check-circle"></i> ' + (manual ? 'Saved ' : 'Draft saved ') + _fmtTime(Date.now());
    if (window._tlRefresh) window._tlRefresh();
  };
  ta.addEventListener('input', () => {
    st.className = 'rx-status dirty'; st.textContent = 'Typing…';
    clearTimeout(_cnTimer); _cnFlush = () => doSave(false); _cnTimer = setTimeout(() => doSave(false), 900);
  });
  body.querySelector('#cn-save').addEventListener('click', () => { clearTimeout(_cnTimer); doSave(true); toast('Notes saved ✅', 'success'); });
  body.querySelectorAll('.rx-chip[data-tpl]').forEach(b => b.addEventListener('click', () => {
    const t = NOTE_TEMPLATES[b.dataset.tpl]; if (!t) return;
    ta.value = ta.value.trim() ? ta.value.replace(/\s+$/, '') + '\n\n' + t : t;
    ta.dispatchEvent(new Event('input')); ta.focus();
  }));
  const mic = body.querySelector('#cn-mic');
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { mic.style.display = 'none'; return; }
  const micIdle = () => { mic.classList.remove('rec'); mic.innerHTML = '<i class="fas fa-microphone"></i> Dictate'; };
  mic.addEventListener('click', () => {
    if (_cnRec) { _stopDictation(); micIdle(); return; }
    const rec = new SR(); rec.lang = 'en-IN'; rec.continuous = true; rec.interimResults = false;
    rec.onresult = (e) => {
      let add = '';
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) add += e.results[i][0].transcript + ' ';
      if (add) { ta.value = ta.value + (ta.value && !/\s$/.test(ta.value) ? ' ' : '') + add; ta.dispatchEvent(new Event('input')); }
    };
    rec.onend = () => { if (_cnRec === rec) { _cnRec = null; micIdle(); } };
    rec.onerror = () => { toast('Dictation unavailable — check microphone permission', 'error'); };
    try { rec.start(); _cnRec = rec; mic.classList.add('rec'); mic.innerHTML = '<i class="fas fa-stop"></i> Stop'; } catch (e) {}
  });
}

/* ---------- E-Prescription writer ---------- */
function _rxSectionHtml(it) {
  const r = it.report || {};
  return `
  <div id="rx-writer">
    <datalist id="rx-med-list">${RX_MED_SUGGESTIONS.map(m => `<option value="${_esc(m)}"></option>`).join('')}</datalist>
    <label class="rx-lbl">Diagnosis</label>
    <input id="rx-dx" class="rx-input" type="text" value="${_esc(r.diagnosis || '')}" placeholder="e.g. Stable Angina">
    <label class="rx-lbl" style="margin-top:12px">Medicines</label>
    <div id="rx-rows"></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">
      <button type="button" id="rx-add" class="rx-chip"><i class="fas fa-plus"></i> Add medicine</button>
      <button type="button" id="rx-load" class="rx-chip"><i class="fas fa-clone"></i> Load current medicines</button>
    </div>
    <div id="rx-warn" class="rx-warn" style="display:none"></div>
    <label class="rx-lbl" style="margin-top:12px">Investigations / lab tests advised <span style="text-transform:none;font-weight:600;color:#94a3b8">(optional)</span></label>
    <input id="rx-tests" class="rx-input" type="text" placeholder="e.g. ECG, 2D Echo, Lipid profile">
    <label class="rx-lbl" style="margin-top:12px">Advice / instructions <span style="text-transform:none;font-weight:600;color:#94a3b8">(optional)</span></label>
    <textarea id="rx-advice" rows="2" class="rx-input" style="resize:vertical" placeholder="e.g. Low-salt diet, avoid strenuous exercise, drink plenty of water"></textarea>
    <label class="rx-lbl" style="margin-top:12px">Review after</label>
    <select id="rx-review" class="rx-input" style="max-width:240px">
      <option value="0">No review needed</option>
      <option value="7">7 days</option>
      <option value="15">15 days</option>
      <option value="30">1 month</option>
    </select>
    <div style="margin-top:14px"><button type="button" id="rx-issue" class="btn btn-sm" style="background:#a21caf;color:#fff"><i class="fas fa-file-signature"></i> Preview &amp; Issue Prescription</button></div>
    <div id="rx-history"></div>
  </div>`;
}

function _medBase(n) {
  return String(n).toLowerCase().replace(/\b(tab|tablet|cap|capsule|syp|syrup|inj)\b\.?/g, '').replace(/[\d.]+\s*(mg|mcg|ml|iu|g)?/g, '').replace(/[^a-z+ ]/g, ' ').replace(/\s+/g, ' ').trim();
}
function _parseMed(s) {
  let name = String(s).trim(), freq = 'OD';
  const m = name.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (m) { const f = m[2].toUpperCase().trim(); if (RX_FREQ.some(x => x.v === f)) { name = m[1]; freq = f; } }
  return { name, freq, timing: 'After food', dur: '' };
}
function _blankMed() { return { name: '', freq: 'OD', timing: 'After food', dur: '' }; }

function _wireRx(body, it) {
  const rowsEl = body.querySelector('#rx-rows');
  if (!rowsEl) return;
  const r = it.report || {};
  let items = [_blankMed()];

  function checkDup() {
    const seen = {}, dups = [];
    items.forEach(m => { const b = _medBase(m.name); if (!b) return; if (seen[b]) { if (!dups.includes(m.name.trim())) dups.push(m.name.trim()); } else seen[b] = 1; });
    const w = body.querySelector('#rx-warn');
    if (dups.length) { w.style.display = 'block'; w.innerHTML = '<i class="fas fa-triangle-exclamation"></i> Possible duplicate medicine: ' + dups.map(_esc).join(', '); }
    else { w.style.display = 'none'; }
  }

  function renderRows() {
    rowsEl.innerHTML = '';
    items.forEach((m, i) => {
      const row = document.createElement('div'); row.className = 'rx-row';
      row.innerHTML = `
        <input class="rx-input rx-name" list="rx-med-list" placeholder="Medicine name & strength (e.g. Tab. Telmisartan 40mg)" value="${_esc(m.name)}">
        <select class="rx-input rx-freq">${RX_FREQ.map(f => `<option value="${f.v}" ${f.v === m.freq ? 'selected' : ''}>${f.label}</option>`).join('')}</select>
        <select class="rx-input rx-timing">${RX_TIMING.map(t => `<option ${t === m.timing ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <input class="rx-input rx-dur" placeholder="Duration (e.g. 14 days)" value="${_esc(m.dur)}">
        <button type="button" class="rx-del" title="Remove"><i class="fas fa-times"></i></button>`;
      row.querySelector('.rx-name').addEventListener('input', e => { m.name = e.target.value; checkDup(); });
      row.querySelector('.rx-freq').addEventListener('change', e => { m.freq = e.target.value; });
      row.querySelector('.rx-timing').addEventListener('change', e => { m.timing = e.target.value; });
      row.querySelector('.rx-dur').addEventListener('input', e => { m.dur = e.target.value; });
      row.querySelector('.rx-del').addEventListener('click', () => { items.splice(i, 1); if (!items.length) items.push(_blankMed()); renderRows(); checkDup(); });
      rowsEl.appendChild(row);
    });
  }

  function renderHistory() {
    const list = _getConsult(it).rxList || [];
    const el = body.querySelector('#rx-history');
    if (!list.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="rx-lbl" style="margin:16px 0 6px">Issued prescriptions</div>' + list.map((x, i) => `
      <div class="rx-hist"><div><strong>${_esc(x.no)}</strong><div style="font-size:.74rem;color:#94a3b8">${_fmtDate(x.issuedAt)} · ${x.items.length} medicine${x.items.length > 1 ? 's' : ''}</div></div>
      <button type="button" class="rx-chip" data-i="${i}"><i class="fas fa-eye"></i> View</button></div>`).join('');
    el.querySelectorAll('button[data-i]').forEach(b => b.addEventListener('click', () => openRxPreview(list[+b.dataset.i])));
  }

  body.querySelector('#rx-add').addEventListener('click', () => {
    if (items.length === 1 && !items[0].name.trim() && !items[0].dur.trim()) { items[0].name = ''; }
    items.push(_blankMed()); renderRows();
    const names = rowsEl.querySelectorAll('.rx-name'); if (names.length) names[names.length - 1].focus();
  });
  body.querySelector('#rx-load').addEventListener('click', () => {
    const cur = (r.medicines || []).filter(s => s && !/^none/i.test(s));
    if (!cur.length) { toast('No current medicines on file for this patient', 'info'); return; }
    const have = new Set(items.map(m => m.name.trim().toLowerCase()));
    const fresh = cur.map(_parseMed).filter(m => !have.has(m.name.trim().toLowerCase()));
    items = items.filter(m => m.name.trim() || m.dur.trim()).concat(fresh);
    if (!items.length) items = [_blankMed()];
    renderRows(); checkDup();
  });

  body.querySelector('#rx-issue').addEventListener('click', async () => {
    const valid = items.filter(m => m.name.trim()).map(m => ({ name: m.name.trim(), freq: m.freq, timing: m.timing, dur: m.dur.trim() }));
    if (!valid.length) { toast('Add at least one medicine', 'error'); return; }
    _flushConsultNotes();
    const dr = (DOC_SESSION && DOC_SESSION.doctor) || {}, hosp = (DOC_SESSION && DOC_SESSION.hospital) || {};
    const now = Date.now(), d8 = new Date(now).toISOString().slice(0, 10).replace(/-/g, '');
    const reviewDays = parseInt(body.querySelector('#rx-review').value, 10) || 0;
    const rx = {
      id: 'rx-' + now, no: 'VC-' + d8 + '-' + Math.random().toString(36).slice(2, 6).toUpperCase(), issuedAt: now,
      apptId: it.id, patientId: (it._raw && it._raw.patientId) || null, patient: it.patient, age: r.age || '', gender: r.gender || '',
      diagnosis: body.querySelector('#rx-dx').value.trim(), items: valid,
      tests: body.querySelector('#rx-tests').value.trim(), advice: body.querySelector('#rx-advice').value.trim(), reviewDays,
      doctor: { name: /^dr\.?\s/i.test(dr.name || '') ? dr.name : 'Dr. ' + (dr.name || ''), spec: dr.spec || '', qual: dr.qual || '', regNo: dr.regNo || dr.registrationNo || '', doctorId: dr.doctorId || '' },
      hospital: { name: hosp.hospitalName || hosp.name || '', address: hosp.address || '', contact: hosp.contact || '', regNumber: hosp.regNumber || '' },
    };
    const c = _getConsult(it);
    c.rxList.unshift(rx);
    if (it.report) { it.report.medicines = valid.map(m => m.name + ' (' + m.freq + ')'); if (rx.diagnosis) it.report.diagnosis = rx.diagnosis; }
    _persistConsult();

    // refresh the read-only "Prescribed Medicines" list in this modal
    const pm = body.querySelector('#pm-meds-list');
    if (pm) pm.innerHTML = valid.map(m => `<li>${_esc(m.name)} (${_esc(m.freq)})</li>`).join('');

    // hook into the existing Follow-up Automation
    if (reviewDays) {
      const f = setFollowup(it, reviewDays);
      const fuSel = body.querySelector('#followup-days-select'), fuSt = body.querySelector('#followup-status');
      if (fuSel) fuSel.value = String(reviewDays);
      if (fuSt) fuSt.innerHTML = _followupStatusHtml(f) + '<br>Reminder will be sent to the patient automatically.';
      renderFollowupDue();
    }
    renderHistory();
    if (window._tlRefresh) window._tlRefresh();
    openRxPreview(rx);
    toast('Prescription ' + rx.no + ' issued ✅', 'success');

    // best-effort cloud copy for real (non-demo) appointments
    if (DOC_SESSION && DOC_SESSION.hospitalId !== 'demo_hospital' && it._real) {
      try {
        await addDoc(collection(db, 'prescriptions'), Object.assign({}, rx, {
          hospitalId: DOC_SESSION.hospitalId, appointmentId: it.id,
          patientId: (it._raw && it._raw.patientId) || null, createdAt: serverTimestamp(),
        }));
        rx.cloud = true; _persistConsult();
      } catch (e) { console.warn('Prescription cloud save failed', e); }
    }
  });

  renderRows(); renderHistory();
}

/* ---------- Prescription sheet: preview / print / share ---------- */
function _rxSheetHtml(rx) {
  const d = rx.doctor || {}, h = rx.hospital || {};
  const freqLabel = v => ((RX_FREQ.find(f => f.v === v) || {}).label || v).replace(' · ', ' — ');
  const meds = rx.items.map((m, i) => `<tr><td>${i + 1}</td><td><strong>${_esc(m.name)}</strong></td><td>${_esc(freqLabel(m.freq))}</td><td>${_esc(m.timing)}</td><td>${_esc(m.dur || '—')}</td></tr>`).join('');
  const who = [rx.age ? rx.age + ' yrs' : '', rx.gender || ''].filter(Boolean).join(' / ') || '—';
  return `
  <div class="rxs">
    <div class="rxs-head">
      <div><div class="rxs-hosp">${_esc(h.name || 'Hospital')}</div><div class="rxs-small">${_esc(h.address || '')}</div><div class="rxs-small">${_esc(h.contact || '')}${h.regNumber ? ' · Reg. No: ' + _esc(h.regNumber) : ''}</div></div>
      <div class="rxs-dr"><strong>${_esc(d.name || '')}</strong><div class="rxs-small">${_esc(d.qual || '')}</div><div class="rxs-small">${_esc(d.spec || '')}</div>${d.regNo ? `<div class="rxs-small">Reg. No: ${_esc(d.regNo)}</div>` : ''}</div>
    </div>
    <div class="rxs-meta">
      <div><span>Patient</span><strong>${_esc(rx.patient)}</strong></div>
      <div><span>Age / Sex</span><strong>${_esc(who)}</strong></div>
      <div><span>Date</span><strong>${_fmtDate(rx.issuedAt)}</strong></div>
      <div><span>Rx No.</span><strong>${_esc(rx.no)}</strong></div>
    </div>
    ${rx.diagnosis ? `<div class="rxs-sec"><span>Diagnosis</span> ${_esc(rx.diagnosis)}</div>` : ''}
    <div class="rxs-rx">℞</div>
    <table class="rxs-table"><thead><tr><th>#</th><th>Medicine</th><th>Dose</th><th>Timing</th><th>Duration</th></tr></thead><tbody>${meds}</tbody></table>
    ${rx.tests ? `<div class="rxs-sec"><span>Investigations advised</span> ${_esc(rx.tests)}</div>` : ''}
    ${rx.advice ? `<div class="rxs-sec"><span>Advice</span> ${_esc(rx.advice).replace(/\n/g, '<br>')}</div>` : ''}
    ${rx.reviewDays ? `<div class="rxs-sec"><span>Review</span> After ${rx.reviewDays === 30 ? '1 month' : rx.reviewDays + ' days'}</div>` : ''}
    <div class="rxs-foot">
      <div class="rxs-small">Computer-generated prescription issued via VeraCare.</div>
      <div class="rxs-sign"><div class="rxs-signline">Issued by</div><strong>${_esc(d.name || '')}</strong></div>
    </div>
  </div>`;
}

function _rxShareText(rx) {
  const d = rx.doctor || {}, h = rx.hospital || {};
  const lines = [`*Prescription ${rx.no}*`, `${h.name || ''}`, `${d.name || ''}${d.spec ? ' (' + d.spec + ')' : ''}`, `Patient: ${rx.patient} · ${_fmtDate(rx.issuedAt)}`];
  if (rx.diagnosis) lines.push(`Diagnosis: ${rx.diagnosis}`);
  lines.push('', 'Medicines:');
  rx.items.forEach((m, i) => lines.push(`${i + 1}. ${m.name} — ${m.freq}, ${m.timing}${m.dur ? ', ' + m.dur : ''}`));
  if (rx.tests) lines.push('', `Tests: ${rx.tests}`);
  if (rx.advice) lines.push('', `Advice: ${rx.advice}`);
  if (rx.reviewDays) lines.push('', `Review after ${rx.reviewDays === 30 ? '1 month' : rx.reviewDays + ' days'}`);
  return lines.join('\n');
}

function openRxPreview(rx) {
  const box = document.getElementById('rx-preview-modal');
  box.innerHTML = `
    <div class="rx-bar rx-no-print">
      <button type="button" class="btn btn-primary btn-sm" id="rx-print-btn"><i class="fas fa-print"></i> Print / Save PDF</button>
      <button type="button" class="btn btn-outline btn-sm" id="rx-share-btn"><i class="fas fa-share-nodes"></i> Share</button>
      <button type="button" class="btn btn-outline btn-sm" id="rx-close-btn"><i class="fas fa-times"></i> Close</button>
    </div>
    ${_rxSheetHtml(rx)}`;
  box.querySelector('#rx-print-btn').addEventListener('click', printRx);
  box.querySelector('#rx-close-btn').addEventListener('click', closeRxPreview);
  box.querySelector('#rx-share-btn').addEventListener('click', async () => {
    const text = _rxShareText(rx);
    try {
      if (navigator.share) { await navigator.share({ title: 'Prescription ' + rx.no, text }); return; }
      await navigator.clipboard.writeText(text);
      toast('Prescription text copied — paste it into WhatsApp / SMS', 'success');
    } catch (e) { /* user cancelled share */ }
  });
  document.getElementById('rx-preview-modal-overlay').classList.add('open');
}
function closeRxPreview() { document.getElementById('rx-preview-modal-overlay').classList.remove('open'); }
function printRx() {
  document.body.classList.add('rx-printing');
  const done = () => { document.body.classList.remove('rx-printing'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(done, 60000);
  window.print();
}
window.openRxPreview = openRxPreview; window.closeRxPreview = closeRxPreview; window.printRx = printRx;

/* ===== PATIENT HISTORY TIMELINE (doctor portal) ===== */
// Demo-only earlier history for the sample patients (real patients get theirs from Firestore + this device's saved notes/prescriptions)
const DEMO_PATIENT_HISTORY = {
  ddt1: [
    { date: '2024-08-12', type: 'visit', title: 'First consultation — chest discomfort on exertion', dx: 'Suspected angina', detail: 'Started on aspirin and a statin. Treadmill test (TMT) advised.' },
    { date: '2024-08-12', type: 'rx', title: 'Medicines prescribed', detail: 'Tab. Ecosprin AV 75 · Tab. Atorvastatin 20mg (HS)' },
    { date: '2024-09-05', type: 'visit', title: 'TMT review', dx: 'Stable Angina', detail: 'Metoprolol 25mg added. Diet and lifestyle counselling given.' },
  ],
  ddt2: [
    { date: '2023-11-20', type: 'visit', title: 'Routine cardiology check-up', dx: 'No cardiac disease', detail: 'Family history of CAD. Baseline ECG normal. Annual review advised.' },
    { date: '2024-06-14', type: 'visit', title: 'BP 130/82 on repeat readings', dx: 'Borderline Hypertension', detail: 'Lifestyle modification advised. Home BP log requested.' },
  ],
  ddt3: [
    { date: '2024-06-18', type: 'procedure', title: 'Admitted — acute coronary syndrome', detail: 'Urgent angiography planned.' },
    { date: '2024-06-20', type: 'procedure', title: 'PTCA with stent to LAD', dx: 'Post-PTCA (LAD stent)', detail: 'Uneventful recovery. Discharged on dual antiplatelets and a statin.' },
    { date: '2024-07-05', type: 'visit', title: 'Post-discharge review', detail: 'Asymptomatic. Cardiac rehabilitation advised.' },
  ],
  ddt4: [],
  ddt5: [
    { date: '2023-09-10', type: 'visit', title: 'Hypertension diagnosed', dx: 'Hypertension', detail: 'Started Amlodipine 5mg. Salt restriction advised.' },
    { date: '2024-05-22', type: 'visit', title: 'BP uncontrolled on a single drug', dx: 'Resistant Hypertension (suspected)', detail: 'Telmisartan added. Home BP monitoring advised.' },
  ],
  ddt6: [
    { date: '2023-02-10', type: 'visit', title: 'Annual cardiac wellness check-up', dx: 'Normal', detail: 'No significant findings. Routine annual follow-up advised.' },
  ],
};

const _TL_TYPES = {
  visit:     { icon: 'fa-stethoscope',     color: '#2563eb', label: 'Visit',        group: 'visit' },
  procedure: { icon: 'fa-heart-pulse',     color: '#dc2626', label: 'Procedure',    group: 'visit' },
  rx:        { icon: 'fa-prescription',    color: '#a21caf', label: 'Prescription', group: 'rx' },
  lab:       { icon: 'fa-flask',           color: '#0d9488', label: 'Lab report',   group: 'lab' },
  note:      { icon: 'fa-notes-medical',   color: '#475569', label: 'Notes',        group: 'note' },
  followup:  { icon: 'fa-calendar-check',  color: '#ea580c', label: 'Follow-up',    group: 'plan' },
  referral:  { icon: 'fa-user-doctor',     color: '#16a34a', label: 'Referral',     group: 'plan' },
};
const _TL_FILTERS = [['all', 'All'], ['visit', 'Visits'], ['rx', 'Prescriptions'], ['lab', 'Labs'], ['note', 'Notes'], ['plan', 'Follow-up & referrals']];

function _parseTs(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) { const t = v.getTime(); return isNaN(t) ? null : t; }
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3]).getTime();
  const t = new Date(s).getTime();
  return isNaN(t) ? null : t;
}
function _startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
function _relAgo(ts) {
  const days = Math.floor((_startOfToday() - ts) / 86400000);
  if (days <= 0) return '';
  if (days < 31) return days + (days === 1 ? ' day ago' : ' days ago');
  if (days < 365) { const m = Math.round(days / 30); return m + (m === 1 ? ' month ago' : ' months ago'); }
  const y = Math.floor(days / 365); return y + (y === 1 ? ' year ago' : ' years ago');
}
function _labFlag(l, v) { return v > l.range[1] ? 'high' : (v < l.range[0] ? 'low' : 'ok'); }
function _tlBaseReport(it) { if (!it._baseReport) it._baseReport = JSON.parse(JSON.stringify(it.report || {})); return it._baseReport; }
function _hasMeds(arr) { return !!(arr && arr.length && !/^none/i.test(arr[0])); }

function _timelineLocalEvents(it) {
  const base = _tlBaseReport(it), c = _getConsult(it), T0 = _startOfToday(), ev = [];
  const latestRx = (c.rxList || [])[0];

  // Today's consultation
  ev.push({ ts: T0 + 2, today: true, type: 'visit', title: "Today's consultation" + (it.time ? ' · ' + it.time : ''),
    dx: latestRx ? latestRx.diagnosis : '', detail: base.complaint ? 'Complaint: ' + base.complaint : '', status: it.status });

  // Earlier history (demo seed)
  (DEMO_PATIENT_HISTORY[it.id] || []).forEach(h => { const ts = _parseTs(h.date); if (ts) ev.push({ ts, type: h.type, title: h.title, dx: h.dx, detail: h.detail }); });

  // Previous visit recorded on the patient's report
  const lv = _parseTs(base.lastVisit);
  if (lv) {
    ev.push({ ts: lv, type: 'visit', title: 'Previous visit', dx: base.diagnosis, detail: base.notes ? 'Notes: ' + base.notes : '' });
    if (_hasMeds(base.medicines)) ev.push({ ts: lv + 1, type: 'rx', title: 'Medicines prescribed', detail: base.medicines.join(' · ') });
  }

  // Lab reports (previous vs latest)
  const labs = base.labs || [];
  if (labs.length) {
    const abn = labs.filter(l => _labFlag(l, l.current) !== 'ok');
    ev.push({ ts: T0 + 1, type: 'lab', flag: abn.length ? 'warn' : 'ok',
      title: abn.length ? `Latest lab report — ${abn.length} of ${labs.length} out of range` : `Latest lab report — all ${labs.length} within range`,
      chips: labs.map(l => { const f = _labFlag(l, l.current); return { flag: f, text: `${l.test} ${l.current} ${l.unit}${f === 'high' ? ' ↑' : f === 'low' ? ' ↓' : ''} (was ${l.previous})` }; }) });
    if (lv) {
      const abnP = labs.filter(l => _labFlag(l, l.previous) !== 'ok');
      ev.push({ ts: lv + 2, type: 'lab', flag: abnP.length ? 'warn' : 'ok',
        title: abnP.length ? `Previous lab report — ${abnP.length} of ${labs.length} out of range` : `Previous lab report — all ${labs.length} within range`,
        chips: labs.map(l => { const f = _labFlag(l, l.previous); return { flag: f, text: `${l.test} ${l.previous} ${l.unit}${f === 'high' ? ' ↑' : f === 'low' ? ' ↓' : ''}` }; }) });
    }
  }

  // Saved on this device: prescriptions + consultation notes
  (c.rxList || []).forEach(rx => ev.push({ ts: rx.issuedAt, showTime: true, type: 'rx', title: 'Prescription ' + rx.no, dx: rx.diagnosis,
    detail: rx.items.map(m => `${m.name} (${m.freq}${m.dur ? ', ' + m.dur : ''})`).join(' · '), action: { label: 'View', fn: () => openRxPreview(rx) } }));
  if (c.notes && c.notes.text && c.notes.text.trim()) {
    const t = c.notes.text.trim().replace(/\s+/g, ' ');
    ev.push({ ts: c.notes.updatedAt, showTime: true, type: 'note', title: 'Consultation notes saved', detail: t.length > 160 ? t.slice(0, 160) + '…' : t });
  }

  // Follow-ups and referrals from the existing automation features
  DOC_FOLLOWUPS.filter(f => f.id === it.id).forEach(f => {
    const set = _parseTs(f.setDate), due = _parseTs(f.dueDate);
    if (!set) return;
    ev.push({ ts: set, type: 'followup', title: 'Follow-up scheduled — ' + (FOLLOWUP_LABELS[f.days] || f.days + ' days'),
      detail: 'Due ' + (due ? _fmtDate(due) : '—') + (f.completed ? ' · completed' : ''), flag: (!f.completed && due && due < T0) ? 'warn' : undefined });
  });
  DOC_REFERRALS.filter(r => r.patientId === it.id).forEach(r => {
    const ts = _parseTs(r.sentDate); if (!ts) return;
    ev.push({ ts, type: 'referral', title: `Referred to ${r.specialist} (${r.specialization})`, detail: r.reason });
    const T = { viewed: 'Referral received by specialist', accepted: 'Referral accepted', rejected: 'Referral rejected', booked: 'Referral appointment scheduled', consulted: 'Specialist consultation completed', followup: 'Referral follow-up recorded' };
    (r.events || []).forEach(e => { const t = _parseTs(e.ts); if (T[e.type] && t) ev.push({ ts: t, showTime: true, type: 'referral', title: `${T[e.type]} — ${r.specialist}`, detail: e.note || '' }); });
  });
  return ev;
}

// Earlier appointments + prescriptions of the same patient at this hospital (real accounts only)
async function _loadRealHistory(it) {
  const pid = it._raw && it._raw.patientId, ev = [];
  if (!pid || !DOC_SESSION || DOC_SESSION.hospitalId === 'demo_hospital') return ev;
  const localNos = new Set((_getConsult(it).rxList || []).map(x => x.no));
  try {
    const raw = await getDocs(collection(db, 'appointments'));
    raw.docs.forEach(d => {
      const a = d.data();
      if (d.id === it.id || a.patientId !== pid || a.hospitalId !== DOC_SESSION.hospitalId) return;
      const ts = _parseTs(a.date) || (a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : null);
      if (!ts) return;
      ev.push({ ts, type: 'visit', status: a.status, title: (a.purpose || 'Consultation') + (a.timeSlot ? ' · ' + a.timeSlot : ''),
        detail: [a.notes ? 'Patient note: ' + a.notes : '', a.doctorNotes ? 'Doctor notes: ' + a.doctorNotes : ''].filter(Boolean).join(' · ') });
    });
  } catch (e) { /* history is best-effort */ }
  try {
    const rs = await getDocs(collection(db, 'prescriptions'));
    rs.docs.forEach(d => {
      const r = d.data();
      if (r.patientId !== pid || r.hospitalId !== DOC_SESSION.hospitalId || localNos.has(r.no) || !r.items) return;
      ev.push({ ts: r.issuedAt, showTime: true, type: 'rx', title: 'Prescription ' + r.no, dx: r.diagnosis,
        detail: r.items.map(m => `${m.name} (${m.freq}${m.dur ? ', ' + m.dur : ''})`).join(' · '), action: { label: 'View', fn: () => openRxPreview(r) } });
    });
  } catch (e) { /* history is best-effort */ }
  return ev;
}

function _timelineSectionHtml(it) {
  return `
  <div id="pt-timeline">
    <div id="tl-stats" class="tl-stats"></div>
    <div id="tl-dx" style="margin-bottom:10px"></div>
    <div id="tl-filters" style="display:flex;gap:6px;flex-wrap:wrap"></div>
    <div id="tl-list" class="tl-list"></div>
    <div id="tl-more" style="margin-top:4px"></div>
  </div>`;
}

function _wireTimeline(body, it) {
  const root = body.querySelector('#pt-timeline');
  if (!root) return;
  const st = { filter: 'all', expanded: false, extra: [] };
  const LIMIT = 6;

  function render() {
    const T0 = _startOfToday();
    const evs = _timelineLocalEvents(it).concat(st.extra).sort((a, b) => b.ts - a.ts);
    const base = _tlBaseReport(it), c = _getConsult(it);

    // Snapshot tiles
    const past = evs.filter(e => _TL_TYPES[e.type].group === 'visit' && !e.today);
    const lastVisit = past[0];
    const latestRx = (c.rxList || [])[0];
    const medCount = latestRx ? latestRx.items.length : (_hasMeds(base.medicines) ? base.medicines.length : 0);
    const latestLab = evs.find(e => e.type === 'lab' && /^Latest/.test(e.title));
    const abnLabs = latestLab ? latestLab.chips.filter(x => x.flag !== 'ok').length : null;
    const nextFu = DOC_FOLLOWUPS.filter(f => f.id === it.id && !f.completed).map(f => _parseTs(f.dueDate)).filter(Boolean).sort((a, b) => a - b)[0];
    root.querySelector('#tl-stats').innerHTML = [
      ['Past visits', past.length],
      ['Last visit', lastVisit ? _fmtDate(lastVisit.ts) : '—'],
      ['Current medicines', medCount],
      ['Labs out of range', abnLabs == null ? '—' : abnLabs],
      ['Next follow-up', nextFu ? (nextFu < T0 ? 'Overdue · ' : '') + _fmtDate(nextFu) : '—'],
    ].map(([k, v]) => `<div class="tl-stat"><span>${k}</span><strong>${_esc(v)}</strong></div>`).join('');

    // Diagnoses seen
    const seen = [], dxs = [];
    evs.forEach(e => { const d = (e.dx || '').trim(), key = d.toLowerCase(); if (d && !seen.includes(key)) { seen.push(key); dxs.push(d); } });
    root.querySelector('#tl-dx').innerHTML = dxs.length
      ? '<span class="rx-lbl" style="display:inline;margin-right:6px">Diagnoses on record</span>' + dxs.map(d => `<span class="tl-dxchip">${_esc(d)}</span>`).join('')
      : '';

    // Filters
    const fEl = root.querySelector('#tl-filters');
    fEl.innerHTML = _TL_FILTERS.map(([k, l]) => `<button type="button" class="rx-chip${st.filter === k ? ' tl-on' : ''}" data-f="${k}">${l}</button>`).join('');
    fEl.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { st.filter = b.dataset.f; st.expanded = false; render(); }));

    // Events
    const filtered = evs.filter(e => st.filter === 'all' || _TL_TYPES[e.type].group === st.filter);
    const shown = st.expanded ? filtered : filtered.slice(0, LIMIT);
    const list = root.querySelector('#tl-list');
    if (!filtered.length) {
      list.innerHTML = '<p style="font-size:.82rem;color:#64748b;margin:10px 0 0">Nothing to show for this filter yet.</p>';
    } else {
      list.innerHTML = shown.map((e, i) => {
        const t = _TL_TYPES[e.type];
        const isToday = e.ts >= T0;
        const when = isToday ? 'Today' + (e.showTime ? ', ' + _fmtTime(e.ts) : '') : _fmtDate(e.ts) + (_relAgo(e.ts) ? ' · ' + _relAgo(e.ts) : '');
        return `
        <div class="tl-item">
          <div class="tl-dot" style="background:${t.color}"><i class="fas ${t.icon}"></i></div>
          <div class="tl-card${e.flag === 'warn' ? ' warn' : ''}">
            <div class="tl-top"><span class="tl-date">${_esc(when)}</span><span class="tl-badge" style="color:${t.color}">${t.label}</span>${e.status ? `<span class="tl-badge" style="color:#64748b">${_esc(e.status)}</span>` : ''}</div>
            <div class="tl-title">${_esc(e.title)}</div>
            ${e.dx ? `<div class="tl-sub"><span>Dx</span> ${_esc(e.dx)}</div>` : ''}
            ${e.detail ? `<div class="tl-detail">${_esc(e.detail)}</div>` : ''}
            ${e.chips ? `<div class="tl-chips">${e.chips.map(x => `<span class="tl-lab ${x.flag}">${_esc(x.text)}</span>`).join('')}</div>` : ''}
            ${e.action ? `<button type="button" class="rx-chip" data-a="${i}" style="margin-top:8px"><i class="fas fa-eye"></i> ${_esc(e.action.label)}</button>` : ''}
          </div>
        </div>`;
      }).join('');
      list.querySelectorAll('button[data-a]').forEach(b => b.addEventListener('click', () => shown[+b.dataset.a].action.fn()));
    }

    // Empty-history hint + show more
    const hint = !past.length && st.filter === 'all'
      ? '<p style="font-size:.8rem;color:#64748b;margin:6px 0 0"><i class="fas fa-circle-info"></i> No earlier visits on file — this looks like a first visit.</p>' : '';
    const more = filtered.length > LIMIT
      ? `<button type="button" class="rx-chip" id="tl-toggle">${st.expanded ? 'Show less' : 'Show all (' + filtered.length + ')'}</button>` : '';
    const mEl = root.querySelector('#tl-more');
    mEl.innerHTML = hint + more;
    const tg = mEl.querySelector('#tl-toggle'); if (tg) tg.addEventListener('click', () => { st.expanded = !st.expanded; render(); });
  }

  window._tlRefresh = render;
  render();
  _loadRealHistory(it).then(ev => { if (ev.length) { st.extra = ev; render(); } });
}

/* ===== PATIENT PORTAL: MY PRESCRIPTIONS ===== */
function _durToMs(d) {
  const m = String(d || '').match(/(\d+)\s*(day|week|wk|month|mo)/i);
  if (!m) return null;
  const n = +m[1], u = m[2].toLowerCase();
  return n * (u.startsWith('d') ? 1 : u.startsWith('w') ? 7 : 30) * 86400000;
}
function _courseChip(issuedAt, dur) {
  const ms = _durToMs(dur); if (!ms) return '';
  const days = Math.ceil((issuedAt + ms - Date.now()) / 86400000);
  return days > 0
    ? `<div><span class="tl-lab ok">${days} day${days > 1 ? 's' : ''} left</span></div>`
    : '<div><span class="tl-lab" style="background:#f1f5f9;color:#64748b;border-color:#e2e8f0">Course completed</span></div>';
}
function _activeMedCount(rx) { return (rx.items || []).filter(m => { const ms = _durToMs(m.dur); return ms && rx.issuedAt + ms > Date.now(); }).length; }

async function _fetchMyPrescriptions() {
  const uid = CU && CU.uid; if (!uid) return [];
  const byNo = {};
  // copies issued from this device (still shown if cloud sync is blocked by Firestore rules)
  Object.values(DOC_CONSULT || {}).forEach(c => (c.rxList || []).forEach(rx => { if (rx.patientId === uid) byNo[rx.no] = rx; }));
  try {
    const rs = await getDocs(collection(db, 'prescriptions'));
    rs.docs.forEach(d => { const r = d.data(); if (r.patientId === uid && Array.isArray(r.items) && r.no) byNo[r.no] = r; });
  } catch (e) { console.warn('Could not load prescriptions from cloud', e); }
  return Object.values(byNo).sort((a, b) => b.issuedAt - a.issuedAt);
}

function _explainRx(rx) {
  const text = rx.items.map(m => `${m.name} ${m.freq} ${m.timing.toLowerCase()}${m.dur ? ' for ' + m.dur : ''}`).join(', ');
  switchTab('patient', 'p-rxdecoder');
  setTimeout(() => { if (window.rxSendExample) window.rxSendExample(text); }, 350);
}
async function _shareRx(rx) {
  const text = _rxShareText(rx);
  try {
    if (navigator.share) { await navigator.share({ title: 'Prescription ' + rx.no, text }); return; }
    await navigator.clipboard.writeText(text);
    toast('Prescription text copied to clipboard', 'success');
  } catch (e) { /* cancelled */ }
}
function _sampleRx() {
  return { id: 'rx-sample', no: 'SAMPLE', issuedAt: Date.now(), patient: (UD && UD.name) || 'Patient', age: '', gender: '',
    diagnosis: 'Sample — Seasonal viral fever',
    items: [{ name: 'Tab. Paracetamol 650mg', freq: 'TDS', timing: 'After food', dur: '3 days' }, { name: 'Tab. Cetirizine 10mg', freq: 'HS', timing: 'After food', dur: '5 days' }],
    tests: '', advice: 'Take plenty of fluids and rest. This is a sample to show how your prescriptions will look.', reviewDays: 7,
    doctor: { name: 'Dr. Sample Doctor', spec: 'General Physician', qual: 'MBBS' }, hospital: { name: 'Sample Hospital', address: '', contact: '', regNumber: '' } };
}

async function loadMyPrescriptions() {
  const list = document.getElementById('p-rx-list'), sum = document.getElementById('p-rx-summary');
  if (!list) return;
  sum.innerHTML = '';
  list.innerHTML = '<div style="text-align:center;padding:40px;color:var(--gray)"><i class="fas fa-spinner fa-spin" style="font-size:1.8rem;opacity:.4;display:block;margin-bottom:12px"></i>Loading…</div>';
  const rxs = await _fetchMyPrescriptions();
  if (!rxs.length) {
    list.innerHTML = `<div style="text-align:center;padding:48px 20px;color:var(--gray)">
      <i class="fas fa-prescription" style="font-size:2.5rem;opacity:.25;display:block;margin-bottom:14px"></i>
      <strong>No prescriptions yet</strong>
      <p style="font-size:.85rem;margin:6px 0 16px">When your doctor issues a prescription after a consultation, it will appear here.</p>
      <button class="btn btn-outline btn-sm" id="p-rx-sample"><i class="fas fa-eye"></i> Preview a sample prescription</button></div>`;
    document.getElementById('p-rx-sample').addEventListener('click', () => openRxPreview(_sampleRx()));
    return;
  }
  const active = rxs.reduce((n, r) => n + _activeMedCount(r), 0);
  sum.innerHTML = `<div class="tl-stats" style="grid-template-columns:repeat(3,1fr);margin-top:0">
    <div class="tl-stat"><span>Prescriptions</span><strong>${rxs.length}</strong></div>
    <div class="tl-stat"><span>Last issued</span><strong>${_fmtDate(rxs[0].issuedAt)}</strong></div>
    <div class="tl-stat"><span>Medicines in course</span><strong>${active}</strong></div></div>`;
  list.innerHTML = '';
  rxs.forEach(rx => {
    const d = rx.doctor || {}, h = rx.hospital || {};
    const rows = rx.items.map((m, i) => `<tr><td>${i + 1}</td><td><strong>${_esc(m.name)}</strong></td><td>${_esc((RX_FREQ.find(f => f.v === m.freq) || {}).label || m.freq)}</td><td>${_esc(m.timing)}</td><td>${_esc(m.dur || '—')}${_courseChip(rx.issuedAt, m.dur)}</td></tr>`).join('');
    const card = document.createElement('div'); card.className = 'card pr-card';
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px">
        <div><div style="font-weight:800;color:#a21caf;font-size:.95rem"><i class="fas fa-prescription"></i> ${_esc(rx.no)}</div>
          <div style="font-size:.78rem;color:var(--gray)">${_fmtDate(rx.issuedAt)}${_relAgo(rx.issuedAt) ? ' · ' + _relAgo(rx.issuedAt) : ''}</div></div>
        <div style="text-align:right"><div style="font-weight:700;font-size:.9rem">${_esc(d.name || '')}</div>
          <div style="font-size:.78rem;color:var(--gray)">${_esc(d.spec || '')}${h.name ? ' · ' + _esc(h.name) : ''}</div></div>
      </div>
      ${rx.diagnosis ? `<div class="rxs-sec" style="margin-top:0"><span>Diagnosis</span> ${_esc(rx.diagnosis)}</div>` : ''}
      <div style="overflow-x:auto"><table class="rxs-table"><thead><tr><th>#</th><th>Medicine</th><th>Dose</th><th>Timing</th><th>Duration</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${rx.tests ? `<div class="rxs-sec"><span>Tests advised</span> ${_esc(rx.tests)}</div>` : ''}
      ${rx.advice ? `<div class="rxs-sec"><span>Advice</span> ${_esc(rx.advice).replace(/\n/g, '<br>')}</div>` : ''}
      ${rx.reviewDays ? `<div class="rxs-sec"><span>Review</span> After ${rx.reviewDays === 30 ? '1 month' : rx.reviewDays + ' days'}</div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
        <button type="button" class="btn btn-primary btn-sm" data-act="view"><i class="fas fa-file-pdf"></i> View / Print</button>
        <button type="button" class="btn btn-outline btn-sm" data-act="explain"><i class="fas fa-wand-magic-sparkles"></i> Explain in simple words</button>
        <button type="button" class="btn btn-outline btn-sm" data-act="share"><i class="fas fa-share-nodes"></i> Share</button>
      </div>`;
    card.querySelector('[data-act="view"]').addEventListener('click', () => openRxPreview(rx));
    card.querySelector('[data-act="explain"]').addEventListener('click', () => _explainRx(rx));
    card.querySelector('[data-act="share"]').addEventListener('click', () => _shareRx(rx));
    list.appendChild(card);
  });
}
window.loadMyPrescriptions = loadMyPrescriptions;
document.getElementById('btn-refresh-myrx')?.addEventListener('click', loadMyPrescriptions);

/* ===== NOTIFICATIONS + DECLINE / RESCHEDULE (doctor portal) ===== */
const NOTIF_KEY = 'vc_doc_notif_v1';
let DOC_NOTIF = (function () { try { return JSON.parse(localStorage.getItem(NOTIF_KEY) || '{}'); } catch (e) { return {}; } })();
let DOC_NOTIFS = [];
let _notifOwner = null;

function _nState() {
  const k = (DOC_SESSION && DOC_SESSION.doctor && DOC_SESSION.doctor.doctorId) || 'doc';
  if (!DOC_NOTIF[k]) DOC_NOTIF[k] = { read: {}, seen: {}, log: [] };
  return DOC_NOTIF[k];
}
function _persistNotif() { try { localStorage.setItem(NOTIF_KEY, JSON.stringify(DOC_NOTIF)); } catch (e) {} }
function _logActivity(text) { const st = _nState(); st.log.unshift({ ts: Date.now(), text }); st.log = st.log.slice(0, 20); _persistNotif(); }
function _agoShort(ts) {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return 'Just now';
  const m = Math.floor(s / 60); if (m < 60) return m + ' min ago';
  const h = Math.floor(m / 60); if (h < 24) return h + ' hr ago';
  const d = Math.floor(h / 24); return d + (d === 1 ? ' day ago' : ' days ago');
}

const NOTIF_KINDS = {
  emergency: { icon: 'fa-triangle-exclamation', color: '#dc2626' },
  high:      { icon: 'fa-circle-exclamation',   color: '#ea580c' },
  lab:       { icon: 'fa-flask',                color: '#0d9488' },
  request:   { icon: 'fa-user-clock',           color: '#2563eb' },
  followup:  { icon: 'fa-calendar-check',       color: '#c2410c' },
  referral:  { icon: 'fa-share-nodes',          color: '#7c3aed' },
};

function _labDeviation(l, v) {
  if (v > l.range[1]) return (v - l.range[1]) / (l.range[1] || 1);
  if (v < l.range[0]) return (l.range[0] - v) / (l.range[0] || 1);
  return 0;
}

// Notifications are derived from what's on the dashboard right now; read-state and "first seen" time are remembered per doctor.
function _buildNotifications(todayItems, requestItems) {
  const st = _nState(), now = Date.now(), out = [];
  const endOfToday = _startOfToday() + 86400000 - 1;
  (todayItems || []).forEach(it => {
    if (it.status === 'completed' || it.status === 'rejected') return;
    const pr = it.priority || 'normal', waiting = it.status === 'pending' ? ' · awaiting your acceptance' : '';
    if (pr === 'emergency') out.push({ id: 'emg:' + it.id, kind: 'emergency', rank: 0, title: 'Emergency patient — ' + it.patient, detail: `${it.time} · ${it.type}${waiting}`, target: { type: 'appt', id: it.id } });
    else if (pr === 'high') out.push({ id: 'high:' + it.id, kind: 'high', rank: 1, title: 'High-priority patient — ' + it.patient, detail: `${it.time} · ${it.type}${waiting}`, target: { type: 'appt', id: it.id } });
    else if (it.status === 'pending') out.push({ id: 'pend:' + it.id, kind: 'request', rank: 3, title: 'Appointment awaiting acceptance — ' + it.patient, detail: `Today, ${it.time} · ${it.type}`, target: { type: 'appt', id: it.id } });
    const labs = (it.report && it.report.labs) || [];
    const bad = labs.filter(l => _labDeviation(l, l.current) >= 0.15);
    if (bad.length) out.push({ id: 'lab:' + it.id, kind: 'lab', rank: 2, title: 'Significant lab deviation — ' + it.patient,
      detail: bad.slice(0, 2).map(l => `${l.test} ${l.current} ${l.unit}`).join(' · ') + (bad.length > 2 ? ` +${bad.length - 2} more` : ''), target: { type: 'appt', id: it.id } });
  });
  (requestItems || []).forEach(r => out.push({ id: 'req:' + r.id, kind: 'request', rank: 3, title: 'New consultation request — ' + r.patient, detail: `${r.requestedFor} · ${r.type}`, target: { type: 'requests' } }));
  (typeof DOC_FOLLOWUPS !== 'undefined' ? DOC_FOLLOWUPS : []).forEach(f => {
    const due = _parseTs(f.dueDate);
    if (f.completed || !due || due > endOfToday) return;
    const overdue = due < _startOfToday();
    out.push({ id: `fu:${f.id}:${due}`, kind: 'followup', rank: 4, title: `Follow-up ${overdue ? 'overdue' : 'due today'} — ${f.patient}`, detail: 'Due ' + _fmtDate(due), target: { type: 'followups' } });
  });
  // Stalled specialist referrals → alert for the responsible staff member (level 2 = escalated)
  (typeof DOC_REFERRALS !== 'undefined' ? DOC_REFERRALS : []).forEach(ref => {
    const lvl = _refAlertLevel(ref); if (!lvl) return;
    const s = _refStage(ref), o = _refOwner(ref);
    out.push({ id: `ref:${ref.id}:${s.key}:${lvl}`, kind: 'referral', rank: ref.urgency === 'urgent' || lvl === 2 ? 0 : 2,
      title: `Referral ${lvl === 2 ? 'escalated' : 'overdue'} — ${ref.patient}`,
      detail: `${s.awaiting} · overdue ${_fmtDur(s.overdueMs)} · Owner: ${o.name}`, target: { type: 'referral', id: ref.id } });
  });
  out.forEach(n => { if (!st.seen[n.id]) st.seen[n.id] = now; n.ts = st.seen[n.id]; n.read = !!st.read[n.id]; });
  Object.keys(st.seen).forEach(k => { if (now - st.seen[k] > 30 * 86400000) { delete st.seen[k]; delete st.read[k]; } });
  _persistNotif();
  return out.sort((a, b) => (a.read - b.read) || (a.rank - b.rank) || (b.ts - a.ts));
}

function refreshDoctorNotifications(todayItems, requestItems) {
  const owner = (DOC_SESSION && DOC_SESSION.doctor && DOC_SESSION.doctor.doctorId) || 'doc';
  const firstLoad = _notifOwner !== owner; _notifOwner = owner;
  const prev = new Set(DOC_NOTIFS.map(n => n.id));
  DOC_NOTIFS = _buildNotifications(todayItems, requestItems);
  const unread = DOC_NOTIFS.filter(n => !n.read).length;
  const badge = document.getElementById('doc-notif-badge');
  if (badge) { badge.style.display = unread ? 'flex' : 'none'; badge.textContent = unread > 9 ? '9+' : unread; }
  const fresh = DOC_NOTIFS.filter(n => !n.read && !prev.has(n.id));
  if (!firstLoad && fresh.length) {
    toast('🔔 ' + fresh[0].title + (fresh.length > 1 ? ` (+${fresh.length - 1} more)` : ''), 'info');
    const bell = document.getElementById('doc-notif-btn');
    if (bell) { bell.classList.remove('ring'); void bell.offsetWidth; bell.classList.add('ring'); }
  }
  const ov = document.getElementById('doc-notif-modal-overlay');
  if (ov && ov.classList.contains('open')) renderNotifPanel();
}

function renderNotifPanel() {
  const box = document.getElementById('doc-notif-modal'); if (!box) return;
  const st = _nState(), unread = DOC_NOTIFS.filter(n => !n.read).length;
  const items = DOC_NOTIFS.map((n, i) => {
    const k = NOTIF_KINDS[n.kind];
    return `<div class="nf-item${n.read ? '' : ' unread'}" data-i="${i}">
      <div class="nf-ico" style="background:${k.color}"><i class="fas ${k.icon}"></i></div>
      <div style="flex:1;min-width:0"><div class="nf-title">${_esc(n.title)}</div><div class="nf-detail">${_esc(n.detail)}</div><div class="nf-time">${_agoShort(n.ts)}</div></div>
      ${n.read ? '' : '<span class="nf-dot"></span>'}</div>`;
  }).join('');
  const log = (st.log || []).slice(0, 5).map(l => `<div class="nf-log"><span>${_agoShort(l.ts)}</span> ${_esc(l.text)}</div>`).join('');
  box.innerHTML = `
    <div class="rx-bar" style="justify-content:space-between;align-items:center">
      <div style="font-weight:800;font-size:1.02rem"><i class="fas fa-bell" style="color:var(--primary)"></i> Notifications${unread ? `<span class="notif-count">${unread} new</span>` : ''}</div>
      <div style="display:flex;gap:8px">${unread ? '<button type="button" class="rx-chip" id="nf-readall"><i class="fas fa-check-double"></i> Mark all read</button>' : ''}<button type="button" class="rx-chip" id="nf-close"><i class="fas fa-times"></i></button></div>
    </div>
    <div style="padding:14px 16px 6px">${items || '<div style="text-align:center;padding:30px 10px;color:var(--gray)"><i class="fas fa-circle-check" style="font-size:2rem;opacity:.3;display:block;margin-bottom:10px"></i><strong>You\'re all caught up</strong><div style="font-size:.82rem;margin-top:4px">New requests, emergencies, lab alerts and follow-ups will show up here.</div></div>'}</div>
    ${log ? `<div style="padding:4px 16px 18px"><div class="rx-lbl" style="margin:8px 0 6px">Recent activity</div>${log}</div>` : '<div style="height:12px"></div>'}`;
  box.querySelector('#nf-close').addEventListener('click', closeNotifPanel);
  const ra = box.querySelector('#nf-readall');
  if (ra) ra.addEventListener('click', () => { DOC_NOTIFS.forEach(n => { st.read[n.id] = Date.now(); n.read = true; }); _persistNotif(); refreshDoctorNotifications(CURRENT_DOCTOR_TODAY_ITEMS, _lastRequestItems); });
  box.querySelectorAll('.nf-item').forEach(el => el.addEventListener('click', () => {
    const n = DOC_NOTIFS[+el.dataset.i]; if (!n) return;
    st.read[n.id] = Date.now(); _persistNotif(); n.read = true;
    _notifGo(n);
  }));
}
let _lastRequestItems = [];

function openNotifPanel() { renderNotifPanel(); document.getElementById('doc-notif-modal-overlay').classList.add('open'); }
function closeNotifPanel() {
  document.getElementById('doc-notif-modal-overlay').classList.remove('open');
  refreshDoctorNotifications(CURRENT_DOCTOR_TODAY_ITEMS, _lastRequestItems);
}
window.openNotifPanel = openNotifPanel; window.closeNotifPanel = closeNotifPanel;

function _scrollToCard(childId) {
  setTimeout(() => {
    const el = document.getElementById(childId), card = el && (el.closest('.card') || el);
    if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); card.style.boxShadow = '0 0 0 3px var(--primary)'; setTimeout(() => { card.style.boxShadow = ''; }, 1600); }
  }, 250);
}
function _notifGo(n) {
  document.getElementById('doc-notif-modal-overlay').classList.remove('open');
  refreshDoctorNotifications(CURRENT_DOCTOR_TODAY_ITEMS, _lastRequestItems);
  if (n.target.type === 'appt') {
    const it = CURRENT_DOCTOR_TODAY_ITEMS.find(x => x.id === n.target.id);
    if (it) openPatientReportModal(it);
    return;
  }
  if (n.target.type === 'referral') { switchTab('doctor', 'doc-referrals'); setTimeout(() => openReferralJourney(n.target.id), 350); return; }
  switchTab('doctor', 'doc-dashboard');
  _scrollToCard(n.target.type === 'requests' ? 'doc-requests-list' : 'followup-due-list');
}

/* ---------- Decline / Reschedule ---------- */
let DOC_REQ_CACHE = {};
function _docSlots(dr) {
  const [sh, sm] = String(dr.timeStart || '09:00').split(':').map(Number), [eh, em] = String(dr.timeEnd || '17:00').split(':').map(Number);
  const out = [];
  for (let m = (sh || 0) * 60 + (sm || 0); m < (eh || 0) * 60 + (em || 0); m += 30) {
    const h = Math.floor(m / 60), mi = m % 60;
    out.push(`${String(h % 12 || 12).padStart(2, '0')}:${String(mi).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`);
  }
  return out.length ? out : ['09:00 AM', '10:00 AM', '11:00 AM', '12:00 PM', '02:00 PM', '04:00 PM'];
}
function _isoDate(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function _apptMoreActions(it) {
  if (it.status !== 'pending' && it.status !== 'confirmed') return '';
  return `<button type="button" class="btn btn-outline btn-sm doc-resched-btn" data-id="${it.id}" title="Reschedule"><i class="fas fa-calendar-days"></i></button>` +
    (it.status === 'pending' ? `<button type="button" class="btn btn-outline btn-sm doc-decline-btn" data-id="${it.id}" title="Decline" style="color:var(--danger)"><i class="fas fa-ban"></i></button>` : '');
}

function openApptAction(mode, ctx) {
  const box = document.getElementById('appt-action-modal'); if (!box) return;
  const it = ctx.item, isRej = mode === 'reject', dr = (DOC_SESSION && DOC_SESSION.doctor) || {};
  const when = ctx.kind === 'request' ? it.requestedFor : 'Today, ' + it.time;
  const urgent = isRej && (it.priority === 'emergency' || it.priority === 'high');
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const maxd = new Date(); maxd.setDate(maxd.getDate() + 90);
  const REJ = ['Not available at that time', 'On leave', 'Outside my specialty — please consult another doctor', 'Duplicate booking', 'Other'];
  const RES = ['Doctor unavailable at that time', 'Emergency case / surgery', 'Patient should bring reports first', 'Other'];
  box.innerHTML = `
    <div class="rx-bar" style="justify-content:space-between;align-items:center">
      <div style="font-weight:800;font-size:1.02rem"><i class="fas ${isRej ? 'fa-ban' : 'fa-calendar-days'}" style="color:${isRej ? 'var(--danger)' : 'var(--primary)'}"></i> ${isRej ? 'Decline appointment' : 'Reschedule appointment'}</div>
      <button type="button" class="rx-chip" id="aa-x"><i class="fas fa-times"></i></button>
    </div>
    <div style="padding:16px 22px 22px">
      <div style="background:#f8fafc;border:1px solid #e8eef5;border-radius:12px;padding:10px 14px;margin-bottom:14px">
        <strong>${_esc(it.patient)}</strong>
        <div style="font-size:.8rem;color:var(--gray)">${_esc(when)} · ${_esc(it.type || '')}</div>
      </div>
      ${urgent ? '<div class="rx-warn" style="margin:0 0 12px"><i class="fas fa-triangle-exclamation"></i> This patient is marked <strong>' + (it.priority === 'emergency' ? 'Emergency' : 'High priority') + '</strong>. Consider referring to another doctor instead of declining.</div>' : ''}
      ${isRej ? '' : `
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <div style="flex:1;min-width:150px"><label class="rx-lbl">New date</label><input type="date" id="aa-date" class="rx-input" min="${_isoDate(new Date())}" max="${_isoDate(maxd)}" value="${_isoDate(tomorrow)}"></div>
          <div style="flex:1;min-width:150px"><label class="rx-lbl">New time</label><select id="aa-slot" class="rx-input"></select></div>
        </div>`}
      <label class="rx-lbl" style="margin-top:12px">Reason</label>
      <select id="aa-reason" class="rx-input">${(isRej ? REJ : RES).map(r => `<option>${_esc(r)}</option>`).join('')}</select>
      <label class="rx-lbl" style="margin-top:12px">Message to patient <span style="text-transform:none;font-weight:600;color:#94a3b8">(optional)</span></label>
      <textarea id="aa-note" rows="2" class="rx-input" style="resize:vertical" placeholder="${isRej ? 'e.g. Please book with Dr. Sharma, available tomorrow.' : 'e.g. Please bring your latest ECG report.'}"></textarea>
      <div id="aa-err" class="rx-warn" style="display:none"></div>
      <div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap">
        <button type="button" id="aa-ok" class="btn btn-sm" style="background:${isRej ? 'var(--danger)' : 'var(--primary)'};color:#fff"><i class="fas ${isRej ? 'fa-ban' : 'fa-check'}"></i> ${isRej ? 'Decline appointment' : 'Confirm new time'}</button>
        <button type="button" id="aa-cancel" class="btn btn-outline btn-sm">Cancel</button>
      </div>
    </div>`;
  const close = () => document.getElementById('appt-action-modal-overlay').classList.remove('open');
  box.querySelector('#aa-x').addEventListener('click', close);
  box.querySelector('#aa-cancel').addEventListener('click', close);
  const err = box.querySelector('#aa-err'), ok = box.querySelector('#aa-ok');

  let slotSel, dateEl;
  if (!isRej) {
    slotSel = box.querySelector('#aa-slot'); dateEl = box.querySelector('#aa-date');
    const refresh = () => {
      const v = dateEl.value, d = v ? new Date(v + 'T00:00:00') : null;
      const isToday = d && d.getTime() === _startOfToday();
      const taken = new Set(isToday ? (CURRENT_DOCTOR_TODAY_ITEMS || []).filter(x => x.id !== it.id && x.status !== 'rejected').map(x => String(x.time).trim()) : []);
      const prevVal = slotSel.value;
      slotSel.innerHTML = _docSlots(dr).map(s => `<option value="${s}"${taken.has(s) ? ' disabled' : ''}>${s}${taken.has(s) ? ' (booked)' : ''}</option>`).join('');
      if (prevVal && [...slotSel.options].some(o => o.value === prevVal && !o.disabled)) slotSel.value = prevVal;
      else { const first = [...slotSel.options].find(o => !o.disabled); if (first) slotSel.value = first.value; }
      let msg = '';
      if (!d) msg = 'Pick a date.';
      else if (dr.days && dr.days.length && !dr.days.includes(d.toLocaleDateString('en-US', { weekday: 'short' }))) msg = `You don't consult on ${d.toLocaleDateString('en-US', { weekday: 'long' })}s (your days: ${dr.days.join(', ')}). Pick another date.`;
      else if (![...slotSel.options].some(o => !o.disabled)) msg = 'No free slots on this date.';
      err.style.display = msg ? 'block' : 'none'; err.textContent = msg; ok.disabled = !!msg; ok.style.opacity = msg ? .5 : 1;
    };
    dateEl.addEventListener('change', refresh); refresh();
  }

  ok.addEventListener('click', async () => {
    const payload = { reason: box.querySelector('#aa-reason').value, note: box.querySelector('#aa-note').value.trim() };
    if (!isRej) { payload.date = new Date(dateEl.value + 'T00:00:00'); payload.slot = slotSel.value; }
    const real = !!it._real && DOC_SESSION && DOC_SESSION.hospitalId !== 'demo_hospital';
    if (real) spin(true);
    try { await _applyApptAction(mode, ctx, payload, real); }
    catch (e) { console.warn(e); toast('Could not update the appointment. Please try again.', 'error'); if (real) spin(false); return; }
    if (real) spin(false);
    close(); { const pdp = document.getElementById('doc-patient-detail'); if (pdp && pdp.classList.contains('active')) closePatientReportModal(); } loadDoctorDashboard();
  });
  document.getElementById('appt-action-modal-overlay').classList.add('open');
}
window.openApptAction = openApptAction;

async function _applyApptAction(mode, ctx, p, real) {
  const it = ctx.item, drName = (DOC_SESSION && DOC_SESSION.doctor && DOC_SESSION.doctor.name) || '';
  if (mode === 'reject') {
    if (real) { for (const _id of [it.id, ...(it._dupIds || [])]) await updateDoc(doc(db, 'appointments', _id), { status: 'rejected', rejectReason: p.reason, doctorMessage: p.note, rejectedBy: drName, rejectedAt: serverTimestamp() }); }
    else if (ctx.kind === 'request') DOC_REQUESTS_REMOVED.add(it.id);
    else DOC_HIDDEN_TODAY.add(it.id);
    _logActivity(`Declined ${it.patient}'s ${ctx.kind === 'request' ? 'request' : 'appointment'} — ${p.reason}`);
    toast('Appointment declined — patient will see the reason', 'info');
    return;
  }
  const newLabel = `${_fmtDate(p.date.getTime())}, ${p.slot}`, isToday = p.date.getTime() === _startOfToday();
  if (real) {
    for (const _id of [it.id, ...(it._dupIds || [])]) await updateDoc(doc(db, 'appointments', _id), {
      date: p.date.toLocaleDateString(), timeSlot: p.slot, status: 'confirmed',
      rescheduledFrom: ctx.kind === 'request' ? it.requestedFor : (it.time || ''), rescheduleReason: p.reason, doctorMessage: p.note,
      rescheduledBy: drName, rescheduledAt: serverTimestamp(),
    });
  } else {
    if (ctx.kind === 'request') DOC_REQUESTS_REMOVED.add(it.id); else DOC_HIDDEN_TODAY.add(it.id);
    if (isToday) DOC_TODAY_EXTRA.push({ id: it.id + '-rs', time: p.slot, patient: it.patient, type: it.type, status: 'confirmed', priority: it.priority || 'normal', report: it.report });
    else DOC_UPCOMING_EXTRA++;
  }
  _logActivity(`Rescheduled ${it.patient} to ${newLabel} — ${p.reason}`);
  toast(`Rescheduled to ${newLabel} ✅`, 'success');
}

document.getElementById('doc-notif-btn')?.addEventListener('click', openNotifPanel);
// Light auto-refresh so new requests / alerts show up without pressing Refresh
setInterval(() => {
  const pg = document.getElementById('page-doctor');
  if (DOC_SESSION && pg && !pg.classList.contains('hidden') && !document.hidden) loadDoctorDashboard();
}, 90000);

/* ===== HOSPITAL DASHBOARD ===== */
let _hdLoading = false;

function _to12(t) {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); if (!m) return t || '';
  const h = +m[1]; return `${String(h % 12 || 12).padStart(2, '0')}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
}
function _hhmmToMins(t) { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? (+m[1]) * 60 + (+m[2]) : null; }
function _slotToMins(s) {
  const m = String(s || '').match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?/i); if (!m) return 9999;
  let h = +m[1]; const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12; if (ap === 'AM' && h === 12) h = 0;
  return h * 60 + (+m[2]);
}

// On duty today / now, from the doctor's working days and hours
function _dutyState(dr, now) {
  now = now || new Date();
  const day = now.toLocaleDateString('en-US', { weekday: 'short' });
  if (!(dr.days || []).includes(day)) return { k: 'off', rank: 3, label: 'Off today' };
  const s = _hhmmToMins(dr.timeStart), e = _hhmmToMins(dr.timeEnd), mins = now.getHours() * 60 + now.getMinutes();
  if (s == null || e == null) return { k: 'later', rank: 1, label: 'On duty today' };
  if (mins >= s && mins < e) return { k: 'on', rank: 0, label: 'On duty now' };
  if (mins < s) return { k: 'later', rank: 1, label: 'Starts ' + _to12(dr.timeStart) };
  return { k: 'done', rank: 2, label: 'Shift over' };
}

// Demo appointments carry 2025 dates; on the dashboard they are shifted so the first demo day is "today".
const _HD_DEMO_BASE = _parseTs('2025-02-26');
const _HD_SAMPLE_PAST = { '-3': { completed: 9, rejected: 1 }, '-2': { completed: 11, rejected: 2 }, '-1': { completed: 8, rejected: 1 } };

function _dayStart(ts) { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }
function _hdAppts(realList) {
  _haSeedDemo();
  const T0 = _startOfToday();
  const demo = DEMO_APPOINTMENTS.map(a => {
    const off = Math.round((_parseTs(a.date) - _HD_DEMO_BASE) / 86400000);
    return Object.assign({}, a, { _ts: T0 + off * 86400000, _demo: true });
  });
  const real = realList.map(a => {
    const t = _parseTs(a.date) || (a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : null);
    return Object.assign({}, a, { _ts: t == null ? null : _dayStart(t) });
  }).filter(a => a._ts != null);
  return demo.concat(real);
}

function _hdBuckets(appts, useSample) {
  const T0 = _startOfToday(), days = [];
  for (let off = -3; off <= 3; off++) {
    const ts = T0 + off * 86400000, d = new Date(ts);
    const b = { off, ts, label: d.toLocaleDateString('en-US', { weekday: 'short' }), num: d.getDate(), completed: 0, confirmed: 0, pending: 0, rejected: 0 };
    appts.filter(a => a._ts === ts).forEach(a => { const s = a.status || 'pending'; if (b[s] != null) b[s]++; else b.pending++; });
    if (useSample && _HD_SAMPLE_PAST[String(off)]) { b.completed += _HD_SAMPLE_PAST[String(off)].completed; b.rejected += _HD_SAMPLE_PAST[String(off)].rejected; }
    b.total = b.completed + b.confirmed + b.pending + b.rejected;
    days.push(b);
  }
  return days;
}

function _hdBloodRequests(entry) {
  let all = []; try { all = JSON.parse(localStorage.getItem('vcare_blood_requests') || '[]'); } catch (e) {}
  const city = (entry.city || '').toLowerCase().trim();
  return all.filter(r => !r.fulfilled && (r._isDemo || (r.targetHospId && r.targetHospId === entry.hospId) ||
    (!r.targetHospId && city && r.city && r.city.toLowerCase().trim() === city) || (!r.targetHospId && !city)));
}

async function _hdFetch() {
  const out = { real: [], sos: 0, rx: null }, T0 = _startOfToday(), uid = CU && CU.uid;
  await Promise.all([
    getDocs(collection(db, 'appointments')).then(s => s.docs.forEach(d => { const a = d.data(); if (a.hospitalId === uid) out.real.push(Object.assign({ id: d.id, _real: true }, a)); })).catch(() => {}),
    getDocs(collection(db, 'sos_alerts')).then(s => { out.sos = s.docs.filter(d => { const a = d.data(); return a.hospitalId === uid && a.status === 'active'; }).length; }).catch(() => {}),
    getDocs(collection(db, 'prescriptions')).then(s => { const mine = s.docs.map(d => d.data()).filter(x => x.hospitalId === uid); out.rx = { total: mine.length, today: mine.filter(x => x.issuedAt >= T0).length }; }).catch(() => { out.rx = null; }),
  ]);
  return out;
}

// Build the alert list from the numbers shown on the dashboard
function _hdAlerts(ctx) {
  const al = [];
  if (ctx.sos > 0) al.push({ sev: 0, icon: 'fa-bell', color: '#dc2626', text: `${ctx.sos} active SOS alert${ctx.sos > 1 ? 's' : ''} need a response`, tab: 'h-appointments', btn: 'Respond' });
  if (ctx.bed.updatedAt) {
    if (ctx.bed.emergency === 'full') al.push({ sev: 1, icon: 'fa-hospital', color: '#ea580c', text: 'Emergency department is marked FULL', tab: 'h-beds', btn: 'Update beds' });
    if (ctx.bed.emergency === 'unavailable') al.push({ sev: 0, icon: 'fa-hospital', color: '#dc2626', text: 'Emergency is marked NOT AVAILABLE — patients are being diverted', tab: 'h-beds', btn: 'Update beds' });
    if (ctx.bed.icu <= 0) al.push({ sev: 1, icon: 'fa-procedures', color: '#dc2626', text: 'No ICU beds available', tab: 'h-beds', btn: 'Update beds' });
    else if (ctx.bed.icu <= 3) al.push({ sev: 2, icon: 'fa-procedures', color: '#ea580c', text: `Only ${ctx.bed.icu} ICU bed${ctx.bed.icu > 1 ? 's' : ''} left`, tab: 'h-beds', btn: 'Update beds' });
    if (ctx.bed.ventilator <= 0) al.push({ sev: 2, icon: 'fa-lungs', color: '#ea580c', text: 'No ventilators available', tab: 'h-beds', btn: 'Update beds' });
  } else al.push({ sev: 4, icon: 'fa-bed', color: '#64748b', text: 'Bed availability has not been updated yet', tab: 'h-beds', btn: 'Update now' });
  if (ctx.blood.updatedAt) {
    const out = BB_GROUPS.filter(g => (ctx.blood.stock[g] || 0) === 0), crit = BB_GROUPS.filter(g => (ctx.blood.stock[g] || 0) > 0 && (ctx.blood.stock[g] || 0) <= 3);
    if (out.length) al.push({ sev: 1, icon: 'fa-tint', color: '#dc2626', text: 'Blood out of stock: ' + out.join(', '), tab: 'h-bloodbank', btn: 'Update stock' });
    if (crit.length) al.push({ sev: 2, icon: 'fa-tint', color: '#ea580c', text: 'Critically low blood stock: ' + crit.join(', '), tab: 'h-bloodbank', btn: 'Update stock' });
  } else al.push({ sev: 4, icon: 'fa-tint', color: '#64748b', text: 'Blood stock has not been updated yet', tab: 'h-bloodbank', btn: 'Update now' });
  if (ctx.bloodReqs > 0) al.push({ sev: 3, icon: 'fa-droplet', color: '#be123c', text: `${ctx.bloodReqs} open blood request${ctx.bloodReqs > 1 ? 's' : ''}`, tab: 'h-bloodbank', btn: 'View' });
  if (ctx.pending > 0) al.push({ sev: 3, icon: 'fa-user-clock', color: '#2563eb', text: `${ctx.pending} appointment request${ctx.pending > 1 ? 's' : ''} awaiting confirmation`, tab: 'h-appointments', btn: 'Review' });
  if (!ctx.verified) al.push({ sev: 2, icon: 'fa-clipboard-check', color: '#ea580c', text: 'Hospital verification is pending — patients may not see you as verified', tab: 'h-verification', btn: 'Complete' });
  if (!ctx.doctorCount) al.push({ sev: 3, icon: 'fa-user-md', color: '#2563eb', text: 'No doctors added yet', tab: 'h-doctors', btn: 'Add doctor' });
  return al.sort((a, b) => a.sev - b.sev);
}

function _hdKpiHtml(k) {
  return `<div class="hd-kpi" data-tab="${k.tab}" style="border-top-color:${k.color}">
    <div class="hd-kpi-ico" style="background:${k.color}1a;color:${k.color}"><i class="fas ${k.icon}"></i></div>
    <div class="hd-kpi-val">${_esc(k.val)}</div><div class="hd-kpi-lbl">${_esc(k.label)}</div></div>`;
}

function _hdTrendHtml(days, sample) {
  const max = Math.max(1, ...days.map(d => d.total));
  const seg = (n, cls) => n ? `<div class="hd-seg ${cls}" style="height:${(n / max) * 100}%" title="${n} ${cls}"></div>` : '';
  const cols = days.map(d => `
    <div class="hd-col${d.off === 0 ? ' today' : ''}">
      <div class="hd-col-total">${d.total || ''}</div>
      <div class="hd-bar">${seg(d.rejected, 'rejected')}${seg(d.pending, 'pending')}${seg(d.confirmed, 'confirmed')}${seg(d.completed, 'completed')}</div>
      <div class="hd-col-lbl">${d.off === 0 ? 'Today' : d.label}<span>${d.num}</span></div>
    </div>`).join('');
  return `<div class="hd-chart">${cols}</div>
    <div class="hd-legend"><span><i class="completed"></i>Completed</span><span><i class="confirmed"></i>Confirmed</span><span><i class="pending"></i>Pending</span><span><i class="rejected"></i>Rejected</span></div>
    ${sample ? '<div class="hd-note"><i class="fas fa-circle-info"></i> Past days include sample data until real appointments come in.</div>' : ''}`;
}

function renderHospitalDashboard(ctx) {
  const $ = id => document.getElementById(id);
  const T0 = _startOfToday(), now = new Date();
  const hr = now.getHours(), greet = hr < 12 ? 'Good Morning' : hr < 17 ? 'Good Afternoon' : 'Good Evening';
  const name = (UD && (UD.hospitalName || UD.name)) || 'Hospital';
  $('hd-greet').textContent = `${greet}, ${name} 👋`;
  $('hd-sub').innerHTML = `${ctx.verified ? '<span class="status verified"><i class="fas fa-check-circle"></i> Verified</span>' : '<span class="status pending"><i class="fas fa-clock"></i> Verification pending</span>'} <span style="margin-left:8px">Updated ${_fmtTime(Date.now())}</span>`;

  // Alerts
  const al = _hdAlerts(ctx);
  $('hd-alerts').innerHTML = al.length ? `<div class="hd-alerts">${al.map((a, i) => `
    <div class="hd-alert" style="border-left-color:${a.color}"><i class="fas ${a.icon}" style="color:${a.color}"></i><span>${_esc(a.text)}</span>
    <button type="button" class="rx-chip" data-i="${i}">${_esc(a.btn)} <i class="fas fa-arrow-right"></i></button></div>`).join('')}</div>`
    : '<div class="hd-alert ok"><i class="fas fa-circle-check" style="color:#16a34a"></i><span>All clear — no urgent items right now.</span></div>';
  $('hd-alerts').querySelectorAll('button[data-i]').forEach(b => b.addEventListener('click', () => switchTab('hospital', al[+b.dataset.i].tab)));

  // KPIs
  const todayAppts = ctx.appts.filter(a => a._ts === T0 && a.status !== 'rejected');
  const completedToday = ctx.appts.filter(a => a._ts === T0 && a.status === 'completed').length;
  const onNow = ctx.doctors.filter(d => d.duty.k === 'on').length, onToday = ctx.doctors.filter(d => d.duty.k !== 'off').length;
  const kpis = [
    { tab: 'h-appointments', icon: 'fa-calendar-day', color: '#2563eb', val: todayAppts.length, label: "Today's appointments" },
    { tab: 'h-appointments', icon: 'fa-user-clock', color: '#f59e0b', val: ctx.pending, label: 'Pending requests' },
    { tab: 'h-appointments', icon: 'fa-calendar-check', color: '#0ea5e9', val: ctx.appts.filter(a => a.status === 'confirmed' && a._ts >= T0).length, label: 'Confirmed upcoming' },
    { tab: 'h-appointments', icon: 'fa-flag-checkered', color: '#16a34a', val: completedToday, label: 'Completed today' },
    { tab: 'h-doctors', icon: 'fa-user-md', color: '#7c3aed', val: `${onNow}/${onToday}`, label: 'Doctors on duty now / today' },
    { tab: 'h-appointments', icon: 'fa-bell', color: ctx.sos ? '#dc2626' : '#64748b', val: ctx.sos, label: 'Active SOS alerts' },
    { tab: 'h-doctors', icon: 'fa-prescription', color: '#a21caf', val: ctx.rx ? ctx.rx.today : '—', label: 'Prescriptions issued today' },
  ];
  $('hd-kpis').innerHTML = kpis.map(_hdKpiHtml).join('');
  $('hd-kpis').querySelectorAll('.hd-kpi').forEach(el => el.addEventListener('click', () => switchTab('hospital', el.dataset.tab)));

  // Trend
  $('hd-trend').innerHTML = _hdTrendHtml(ctx.buckets, ctx.sample);

  // Doctors on duty
  const docs = ctx.doctors.slice().sort((a, b) => a.duty.rank - b.duty.rank);
  $('hd-doctors').innerHTML = docs.length ? docs.map(d => {
    const chip = { on: ['#166534', '#f0fdf4'], later: ['#92400e', '#fff7ed'], done: ['#475569', '#f1f5f9'], off: ['#64748b', '#f1f5f9'] }[d.duty.k];
    return `<div class="hd-row"><div class="hd-av">${_esc((d.dr.name || '?').replace(/^Dr\.?\s*/i, '').charAt(0))}</div>
      <div style="flex:1;min-width:0"><div class="hd-row-t">${_esc(d.dr.name)}</div><div class="hd-row-s">${_esc(d.dr.spec || '')}${d.dr.timeStart ? ' · ' + _to12(d.dr.timeStart) + ' – ' + _to12(d.dr.timeEnd) : ''}${d.n ? ' · ' + d.n + ' today' : ''}</div></div>
      <span class="hd-chip" style="color:${chip[0]};background:${chip[1]}">${_esc(d.duty.label)}</span></div>`;
  }).join('') : '<p class="hd-empty">No doctors added yet.</p>';

  // Today's schedule
  const sched = todayAppts.slice().sort((a, b) => _slotToMins(a.timeSlot) - _slotToMins(b.timeSlot));
  const stChip = s => ({ confirmed: ['#1d4ed8', '#eff6ff'], pending: ['#92400e', '#fff7ed'], completed: ['#166534', '#f0fdf4'] }[s] || ['#64748b', '#f1f5f9']);
  $('hd-today').innerHTML = sched.length ? sched.map(a => { const c = stChip(a.status || 'pending');
    return `<div class="hd-row"><div class="hd-time">${_esc(a.timeSlot || '-')}</div>
      <div style="flex:1;min-width:0"><div class="hd-row-t">${_esc(a.patientName || 'Patient')}</div><div class="hd-row-s">${_esc(a.purpose || '')}</div></div>
      <span class="hd-chip" style="color:${c[0]};background:${c[1]}">${_esc(a.status || 'pending')}</span></div>`; }).join('')
    : '<p class="hd-empty">No appointments scheduled for today.</p>';

  // Awaiting confirmation (quick confirm)
  // One row per patient: repeat requests from the same person are grouped under their earliest one
  const _pendAll = ctx.appts.filter(a => (a.status || 'pending') === 'pending').sort((a, b) => a._ts - b._ts || _slotToMins(a.timeSlot) - _slotToMins(b.timeSlot));
  const _grp = new Map();
  _pendAll.forEach(a => {
    const key = String(a.patientEmail || a.patientName || a.id).trim().toLowerCase();
    if (_grp.has(key)) _grp.get(key)._group.push(a); else _grp.set(key, Object.assign({}, a, { _group: [a] }));
  });
  const pend = [..._grp.values()].slice(0, 5);
  $('hd-pending').innerHTML = pend.length ? pend.map((a, i) => `
    <div class="hd-row"><div style="flex:1;min-width:0"><div class="hd-row-t">${_esc(a.patientName || 'Patient')}</div>
      <div class="hd-row-s">${_esc(a.purpose || '')} · ${a._ts === T0 ? 'Today' : _fmtDate(a._ts)}, ${_esc(a.timeSlot || '')}</div></div>
      <button type="button" class="btn btn-secondary btn-sm" data-i="${i}"><i class="fas fa-check"></i> Confirm</button></div>`).join('')
    + (ctx.pending > pend.length ? `<div style="text-align:right;margin-top:8px"><button type="button" class="rx-chip" id="hd-more-pend">View all ${ctx.pending} <i class="fas fa-arrow-right"></i></button></div>` : '')
    : '<p class="hd-empty">Nothing waiting — you\'re all caught up.</p>';
  $('hd-pending').querySelectorAll('button[data-i]').forEach(b => b.addEventListener('click', async () => {
    const a = pend[+b.dataset.i]; b.disabled = true;
    try {
      for (const x of a._group) {
        if (x._real) await updateDoc(doc(db, 'appointments', x.id), { status: 'confirmed' });
        else { const d = DEMO_APPOINTMENTS.find(y => y.id === x.id); if (d) d.status = 'confirmed'; }
      }
      toast('Appointment confirmed ✅', 'success'); loadHospitalDashboard();
    } catch (e) { toast('Could not confirm the appointment', 'error'); b.disabled = false; }
  }));
  const mp = $('hd-pending').querySelector('#hd-more-pend'); if (mp) mp.addEventListener('click', () => switchTab('hospital', 'h-appointments'));
}

async function loadHospitalDashboard() {
  if (_hdLoading || !document.getElementById('h-dashboard')) return;
  _hdLoading = true;
  try {
    const data = await _hdFetch();
    const appts = _hdAppts(data.real);
    const bed = (typeof getCurrentBedEntry === 'function') ? getCurrentBedEntry() : { icu: 0, general: 0, ventilator: 0, emergency: 'available', updatedAt: null };
    const blood = (typeof getCurrentHospEntry === 'function') ? getCurrentHospEntry() : { hospId: '', stock: {}, updatedAt: null };
    const useSample = data.real.length === 0;
    renderHospitalDashboard({
      appts, bed, blood, sos: data.sos, rx: data.rx, sample: useSample, buckets: _hdBuckets(appts, useSample),
      pending: appts.filter(a => (a.status || 'pending') === 'pending').length,
      bloodReqs: _hdBloodRequests(blood).length, verified: !!(UD && UD.verified),
      doctorCount: hospitalDoctors.length, doctors: hospitalDoctors.map(dr => ({ dr, duty: _dutyState(dr), n: appts.filter(a => a._ts === _startOfToday() && a.status !== 'rejected' && _apptDoctor(a) === dr).length })),
    });
  } catch (e) { console.warn('Dashboard load failed', e); }
  _hdLoading = false;
}
window.loadHospitalDashboard = loadHospitalDashboard;
document.getElementById('btn-refresh-hdash')?.addEventListener('click', loadHospitalDashboard);
setInterval(() => {
  const pg = document.getElementById('page-hospital'), tab = document.getElementById('h-dashboard');
  if (CU && UD && UD.role === 'hospital' && pg && !pg.classList.contains('hidden') && tab && tab.classList.contains('active') && !document.hidden) loadHospitalDashboard();
}, 60000);

document.querySelectorAll('#h-dashboard [data-go]').forEach(b => b.addEventListener('click', () => switchTab('hospital', b.dataset.go)));

/* ===== HOSPITAL APPOINTMENTS: filters · doctor-wise view · assign · reject reason · reschedule ===== */
const HA = { status: 'all', q: '', date: 'all', doctor: 'all', sort: 'soon', view: 'list', sel: new Set(), collapsed: new Set(), data: [], seeded: false, wired: false };
const PURPOSE_LABELS = { consultation: 'General Consultation', followup: 'Follow-up Visit', emergency: 'Emergency', test: 'Medical Test', other: 'Other' };
function _purposeLabel(p) { return PURPOSE_LABELS[p] || p || 'Consultation'; }
function _isEmergencyAppt(a) { return a.purpose === 'emergency' || /emergency/i.test(String(a.purpose || '')); }

function _haSeedDemo() {
  if (HA.seeded) return; HA.seeded = true;
  const d = DEMO_APPOINTMENTS.find(x => x.id === 'demo2');
  if (d && !d.doctorName) d.doctorName = 'Dr. Priya Sharma';
}
function _drKey(dr) { return (dr.doctorId || dr.name || '').trim(); }
function _apptDoctor(a) {
  const id = (a.doctorId || '').trim().toLowerCase(), nm = (a.doctorName || '').trim().toLowerCase();
  return hospitalDoctors.find(d => (id && (d.doctorId || '').trim().toLowerCase() === id) || (!id && nm && (d.name || '').trim().toLowerCase() === nm)) || null;
}
function _apptKey(a) { const dr = _apptDoctor(a); return dr ? _drKey(dr) : (a.doctorId || a.doctorName || '').trim(); }
function _isAssigned(a) { return !!(a.doctorId || a.doctorName); }
function _haDateLabel(a) {
  if (a._ts == null) return a.date || '';
  const d = Math.round((a._ts - _startOfToday()) / 86400000);
  return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d === -1 ? 'Yesterday' : _fmtDate(a._ts);
}

// Doctors only see appointments assigned to them (or not yet assigned to anyone)
function _apptVisibleToDoctor(a) {
  const me = (DOC_SESSION && DOC_SESSION.doctor) || {};
  const id = (a.doctorId || '').trim().toLowerCase(), nm = (a.doctorName || '').trim().toLowerCase();
  if (!id && !nm) return true;
  if (id) return id === (me.doctorId || '').trim().toLowerCase();
  return nm === (me.name || '').trim().toLowerCase();
}

const _HA_HINTS = [
  [/cardi/i, /cardi|heart|chest|blood pressure|\bbp\b/i], [/neuro/i, /neuro|brain|headache|migraine|seizure/i],
  [/ortho/i, /ortho|knee|bone|fracture|joint|back pain/i], [/derma/i, /derma|skin|rash|acne|allerg/i],
  [/p(a)?ediat/i, /p(a)?ediat|child|infant|vaccin/i], [/gyn|obstet/i, /gyn|pregnan|period/i],
  [/\bent\b|otolaryn/i, /\bear\b|nose|throat|sinus/i], [/gastro/i, /gastro|stomach|acidity|bloating|liver/i],
  [/general|physician|medicine/i, /general|fever|cold|cough|consultation/i],
];
function _haSuggest(a) {
  const text = [_purposeLabel(a.purpose), a.notes].join(' ');
  let best = null, score = 0;
  hospitalDoctors.forEach(dr => { let s = 0; _HA_HINTS.forEach(([sp, kw]) => { if (sp.test(dr.spec || '') && kw.test(text)) s++; }); if (s > score) { score = s; best = dr; } });
  return best;
}
// Why a doctor may not suit this appointment (working day / hours / double booking)
function _haFit(dr, a) {
  const out = [];
  if (a._ts == null) return out;
  const day = new Date(a._ts).toLocaleDateString('en-US', { weekday: 'short' });
  if (dr.days && dr.days.length && !dr.days.includes(day)) out.push(`Doesn't consult on ${day}`);
  else if (a.timeSlot && dr.timeStart && dr.timeEnd) {
    const m = _slotToMins(a.timeSlot), s = _hhmmToMins(dr.timeStart), e = _hhmmToMins(dr.timeEnd);
    if (s != null && e != null && (m < s || m >= e)) out.push(`Outside ${_to12(dr.timeStart)}–${_to12(dr.timeEnd)}`);
  }
  const key = _drKey(dr);
  if (HA.data.some(x => x.id !== a.id && x._ts === a._ts && (x.timeSlot || '') === (a.timeSlot || '') && !['rejected', 'completed'].includes(x.status) && _apptKey(x) === key)) out.push(`Already booked at ${a.timeSlot}`);
  return out;
}

async function _haFetch() {
  _haSeedDemo();
  const T0 = _startOfToday();
  const list = DEMO_APPOINTMENTS.map(a => {
    const off = Math.round((_parseTs(a.date) - _HD_DEMO_BASE) / 86400000);
    return Object.assign({}, a, { _ts: T0 + off * 86400000, _demo: true });
  });
  try {
    const raw = await getDocs(collection(db, 'appointments'));
    raw.docs.forEach(d => {
      const a = d.data(); if (a.hospitalId !== CU.uid) return;
      const t = _parseTs(a.date) || (a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : null);
      list.push(Object.assign({ id: d.id, _real: true }, a, { _ts: t == null ? null : _dayStart(t) }));
    });
  } catch (e) { /* Firestore unavailable — demo data only */ }
  return list;
}

function _haFilter(list, withStatus) {
  const T0 = _startOfToday(), q = HA.q.trim().toLowerCase();
  const out = list.filter(a => {
    const st = a.status || 'pending';
    if (withStatus && HA.status !== 'all' && st !== HA.status) return false;
    if (HA.doctor === '__none') { if (_isAssigned(a)) return false; }
    else if (HA.doctor !== 'all' && _apptKey(a) !== HA.doctor) return false;
    if (HA.date !== 'all') {
      if (a._ts == null) return false;
      const d = Math.round((a._ts - T0) / 86400000);
      if (HA.date === 'today' && d !== 0) return false;
      if (HA.date === 'tomorrow' && d !== 1) return false;
      if (HA.date === 'week' && !(d >= 0 && d <= 6)) return false;
      if (HA.date === 'upcoming' && d < 0) return false;
      if (HA.date === 'past' && d >= 0) return false;
    }
    if (q && ![a.patientName, a.patientEmail, _purposeLabel(a.purpose), a.notes, a.doctorName].join(' ').toLowerCase().includes(q)) return false;
    return true;
  });
  const tsv = a => (a._ts == null ? 9e15 : a._ts), tsl = a => (a._ts == null ? -9e15 : a._ts);
  const soon = (a, b) => (tsv(a) - tsv(b)) || (_slotToMins(a.timeSlot) - _slotToMins(b.timeSlot));
  if (HA.sort === 'late') out.sort((a, b) => (tsl(b) - tsl(a)) || (_slotToMins(b.timeSlot) - _slotToMins(a.timeSlot)));
  else if (HA.sort === 'urgent') out.sort((a, b) => ((_isEmergencyAppt(b) ? 1 : 0) - (_isEmergencyAppt(a) ? 1 : 0)) || (((b.status || 'pending') === 'pending' ? 1 : 0) - ((a.status || 'pending') === 'pending' ? 1 : 0)) || soon(a, b));
  else out.sort(soon);
  return out;
}

function _haCsv(list) {
  const cols = ['Patient', 'Email', 'Purpose', 'Date', 'Time', 'Doctor', 'Status', 'Notes', 'Reject reason', 'Message'];
  const q = v => { let s = String(v == null ? '' : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const rows = list.map(a => [a.patientName, a.patientEmail, _purposeLabel(a.purpose), a._ts != null ? _isoDate(new Date(a._ts)) : a.date, a.timeSlot, a.doctorName, a.status || 'pending', a.notes, a.rejectReason, a.hospitalMessage || a.doctorMessage]);
  return [cols].concat(rows).map(r => r.map(q).join(',')).join('\n');
}

/* ---------- rendering ---------- */
function _haRow(a) {
  const st = a.status || 'pending', open = st === 'pending' || st === 'confirmed';
  const dr = _apptDoctor(a), dname = a.doctorName || (dr && dr.name) || '', dspec = a.doctorSpec || (dr && dr.spec) || '';
  const docLine = _isAssigned(a)
    ? `<i class="fas fa-user-md"></i> ${_esc(dname)}${dspec ? ' · ' + _esc(dspec) : ''}`
    : '<span class="ha-un"><i class="fas fa-user-slash"></i> No doctor assigned</span>';
  const assignBtn = open ? `<button type="button" class="ha-link" data-act="assign" data-id="${_esc(a.id)}">${_isAssigned(a) ? 'Change' : 'Assign'}</button>` : '';
  const sel = st === 'pending' ? `<input type="checkbox" class="ha-cb" data-act="sel" data-id="${_esc(a.id)}" ${HA.sel.has(String(a.id)) ? 'checked' : ''} title="Select">` : '<span class="ha-cb-sp"></span>';
  const btn = (act, cls, icon, label) => `<button type="button" class="btn ${cls} btn-sm" data-act="${act}" data-id="${_esc(a.id)}" style="font-size:.8rem"><i class="fas ${icon}"></i> ${label}</button>`;
  const actions = st === 'pending'
    ? btn('confirm', 'btn-secondary', 'fa-check', 'Confirm') + btn('resched', 'btn-outline', 'fa-calendar-days', 'Reschedule') + btn('reject', 'btn-danger', 'fa-times', 'Reject')
    : st === 'confirmed'
      ? btn('video', 'btn-secondary', 'fa-video', 'Video Call') + btn('resched', 'btn-outline', 'fa-calendar-days', 'Reschedule') + btn('complete', 'btn-warning', 'fa-flag-checkered', 'Mark Done')
      : '';
  const msg = a.hospitalMessage || a.doctorMessage;
  return `<div class="appt-item ha-row">
    ${sel}
    <div style="flex:1;min-width:210px">
      <strong>${_esc(a.patientName || 'Patient')}</strong>${_isEmergencyAppt(a) ? ' <span class="ha-emerg">Emergency</span>' : ''}
      <div style="color:var(--gray);font-size:.85rem">${_esc(_purposeLabel(a.purpose))} · ${_esc(_haDateLabel(a))}${a.timeSlot ? ' at ' + _esc(a.timeSlot) : ''}</div>
      <div class="ha-doc">${docLine} ${assignBtn}</div>
      ${a.notes ? `<div style="color:var(--gray);font-size:.82rem;margin-top:4px">📝 ${_esc(a.notes)}</div>` : ''}
      ${a.patientEmail ? `<div style="color:var(--gray);font-size:.8rem">📧 ${_esc(a.patientEmail)}</div>` : ''}
      ${a.rescheduledFrom ? `<div class="ha-meta"><i class="fas fa-calendar-days"></i> Rescheduled from ${_esc(a.rescheduledFrom)}${a.rescheduleReason ? ' — ' + _esc(a.rescheduleReason) : ''}</div>` : ''}
      ${st === 'rejected' && a.rejectReason ? `<div class="ha-meta" style="color:#b91c1c"><i class="fas fa-ban"></i> ${_esc(a.rejectReason)}${msg ? ' — ' + _esc(msg) : ''}</div>` : ''}
    </div>
    <div style="display:flex;flex-direction:column;align-items:flex-end;gap:8px">
      <span class="status ${['confirmed', 'rejected', 'completed'].includes(st) ? st : 'pending'}">${_esc(st)}</span>
      ${actions ? `<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${actions}</div>` : ''}
    </div></div>`;
}

function renderHaToolbar() {
  const el = document.getElementById('ha-toolbar'); if (!el) return;
  const drOpts = hospitalDoctors.map(d => [_drKey(d), `${d.name}${d.spec ? ' (' + d.spec + ')' : ''}`]);
  const known = new Set(drOpts.map(x => x[0]));
  HA.data.forEach(a => { const k = _apptKey(a); if (k && !known.has(k)) { known.add(k); drOpts.push([k, a.doctorName || k]); } });
  const opt = (v, l, cur) => `<option value="${_esc(v)}"${cur === v ? ' selected' : ''}>${_esc(l)}</option>`;
  el.innerHTML = `<div class="ha-bar">
    <div class="ha-search"><i class="fas fa-search"></i><input id="ha-q" type="search" placeholder="Search patient, purpose, notes, doctor…" value="${_esc(HA.q)}"></div>
    <select id="ha-date" class="ha-sel">${[['all', 'All dates'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'Next 7 days'], ['upcoming', 'Upcoming'], ['past', 'Past']].map(([v, l]) => opt(v, l, HA.date)).join('')}</select>
    <select id="ha-doc" class="ha-sel">${opt('all', 'All doctors', HA.doctor)}${opt('__none', 'Unassigned', HA.doctor)}${drOpts.map(([v, l]) => opt(v, l, HA.doctor)).join('')}</select>
    <select id="ha-sort" class="ha-sel">${[['soon', 'Soonest first'], ['late', 'Latest first'], ['urgent', 'Emergency & pending first']].map(([v, l]) => opt(v, l, HA.sort)).join('')}</select>
  </div>`;
  el.querySelector('#ha-q').addEventListener('input', e => { HA.q = e.target.value; renderHaList(); });
  el.querySelector('#ha-date').addEventListener('change', e => { HA.date = e.target.value; renderHaList(); });
  el.querySelector('#ha-doc').addEventListener('change', e => { HA.doctor = e.target.value; renderHaList(); });
  el.querySelector('#ha-sort').addEventListener('change', e => { HA.sort = e.target.value; renderHaList(); });
}

function renderHaChips() {
  const el = document.getElementById('ha-chips'); if (!el) return;
  const base = _haFilter(HA.data, false), cnt = s => s === 'all' ? base.length : base.filter(a => (a.status || 'pending') === s).length;
  const chips = [['all', 'All'], ['pending', 'Pending'], ['confirmed', 'Confirmed'], ['completed', 'Completed'], ['rejected', 'Rejected']]
    .map(([k, l]) => `<button type="button" class="ha-chip${HA.status === k ? ' on' : ''}" data-st="${k}">${l} <b>${cnt(k)}</b></button>`).join('');
  const visiblePending = _haFilter(HA.data, true).filter(a => (a.status || 'pending') === 'pending');
  const selN = [...HA.sel].filter(id => HA.data.some(a => String(a.id) === id && (a.status || 'pending') === 'pending')).length;
  el.innerHTML = `<div class="ha-chiprow">
    <div class="ha-chipgroup">${chips}</div>
    <div class="ha-chipgroup" style="margin-left:auto">
      ${visiblePending.length > 1 ? '<button type="button" class="ha-tool" data-act="selall"><i class="fas fa-check-double"></i> Select pending</button>' : ''}
      ${selN ? `<button type="button" class="btn btn-secondary btn-sm" data-act="bulk"><i class="fas fa-check"></i> Confirm ${selN} selected</button>` : ''}
      <div class="ha-seg"><button type="button" class="${HA.view === 'list' ? 'on' : ''}" data-view="list"><i class="fas fa-list"></i> List</button><button type="button" class="${HA.view === 'doctor' ? 'on' : ''}" data-view="doctor"><i class="fas fa-user-md"></i> By doctor</button></div>
      <button type="button" class="ha-tool" data-act="csv" title="Export the filtered list"><i class="fas fa-file-csv"></i> Export</button>
    </div></div>`;
  el.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', () => { HA.status = b.dataset.st; renderHaList(); }));
  el.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { HA.view = b.dataset.view; renderHaList(); }));
  el.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.act === 'selall') { _haFilter(HA.data, true).filter(a => (a.status || 'pending') === 'pending').forEach(a => HA.sel.add(String(a.id))); renderHaList(); }
    if (b.dataset.act === 'bulk') _haBulkConfirm();
    if (b.dataset.act === 'csv') {
      const list = _haFilter(HA.data, true);
      if (!list.length) { toast('Nothing to export for these filters', 'info'); return; }
      const url = URL.createObjectURL(new Blob(['\ufeff' + _haCsv(list)], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = 'appointments-' + _isoDate(new Date()) + '.csv';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }));
}

function renderHaList() {
  const el = document.getElementById('h-appt-list'); if (!el) return;
  renderHaChips();
  if (!HA.data.length) { el.innerHTML = '<p style="color:var(--gray)">No appointment requests yet.</p>'; return; }
  const list = _haFilter(HA.data, true);
  if (!list.length) {
    el.innerHTML = '<div style="text-align:center;padding:30px 10px;color:var(--gray)"><i class="fas fa-filter" style="font-size:1.8rem;opacity:.3;display:block;margin-bottom:10px"></i>No appointments match these filters.<div style="margin-top:10px"><button type="button" class="rx-chip" data-act="clear">Clear filters</button></div></div>';
    return;
  }
  if (HA.view === 'doctor') {
    const groups = new Map();
    list.forEach(a => { const k = _isAssigned(a) ? _apptKey(a) : '__none'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(a); });
    const order = ['__none'].concat(hospitalDoctors.map(_drKey)); [...groups.keys()].forEach(k => { if (!order.includes(k)) order.push(k); });
    el.innerHTML = order.filter(k => groups.has(k)).map(k => {
      const items = groups.get(k), dr = k === '__none' ? null : hospitalDoctors.find(d => _drKey(d) === k);
      const pend = items.filter(a => (a.status || 'pending') === 'pending').length, col = HA.collapsed.has(k);
      const duty = dr ? _dutyState(dr) : null, dcol = duty ? { on: ['#166534', '#f0fdf4'], later: ['#92400e', '#fff7ed'], done: ['#475569', '#f1f5f9'], off: ['#64748b', '#f1f5f9'] }[duty.k] : null;
      const title = k === '__none' ? 'Unassigned' : (dr ? dr.name : (items[0].doctorName || k));
      return `<div class="ha-grp">
        <button type="button" class="ha-grp-h${k === '__none' ? ' un' : ''}" data-act="grp" data-key="${_esc(k)}">
          <span class="ha-av">${k === '__none' ? '<i class="fas fa-user-slash"></i>' : _esc(title.replace(/^Dr\.?\s*/i, '').charAt(0))}</span>
          <span style="flex:1;min-width:0;text-align:left"><strong>${_esc(title)}</strong><span class="ha-grp-s">${dr && dr.spec ? _esc(dr.spec) + ' · ' : ''}${items.length} appointment${items.length > 1 ? 's' : ''}${pend ? ' · ' + pend + ' pending' : ''}</span></span>
          ${duty ? `<span class="hd-chip" style="color:${dcol[0]};background:${dcol[1]}">${_esc(duty.label)}</span>` : ''}
          <i class="fas fa-chevron-${col ? 'down' : 'up'}" style="color:#94a3b8"></i></button>
        ${col ? '' : `<div class="ha-grp-b">${items.map(_haRow).join('')}</div>`}</div>`;
    }).join('');
  } else {
    el.innerHTML = list.map(_haRow).join('');
  }
}

function _haWire() {
  const el = document.getElementById('h-appt-list'); if (!el || HA.wired) return; HA.wired = true;
  el.addEventListener('click', e => {
    const t = e.target.closest('[data-act]'); if (!t) return;
    const act = t.dataset.act;
    if (act === 'clear') { HA.status = 'all'; HA.q = ''; HA.date = 'all'; HA.doctor = 'all'; renderHaToolbar(); renderHaList(); return; }
    if (act === 'grp') { const k = t.dataset.key; if (HA.collapsed.has(k)) HA.collapsed.delete(k); else HA.collapsed.add(k); renderHaList(); return; }
    const a = HA.data.find(x => String(x.id) === t.dataset.id); if (!a) return;
    if (act === 'sel') { if (t.checked) HA.sel.add(String(a.id)); else HA.sel.delete(String(a.id)); renderHaChips(); return; }
    if (act === 'confirm') _haConfirm(a);
    if (act === 'complete') _haComplete(a);
    if (act === 'video') openVideoCall({ portal: 'hospital', peerName: a.patientName || 'Patient', purpose: _purposeLabel(a.purpose), date: _haDateLabel(a), time: a.timeSlot });
    if (act === 'assign' || act === 'reject' || act === 'resched') openHaModal(act, a);
  });
}

/* ---------- actions ---------- */
async function _haUpdate(a, patch) {
  if (a._real) { await updateDoc(doc(db, 'appointments', a.id), patch); return; }
  const d = DEMO_APPOINTMENTS.find(x => x.id === a.id); if (d) Object.assign(d, patch);
}
async function _haConfirm(a) {
  spin(true);
  try { await _haUpdate(a, { status: 'confirmed' }); toast('Appointment confirmed ✅', 'success'); }
  catch (e) { toast('Error', 'error'); }
  spin(false); loadHospAppts();
}
async function _haComplete(a) {
  spin(true);
  try { await _haUpdate(a, { status: 'completed' }); toast('Marked as completed ✅', 'success'); }
  catch (e) { toast('Error', 'error'); }
  spin(false); loadHospAppts();
}
async function _haBulkConfirm() {
  const ids = [...HA.sel], list = HA.data.filter(a => ids.includes(String(a.id)) && (a.status || 'pending') === 'pending');
  if (!list.length) return;
  spin(true);
  try { await Promise.all(list.map(a => _haUpdate(a, { status: 'confirmed' }))); toast(`${list.length} appointment${list.length > 1 ? 's' : ''} confirmed ✅`, 'success'); }
  catch (e) { toast('Some appointments could not be confirmed', 'error'); }
  HA.sel.clear(); spin(false); loadHospAppts();
}

function _haShell(icon, color, title, body) {
  return `<div class="rx-bar" style="justify-content:space-between;align-items:center">
      <div style="font-weight:800;font-size:1.02rem"><i class="fas ${icon}" style="color:${color}"></i> ${title}</div>
      <button type="button" class="rx-chip" id="ha-x"><i class="fas fa-times"></i></button></div>
    <div style="padding:16px 22px 22px">${body}</div>`;
}
function _haWho(a) {
  return `<div style="background:#f8fafc;border:1px solid #e8eef5;border-radius:12px;padding:10px 14px;margin-bottom:14px"><strong>${_esc(a.patientName || 'Patient')}</strong>
    <div style="font-size:.8rem;color:var(--gray)">${_esc(_purposeLabel(a.purpose))} · ${_esc(_haDateLabel(a))}${a.timeSlot ? ', ' + _esc(a.timeSlot) : ''}</div></div>`;
}

function openHaModal(kind, a) {
  const box = document.getElementById('ha-modal'), ov = document.getElementById('ha-modal-overlay'); if (!box) return;
  const close = () => ov.classList.remove('open');
  const dr = _apptDoctor(a);

  if (kind === 'assign') {
    const sug = _haSuggest(a), cur = _isAssigned(a) ? _apptKey(a) : '';
    const opts = hospitalDoctors.map(d => {
      const k = _drKey(d), fit = _haFit(d, a);
      return `<label class="ha-opt${k === cur ? ' on' : ''}"><input type="radio" name="ha-pick" value="${_esc(k)}" ${k === cur ? 'checked' : ''}>
        <div style="flex:1;min-width:0"><strong>${_esc(d.name)}</strong>${sug && sug === d ? ' <span class="ha-sug">Suggested</span>' : ''}
        <div class="ha-opt-s">${_esc(d.spec || '')}${d.days && d.days.length ? ' · ' + _esc(d.days.join(', ')) : ''}${d.timeStart ? ' · ' + _to12(d.timeStart) + '–' + _to12(d.timeEnd) : ''}</div>
        ${fit.map(t => `<div class="ha-warnline"><i class="fas fa-triangle-exclamation"></i> ${_esc(t)}</div>`).join('')}</div></label>`;
    }).join('');
    box.innerHTML = _haShell('fa-user-md', 'var(--primary)', 'Assign doctor', `${_haWho(a)}
      ${hospitalDoctors.length ? `<div class="ha-opts">${opts}<label class="ha-opt${cur === '' ? ' on' : ''}"><input type="radio" name="ha-pick" value="" ${cur === '' ? 'checked' : ''}><div><strong>Unassigned</strong><div class="ha-opt-s">Visible to every doctor of this hospital</div></div></label></div>` : '<p class="hd-empty">Add doctors in the Doctors tab first.</p>'}
      <div style="display:flex;gap:8px;margin-top:16px"><button type="button" id="ha-ok" class="btn btn-primary btn-sm"><i class="fas fa-check"></i> Save</button><button type="button" id="ha-cancel" class="btn btn-outline btn-sm">Cancel</button></div>`);
    box.querySelectorAll('.ha-opt input').forEach(r => r.addEventListener('change', () => box.querySelectorAll('.ha-opt').forEach(l => l.classList.toggle('on', l.querySelector('input').checked))));
    box.querySelector('#ha-ok').addEventListener('click', async () => {
      const v = (box.querySelector('input[name="ha-pick"]:checked') || {}).value || '', pick = hospitalDoctors.find(d => _drKey(d) === v);
      const patch = pick ? { doctorId: pick.doctorId || null, doctorName: pick.name, doctorSpec: pick.spec || '' } : { doctorId: null, doctorName: null, doctorSpec: null };
      spin(true);
      try { await _haUpdate(a, patch); toast(pick ? `Assigned to ${pick.name} ✅` : 'Doctor unassigned', 'success'); close(); }
      catch (e) { toast('Could not save the assignment', 'error'); }
      spin(false); loadHospAppts();
    });
  }

  if (kind === 'reject') {
    const REJ = ['Doctor unavailable at that time', 'Selected slot is not available', 'Service not offered here', 'Incomplete or duplicate request', 'Other'];
    box.innerHTML = _haShell('fa-ban', 'var(--danger)', 'Reject appointment', `${_haWho(a)}
      ${_isEmergencyAppt(a) ? '<div class="rx-warn" style="margin:0 0 12px"><i class="fas fa-triangle-exclamation"></i> This is marked <strong>Emergency</strong>. Consider rescheduling or referring the patient instead.</div>' : ''}
      <label class="rx-lbl">Reason</label><select id="ha-reason" class="rx-input">${REJ.map(r => `<option>${_esc(r)}</option>`).join('')}</select>
      <label class="rx-lbl" style="margin-top:12px">Message to patient <span style="text-transform:none;font-weight:600;color:#94a3b8">(optional)</span></label>
      <textarea id="ha-note" rows="2" class="rx-input" style="resize:vertical" placeholder="e.g. Please book a slot after 2 PM tomorrow."></textarea>
      <div style="display:flex;gap:8px;margin-top:16px"><button type="button" id="ha-ok" class="btn btn-sm" style="background:var(--danger);color:#fff"><i class="fas fa-ban"></i> Reject appointment</button><button type="button" id="ha-cancel" class="btn btn-outline btn-sm">Cancel</button></div>`);
    box.querySelector('#ha-ok').addEventListener('click', async () => {
      const p = { reason: box.querySelector('#ha-reason').value, note: box.querySelector('#ha-note').value.trim() };
      spin(true);
      try { await _haApply('reject', a, p); close(); } catch (e) { console.warn(e); toast('Could not reject the appointment', 'error'); }
      spin(false); loadHospAppts();
    });
  }

  if (kind === 'resched') {
    const RES = ['Doctor unavailable at that time', 'Emergency case / surgery', 'Slot already full', 'Patient requested a change', 'Other'];
    const tmr = new Date(); tmr.setDate(tmr.getDate() + 1); const maxd = new Date(); maxd.setDate(maxd.getDate() + 90);
    box.innerHTML = _haShell('fa-calendar-days', 'var(--primary)', 'Reschedule appointment', `${_haWho(a)}
      ${dr ? `<div style="font-size:.8rem;color:var(--gray);margin:-6px 0 12px"><i class="fas fa-user-md"></i> ${_esc(dr.name)} — slots follow this doctor's timing</div>` : ''}
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <div style="flex:1;min-width:150px"><label class="rx-lbl">New date</label><input type="date" id="ha-date2" class="rx-input" min="${_isoDate(new Date())}" max="${_isoDate(maxd)}" value="${_isoDate(tmr)}"></div>
        <div style="flex:1;min-width:150px"><label class="rx-lbl">New time</label><select id="ha-slot" class="rx-input"></select></div></div>
      <label class="rx-lbl" style="margin-top:12px">Reason</label><select id="ha-reason" class="rx-input">${RES.map(r => `<option>${_esc(r)}</option>`).join('')}</select>
      <label class="rx-lbl" style="margin-top:12px">Message to patient <span style="text-transform:none;font-weight:600;color:#94a3b8">(optional)</span></label>
      <textarea id="ha-note" rows="2" class="rx-input" style="resize:vertical" placeholder="e.g. Please bring your previous reports."></textarea>
      <div id="ha-err" class="rx-warn" style="display:none"></div>
      <div style="display:flex;gap:8px;margin-top:16px"><button type="button" id="ha-ok" class="btn btn-primary btn-sm"><i class="fas fa-check"></i> Confirm new time</button><button type="button" id="ha-cancel" class="btn btn-outline btn-sm">Cancel</button></div>`);
    const dateEl = box.querySelector('#ha-date2'), slotEl = box.querySelector('#ha-slot'), err = box.querySelector('#ha-err'), ok = box.querySelector('#ha-ok');
    const refresh = () => {
      const d = dateEl.value ? new Date(dateEl.value + 'T00:00:00') : null;
      const key = _isAssigned(a) ? _apptKey(a) : null;
      const taken = new Set(d && key ? HA.data.filter(x => x.id !== a.id && x._ts === d.getTime() && !['rejected', 'completed'].includes(x.status) && _apptKey(x) === key).map(x => String(x.timeSlot || '').trim()) : []);
      const prev = slotEl.value;
      slotEl.innerHTML = _docSlots(dr || {}).map(s => `<option value="${s}"${taken.has(s) ? ' disabled' : ''}>${s}${taken.has(s) ? ' (booked)' : ''}</option>`).join('');
      if (prev && [...slotEl.options].some(o => o.value === prev && !o.disabled)) slotEl.value = prev;
      else { const f = [...slotEl.options].find(o => !o.disabled); if (f) slotEl.value = f.value; }
      let msg = '';
      if (!d) msg = 'Pick a date.';
      else if (dr && dr.days && dr.days.length && !dr.days.includes(d.toLocaleDateString('en-US', { weekday: 'short' }))) msg = `${dr.name} doesn't consult on ${d.toLocaleDateString('en-US', { weekday: 'long' })}s (${dr.days.join(', ')}). Pick another date or change the doctor.`;
      else if (![...slotEl.options].some(o => !o.disabled)) msg = 'No free slots on this date.';
      err.style.display = msg ? 'block' : 'none'; err.textContent = msg; ok.disabled = !!msg; ok.style.opacity = msg ? .5 : 1;
    };
    dateEl.addEventListener('change', refresh); refresh();
    ok.addEventListener('click', async () => {
      const p = { reason: box.querySelector('#ha-reason').value, note: box.querySelector('#ha-note').value.trim(), date: new Date(dateEl.value + 'T00:00:00'), slot: slotEl.value };
      spin(true);
      try { await _haApply('resched', a, p); close(); } catch (e) { console.warn(e); toast('Could not reschedule the appointment', 'error'); }
      spin(false); loadHospAppts();
    });
  }

  box.querySelector('#ha-x').addEventListener('click', close);
  box.querySelector('#ha-cancel').addEventListener('click', close);
  ov.classList.add('open');
}

async function _haApply(kind, a, p) {
  if (kind === 'reject') {
    await _haUpdate(a, Object.assign({ status: 'rejected', rejectReason: p.reason, hospitalMessage: p.note, rejectedBy: 'Hospital' }, a._real ? { rejectedAt: serverTimestamp() } : {}));
    toast('Appointment rejected — reason saved for the patient', 'info');
    return;
  }
  const from = (a._ts != null ? _fmtDate(a._ts) : (a.date || '')) + (a.timeSlot ? ', ' + a.timeSlot : '');
  const common = { timeSlot: p.slot, status: 'confirmed', rescheduledFrom: from, rescheduleReason: p.reason, hospitalMessage: p.note, rescheduledBy: 'Hospital' };
  if (a._real) await _haUpdate(a, Object.assign({ date: p.date.toLocaleDateString(), rescheduledAt: serverTimestamp() }, common));
  else {
    // demo dates are stored relative to the demo base so the dashboard and this list stay consistent
    const off = Math.round((p.date.getTime() - _startOfToday()) / 86400000);
    await _haUpdate(a, Object.assign({ date: _isoDate(new Date(_HD_DEMO_BASE + off * 86400000)) }, common));
  }
  toast(`Rescheduled to ${_fmtDate(p.date.getTime())}, ${p.slot} ✅`, 'success');
}

async function loadHospAppts() {
  const el = document.getElementById('h-appt-list'); if (!el) return;
  if (!HA.data.length) el.innerHTML = '<p style="color:var(--gray)">Loading...</p>';
  _haWire();
  HA.data = await _haFetch();
  renderHaToolbar(); renderHaList();
}
window.loadHospAppts = loadHospAppts;

function _wireConsultTools(body, it, scrollToRx, scrollToHistory) {
  _wireNotes(body, it);
  _wireRx(body, it);
  _wireTimeline(body, it);
  if (scrollToHistory) {
    setTimeout(() => {
      const sec = body.querySelector('#pt-timeline');
      if (sec) { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); sec.style.boxShadow = '0 0 0 3px #0ea5e9'; setTimeout(() => { sec.style.boxShadow = 'none'; }, 1500); }
    }, 150);
  }
  if (scrollToRx) {
    setTimeout(() => {
      const sec = body.querySelector('#rx-writer');
      if (sec) { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); sec.style.boxShadow = '0 0 0 3px #d946ef'; setTimeout(() => { sec.style.boxShadow = 'none'; }, 1500); }
    }, 150);
  }
}

/* AI Clinical Assistant: compares previous vs current labs, flags abnormalities & risks */
function runAIAnalysis(it, resultsEl, runBtn) {
  const labs = (it.report && it.report.labs) || [];
  if (!labs.length) {
    resultsEl.innerHTML = '<p style="font-size:.82rem;color:#4c51bf">No previous lab data available for this patient to compare yet.</p>';
    return;
  }
  runBtn.disabled = true;
  const origLabel = runBtn.innerHTML;
  runBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Analyzing report...';
  resultsEl.innerHTML = '<p style="font-size:.82rem;color:#4c51bf"><i class="fas fa-spinner fa-spin"></i> Comparing previous vs current report...</p>';
  setTimeout(() => {
    const insights = generateAIInsights(labs);
    resultsEl.innerHTML = renderAIInsightsHtml(insights);
    runBtn.disabled = false;
    runBtn.innerHTML = '<i class="fas fa-rotate"></i> Re-run Analysis';
  }, 1100);
}

const AI_RISK_RULES = [
  { match: /hemoglobin|\bhb\b/i, whenLow: 'possible anemia risk', whenHigh: 'possible polycythemia risk' },
  { match: /ldl|cholesterol/i, whenHigh: 'elevated cardiovascular risk' },
  { match: /blood sugar|glucose|hba1c/i, whenHigh: 'possible diabetes / poor glycaemic control risk' },
  { match: /creatinine/i, whenHigh: 'possible renal impairment' },
  { match: /potassium/i, whenHigh: 'hyperkalemia risk — review ACE/ARB dosing', whenLow: 'hypokalemia risk' },
  { match: /tsh/i, whenHigh: 'possible hypothyroidism', whenLow: 'possible hyperthyroidism' },
  { match: /systolic/i, whenHigh: 'uncontrolled hypertension risk' },
  { match: /ferritin/i, whenLow: 'iron deficiency risk' },
  { match: /platelet/i, whenLow: 'bleeding risk — monitor platelet count', whenHigh: 'clotting risk' },
];

function generateAIInsights(labs) {
  const abnormalities = [];
  const risks = [];
  labs.forEach(l => {
    const [min, max] = l.range;
    const isAbnormal = l.current < min || l.current > max;
    const trend = l.current > l.previous ? 'up' : l.current < l.previous ? 'down' : 'stable';
    const pctChange = l.previous ? Math.abs(((l.current - l.previous) / l.previous) * 100) : 0;
    if (isAbnormal || trend !== 'stable') abnormalities.push({ ...l, isAbnormal, trend, pctChange });
    if (isAbnormal) {
      const rule = AI_RISK_RULES.find(r => r.match.test(l.test));
      if (rule) {
        const dir = l.current > max ? 'whenHigh' : 'whenLow';
        if (rule[dir]) risks.push(`${l.test} ${trend === 'down' ? 'decreased' : 'increased'} from ${l.previous} → ${l.current} ${l.unit}, ${rule[dir]}.`);
      }
    }
  });
  const abnormalCount = abnormalities.filter(a => a.isAbnormal).length;
  let summary;
  if (!abnormalCount) {
    summary = `All ${labs.length} tracked parameter(s) are within the normal range compared to the previous report. No significant abnormalities detected — routine follow-up recommended.`;
  } else {
    const worst = abnormalities.filter(a => a.isAbnormal).sort((a, b) => b.pctChange - a.pctChange)[0];
    summary = `${abnormalCount} of ${labs.length} tracked parameter(s) are outside the normal range. Most notable: ${worst.test} changed from ${worst.previous} ${worst.unit} to ${worst.current} ${worst.unit} (${worst.trend === 'up' ? '↑' : '↓'} ${worst.pctChange.toFixed(0)}%).${risks.length ? ' Please review the flagged risk factors below before finalizing the treatment plan.' : ''}`;
  }
  return { abnormalities, risks, summary, abnormalCount, total: labs.length };
}

function renderAIInsightsHtml(ins) {
  const rows = ins.abnormalities.length ? ins.abnormalities.map(a => {
    const color = a.isAbnormal ? '#dc2626' : '#64748b';
    const arrow = a.trend === 'up' ? '<i class="fas fa-arrow-up" style="color:#dc2626"></i>' : a.trend === 'down' ? '<i class="fas fa-arrow-down" style="color:#2563eb"></i>' : '';
    return `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid #e0e7ff;gap:10px;flex-wrap:wrap">
      <div style="font-size:.84rem;font-weight:700;color:#1e293b">${a.test}</div>
      <div style="font-size:.82rem;color:${color};font-weight:700;display:flex;align-items:center;gap:6px">${a.previous} → ${a.current} ${a.unit} ${arrow} ${a.isAbnormal ? '<span style="background:#fee2e2;color:#dc2626;border-radius:10px;padding:1px 8px;font-size:.7rem">Abnormal</span>' : ''}</div>
    </div>`;
  }).join('') : '<p style="font-size:.82rem;color:#64748b">No abnormal or changed parameters found.</p>';

  const riskHtml = ins.risks.length
    ? `<ul style="margin:8px 0 0;padding-left:18px;font-size:.84rem;color:#7f1d1d;font-weight:600">${ins.risks.map(r => `<li style="margin-bottom:4px">${r}</li>`).join('')}</ul>`
    : '<p style="font-size:.82rem;color:#64748b;margin-top:8px">No specific risk factors flagged.</p>';

  return `
    <div style="background:#fff;border-radius:12px;padding:14px;border:1px solid #e0e7ff;margin-bottom:10px">
      <div style="font-size:.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:#4338ca;margin-bottom:6px"><i class="fas fa-magnifying-glass-chart"></i> Abnormalities (Previous → Current)</div>
      ${rows}
    </div>
    <div style="background:#fff5f5;border-radius:12px;padding:14px;border:1px solid #fecaca;margin-bottom:10px">
      <div style="font-size:.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:#b91c1c;margin-bottom:2px"><i class="fas fa-triangle-exclamation"></i> Risk Factors</div>
      ${riskHtml}
    </div>
    <div style="background:#eef2ff;border-radius:12px;padding:14px;border:1px solid #c7d2fe">
      <div style="font-size:.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:#4338ca;margin-bottom:6px"><i class="fas fa-file-lines"></i> AI Summary</div>
      <div style="font-size:.85rem;color:#3730a3;line-height:1.55">${ins.summary}</div>
    </div>`;
}

function renderDoctorRequests(items) {
  const el = document.getElementById('doc-requests-list');
  if (!items.length) { el.innerHTML = '<p style="color:var(--gray)">No new consultation requests.</p>'; return; }
  el.innerHTML = '';
  items.forEach(r => {
    const div = document.createElement('div');
    div.className = 'doc-req-item';
    div.innerHTML = `
      <div>
        <strong>${r.patient}</strong>
        <div style="color:var(--gray);font-size:.85rem">Consultation requested for ${r.requestedFor} · ${r.type}</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-secondary btn-sm doc-req-accept" data-id="${r.id}" data-real="${!!r._real}"><i class="fas fa-check"></i> Accept</button>
        <button class="btn btn-outline btn-sm doc-req-resched" data-id="${r.id}"><i class="fas fa-calendar-days"></i> Reschedule</button>
        <button class="btn btn-danger btn-sm doc-req-decline" data-id="${r.id}" data-real="${!!r._real}"><i class="fas fa-times"></i> Decline</button>
      </div>`;
    el.appendChild(div);

    div.querySelector('.doc-req-accept').addEventListener('click', async (e) => {
      const isReal = e.currentTarget.dataset.real === 'true';
      if (isReal) {
        spin(true);
        try { for (const _id of [r.id, ...(r._dupIds || [])]) await updateDoc(doc(db, 'appointments', _id), { status: 'confirmed' }); }
        catch (err) { toast('Error accepting request', 'error'); spin(false); return; }
        spin(false);
      } else {
        DOC_REQUESTS_REMOVED.add(r.id);
        const [datePart, timePart] = r.requestedFor.split(',').map(s => s.trim());
        DOC_TODAY_EXTRA.push({ id: `${r.id}-acc`, time: timePart || '-', patient: r.patient, type: r.type, status: 'confirmed', priority: 'normal' });
      }
      toast('Consultation request accepted ✅', 'success');
      loadDoctorDashboard();
    });
    div.querySelector('.doc-req-decline').addEventListener('click', () => openApptAction('reject', { kind: 'request', item: r }));
    div.querySelector('.doc-req-resched').addEventListener('click', () => openApptAction('reschedule', { kind: 'request', item: r }));
  });
}

document.getElementById('btn-refresh-doc-appts')?.addEventListener('click', loadDoctorDashboard);

document.getElementById('btn-doctor-logout').addEventListener('click', () => {
  DOC_SESSION = null;
  sessionStorage.removeItem('vc_doctor_session');
  toast('Logged out', 'info');
  showPage('page-landing');
});

// Restore an existing doctor session on page refresh (doctors aren't Firebase Auth users,
// so this is kept separately from onAuthStateChanged below).
(function restoreDoctorSession() {
  try {
    const raw = sessionStorage.getItem('vc_doctor_session');
    if (raw) { DOC_SESSION = JSON.parse(raw); showDoctorPortal(); }
  } catch (e) {}
})();

document.getElementById('btn-logout').addEventListener('click', async () => {
  if (chatUnsub) chatUnsub();
  if (hospChatUnsub) hospChatUnsub();
  await signOut(auth); toast('Logged out', 'info');
});

onAuthStateChanged(auth, async user => {
  if (user) {
    spin(true);
    try {
      const snap = await getDoc(doc(db, 'users', user.uid));
      if (snap.exists()) {
        CU = user; UD = snap.data();
        window._CU = CU;  // keep global in sync
        updateHeader();
        if (UD.role === 'admin') { showPage('page-admin'); loadAdminQueue(); }
        else if (UD.role === 'hospital') {
          showPage('page-hospital'); switchTab('hospital', 'h-dashboard');
          // Sync doctor list to match this hospital's mock pool (e.g. Ganga Ram)
          setTimeout(syncHospitalDoctorsToMockPool, 300);
        }
        else { showPage('page-patient'); switchTab('patient', 'p-hospitals'); }
        toast(`Welcome back, ${UD.hospitalName || UD.name}! 👋`, 'success');
      }
    } catch (err) { console.error(err); }
    spin(false);
  } else {
    CU = null; UD = null; window._CU = null;
    // Don't stomp on an active doctor session (doctors aren't Firebase Auth users).
    if (DOC_SESSION) { showDoctorPortal(); } else { showPage('page-landing'); }
  }
});

function updateHeader() {
  if (!UD) return;
  const name = UD.hospitalName || UD.name || 'User';
  document.getElementById('hdr-name').textContent = name;
  document.getElementById('hdr-role').textContent = UD.role === 'hospital' ? 'Hospital' : UD.role === 'admin' ? 'Admin' : 'Patient';
  document.getElementById('hdr-initial').textContent = name.charAt(0).toUpperCase();
  if (UD.role === 'hospital') {
    document.getElementById('h-profile-photo').textContent = name.charAt(0).toUpperCase();
    _vHeaderBadge();
  } else { document.getElementById('p-profile-photo').textContent = name.charAt(0).toUpperCase(); }
}

/* HOSPITAL: VERIFICATION */
function prefillVerification() {
  if (!UD) return;
  document.getElementById('hd-name').value = UD.hospitalName || '';
  document.getElementById('hd-addr').value = UD.address || '';
  document.getElementById('hd-phone').value = UD.contact || '';
  document.getElementById('hd-email').value = UD.email || '';
  document.getElementById('hd-spec').value = UD.specialties || '';
  document.getElementById('hd-hours').value = UD.hours || '';
  document.getElementById('hd-gst').value = UD.gstNumber || '';
  document.getElementById('hd-reg').value = UD.regNumber || '';
  validateGST(document.getElementById('hd-gst'));
  if (UD.phoneVerified) {
    document.getElementById('phone-verified-wrap').style.display = 'flex';
    document.getElementById('btn-open-phone-verify').style.display = 'none';
    const reVerifyBtn = document.getElementById('btn-reverify');
    if (reVerifyBtn) reVerifyBtn.style.display = 'inline-flex';
  } else {
    document.getElementById('phone-verified-wrap').style.display = 'none';
    document.getElementById('btn-open-phone-verify').style.display = 'flex';
  }
  renderVerificationStatus();
}
document.getElementById('form-hdetails').addEventListener('submit', async e => {
  e.preventDefault(); spin(true);
  try {
    const u = {
      hospitalName: document.getElementById('hd-name').value.trim(),
      address: document.getElementById('hd-addr').value.trim(),
      contact: document.getElementById('hd-phone').value.trim(),
      email: document.getElementById('hd-email').value.trim(),
      specialties: document.getElementById('hd-spec').value.trim(),
      hours: document.getElementById('hd-hours').value.trim(),
      gstNumber: document.getElementById('hd-gst').value.trim().toUpperCase(),
      regNumber: document.getElementById('hd-reg').value.trim(),
    };
    // Validate GST format before saving
    const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
    if (u.gstNumber && !gstRegex.test(u.gstNumber)) {
      toast('Invalid GST number format. Example: 22AAAAA0000A1Z5', 'error'); spin(false); return;
    }
    await updateDoc(doc(db, 'users', CU.uid), u);
    UD = { ...UD, ...u }; updateHeader(); renderVerificationStatus(); toast('Details saved ✅', 'success');
  } catch (err) { toast('Error saving', 'error'); }
  spin(false);
});



/* HOSPITAL: PROFILE */
function prefillHospProfile() {
  if (!UD) return;
  document.getElementById('hp-name').value = UD.hospitalName || '';
  document.getElementById('hp-addr').value = UD.address || '';
  document.getElementById('hp-phone').value = UD.contact || '';
  document.getElementById('hp-email').value = UD.email || '';
  document.getElementById('hp-desc').value = UD.description || '';
}
document.getElementById('form-hprofile').addEventListener('submit', async e => {
  e.preventDefault(); spin(true);
  try {
    const u = {
      hospitalName: document.getElementById('hp-name').value.trim(),
      address: document.getElementById('hp-addr').value.trim(),
      contact: document.getElementById('hp-phone').value.trim(),
      email: document.getElementById('hp-email').value.trim(),
      description: document.getElementById('hp-desc').value.trim(),
    };
    await updateDoc(doc(db, 'users', CU.uid), u);
    UD = { ...UD, ...u }; updateHeader(); toast('Profile updated ✅', 'success');
  } catch (err) { toast('Error saving', 'error'); }
  spin(false);
});

/* =====================================================================
   HOSPITAL: APPOINTMENTS — Demo data + real Firestore data merged
   ===================================================================== */
const DEMO_APPOINTMENTS = [
  { id: 'demo1', patientName: 'Aarav Sharma', purpose: 'General Consultation', date: '2025-02-26', timeSlot: '10:00 AM', notes: 'Fever and cold since 3 days', patientEmail: 'aarav.sharma@email.com', status: 'confirmed' },
  { id: 'demo2', patientName: 'Priya Mehta', purpose: 'Cardiology Check-up', date: '2025-02-26', timeSlot: '11:30 AM', notes: 'Routine heart check-up', patientEmail: 'priya.mehta@email.com', status: 'confirmed' },
  { id: 'demo3', patientName: 'Rahul Verma', purpose: 'Orthopaedic Consultation', date: '2025-02-27', timeSlot: '09:00 AM', notes: 'Knee pain for 2 weeks', patientEmail: 'rahul.verma@email.com', status: 'pending' },
  { id: 'demo4', patientName: 'Sneha Patil', purpose: 'Dermatology', date: '2025-02-27', timeSlot: '02:00 PM', notes: 'Skin rash on arms', patientEmail: 'sneha.patil@email.com', status: 'pending' },
  { id: 'demo5', patientName: 'Karan Joshi', purpose: 'Paediatrics', date: '2025-02-28', timeSlot: '10:30 AM', notes: 'Child vaccination follow-up', patientEmail: 'karan.joshi@email.com', status: 'pending' },
];

document.getElementById('btn-refresh-happts').addEventListener('click', loadHospAppts);

async function loadSOSAlerts() {
  try {
    const snap = await getDocs(collection(db, 'sos_alerts'));
    const alerts = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(a => a.hospitalId === CU.uid && a.status === 'active');
    const section = document.getElementById('sos-alerts-section');
    const list = document.getElementById('sos-alerts-list');
    if (!alerts.length) { section.style.display = 'none'; return; }
    section.style.display = 'block';
    list.innerHTML = '';
    alerts.forEach(a => {
      const div = document.createElement('div');
      div.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:10px;background:#fff;border-radius:8px;margin-bottom:8px;flex-wrap:wrap;gap:8px';
      div.innerHTML = `
        <div>
          <strong style="color:var(--dark)">${a.patientName}</strong>
          <div style="font-size:.82rem;color:var(--gray)">📍 GPS: ${a.lat?.toFixed(4)}, ${a.lng?.toFixed(4)} · 📞 ${a.patientPhone || 'N/A'}</div>
          <div style="font-size:.78rem;color:var(--gray)">${new Date(a.createdAt).toLocaleTimeString()}</div>
        </div>
        <div style="display:flex;gap:8px">
          ${a.patientPhone ? `<a href="tel:${a.patientPhone}" class="btn btn-danger btn-sm"><i class="fas fa-phone"></i> Call Patient</a>` : ''}
          <button class="btn btn-secondary btn-sm" onclick="dismissSOS('${a.id}')"><i class="fas fa-check"></i> Responded</button>
        </div>`;
      list.appendChild(div);
    });
  } catch(e) { console.error('SOS alerts error', e); }
}

window.dismissSOS = async function(id) {
  try {
    await updateDoc(doc(db, 'sos_alerts', id), { status: 'responded' });
    toast('SOS marked as responded ✅', 'success');
    loadSOSAlerts();
  } catch(e) { toast('Error updating SOS', 'error'); }
}

/* =====================================================================
   HOSPITAL: QUERIES — Real-time chat
   ===================================================================== */
let hospChatPatientId = null, hospChatUnsub = null;

/* ── Demo patients & their conversations ── */
const DEMO_PATIENTS = [
  {
    id: 'demo_priya', name: 'Priya Chaudhary',
    messages: [
      { from: 'patient', text: 'Hello, I would like to know more about the Gastroenterology department. I have been experiencing persistent acidity and bloating for the past month.', time: '10:05 AM' },
      { from: 'hospital', text: 'Hello Priya! Thank you for reaching out to Sir Ganga Ram Hospital. Our Gastroenterology department is highly specialised with experienced consultants. Persistent acidity and bloating should definitely be evaluated. How long have you had these symptoms?', time: '10:12 AM' },
      { from: 'patient', text: 'About 4 weeks now. It gets worse after meals especially at night. I have also had some mild nausea.', time: '10:15 AM' },
      { from: 'hospital', text: 'That pattern could indicate acid reflux (GERD) or gastritis. We would recommend an upper endoscopy for a definitive diagnosis. Our GI team is available Monday to Saturday, 9AM–4PM. Shall we book a consultation for you?', time: '10:18 AM' },
      { from: 'patient', text: 'Yes please. Is there anything I should avoid eating before the appointment?', time: '10:20 AM' },
      { from: 'hospital', text: 'For the consultation itself, no specific dietary restrictions are needed. However if an endoscopy is scheduled, you will need to fast for 6–8 hours beforehand. Our team will guide you fully at the time of booking. Your slot is noted — we will confirm shortly! 🙏', time: '10:24 AM' },
    ]
  },
  {
    id: 'demo_pat1', name: 'Aarav Sharma',
    messages: [
      { from: 'patient', text: 'Hello, I have been experiencing high fever and cold for the past 3 days. Should I come in?', time: '9:05 AM' },
      { from: 'hospital', text: 'Hello Aarav! Yes, it would be best to visit us for a proper check-up. Our OPD is open from 9 AM to 5 PM. Please bring your previous medical records if any.', time: '9:18 AM' },
      { from: 'patient', text: 'Thank you! Can I come tomorrow at 10 AM?', time: '9:20 AM' },
      { from: 'hospital', text: 'Absolutely, your appointment is noted for tomorrow 10 AM. Please register at the front desk on arrival. 😊', time: '9:25 AM' },
    ]
  },
  {
    id: 'demo_pat2', name: 'Priya Mehta',
    messages: [
      { from: 'patient', text: 'Hi, I recently had a heart check-up elsewhere and my ECG showed some irregularities. Should I be worried?', time: '11:00 AM' },
      { from: 'hospital', text: 'Hi Priya, ECG irregularities can have various causes. We recommend visiting our Cardiology department for a detailed evaluation. Please bring your ECG report.', time: '11:10 AM' },
      { from: 'patient', text: 'Okay. Are your cardiologists available on weekends?', time: '11:13 AM' },
      { from: 'hospital', text: 'Yes, we have cardiologists available on Saturday from 10 AM to 2 PM. Would you like to book a slot?', time: '11:17 AM' },
      { from: 'patient', text: 'Yes please, Saturday morning would be great!', time: '11:19 AM' },
      { from: 'hospital', text: 'Noted! Your slot is confirmed for Saturday 11:30 AM. See you then! 🙏', time: '11:22 AM' },
    ]
  },
  {
    id: 'demo_pat3', name: 'Rahul Verma',
    messages: [
      { from: 'patient', text: 'I have had knee pain for 2 weeks now. It gets worse while climbing stairs. What should I do?', time: '2:30 PM' },
      { from: 'hospital', text: 'Hello Rahul! Persistent knee pain needs proper orthopaedic evaluation. We suggest avoiding heavy activity until then. Have you had any injury recently?', time: '2:45 PM' },
      { from: 'patient', text: 'No injury, it just started gradually. I am a bit overweight too.', time: '2:47 PM' },
      { from: 'hospital', text: 'That could be a contributing factor. Our orthopaedic specialist can advise on both treatment and a suitable exercise plan. Please book an appointment at your earliest convenience.', time: '2:52 PM' },
    ]
  },
  {
    id: 'demo_pat4', name: 'Sneha Patil',
    messages: [
      { from: 'patient', text: 'Good morning! I have developed a rash on both arms since yesterday. It is itchy and spreading.', time: '8:50 AM' },
      { from: 'hospital', text: 'Good morning Sneha! Please avoid scratching the area and do not apply any cream without a prescription. Can you share more details — any new soap, food, or fabric you used recently?', time: '9:00 AM' },
      { from: 'patient', text: 'I did try a new detergent two days back!', time: '9:02 AM' },
      { from: 'hospital', text: 'That could likely be a contact dermatitis reaction. Please discontinue use of that detergent and visit our Dermatology OPD today if possible. We will prescribe the right antihistamine.', time: '9:08 AM' },
      { from: 'patient', text: 'Thank you so much! I will come this afternoon.', time: '9:10 AM' },
    ]
  },
  {
    id: 'demo_pat5', name: 'Karan Joshi',
    messages: [
      { from: 'patient', text: 'Hi, my 2-year-old missed the 18-month vaccination. Is it too late to get it now?', time: '10:15 AM' },
      { from: 'hospital', text: 'Hi Karan! It is not too late — catch-up vaccinations are completely normal. Our Paediatrics department can assess which vaccines are due and administer them safely.', time: '10:25 AM' },
      { from: 'patient', text: 'That is a relief! Do we need to fast before the vaccination?', time: '10:27 AM' },
      { from: 'hospital', text: 'No fasting is required. Just ensure the child is healthy on the day of the visit with no fever. Please carry the immunisation card.', time: '10:30 AM' },
    ]
  },
];

let activeDemoPatientId = null;
const demoLocalMessages = {};

async function loadHospQueries() {
  const listEl = document.getElementById('h-chat-list');
  listEl.innerHTML = '';

  DEMO_PATIENTS.forEach((p, idx) => {
    const lastMsg = p.messages[p.messages.length - 1];
    const isHosp = lastMsg.from === 'hospital';
    const item = document.createElement('div');
    item.dataset.pid = p.id;
    item.style.cssText = 'display:flex;align-items:center;gap:12px;padding:14px 16px;cursor:pointer;border-bottom:1px solid var(--gray-light);transition:background .15s';
    item.innerHTML = `
      <div style="width:40px;height:40px;background:var(--patient);color:#fff;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:1rem;flex-shrink:0">${p.name.charAt(0)}</div>
      <div style="min-width:0;flex:1">
        <div style="font-weight:600;font-size:.9rem;margin-bottom:2px">${p.name}</div>
        <div style="font-size:.76rem;color:var(--gray);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${isHosp ? '🏥 ' : ''}${lastMsg.text}</div>
      </div>`;
    item.addEventListener('mouseenter', () => { if (!item.classList.contains('hq-active')) item.style.background = '#f0f9ff'; });
    item.addEventListener('mouseleave', () => { if (!item.classList.contains('hq-active')) item.style.background = ''; });
    item.addEventListener('click', () => openHospChat(p.id, p.name, null, true));
    listEl.appendChild(item);
    if (idx === 0) setTimeout(() => item.click(), 100);
  });

  try {
    const raw = await getDocs(collection(db, 'chats'));
    const myChats = raw.docs.filter(d => d.id.includes(CU.uid));
    for (const chatDoc of myChats) {
      const chatId = chatDoc.id;
      const patientId = chatId.split('_').find(id => id !== CU.uid);
      const msgsSnap = await getDocs(collection(db, 'chats', chatId, 'messages'));
      if (!msgsSnap.empty) {
        const sorted = sortDesc(msgsSnap.docs);
        const lastMsg = sorted[0].data();
        const patientName = lastMsg.senderRole === 'patient' ? (lastMsg.senderName || 'Patient') : 'Patient';
        const item = document.createElement('div');
        item.dataset.pid = patientId; item.dataset.chatid = chatId;
        item.style.cssText = 'display:flex;align-items:center;gap:12px;padding:14px 16px;cursor:pointer;border-bottom:1px solid var(--gray-light);transition:background .15s';
        item.innerHTML = `
          <div style="width:40px;height:40px;background:var(--patient);color:#fff;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:1rem;flex-shrink:0">${patientName.charAt(0)}</div>
          <div style="min-width:0;flex:1">
            <div style="font-weight:600;font-size:.9rem;margin-bottom:2px">${patientName}</div>
            <div style="font-size:.76rem;color:var(--gray);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${lastMsg.text || ''}</div>
          </div>`;
        item.addEventListener('click', () => openHospChat(patientId, patientName, chatId, false));
        listEl.appendChild(item);
      }
    }
  } catch (err) { /* Firestore unavailable */ }
}

function openHospChat(patientId, patientName, chatId, isDemo) {
  hospChatPatientId = patientId;

  // Highlight active sidebar item
  document.querySelectorAll('#h-chat-list div[data-pid]').forEach(i => {
    i.classList.remove('hq-active'); i.style.background = '';
  });
  const activeItem = document.querySelector(`#h-chat-list div[data-pid="${patientId}"]`);
  if (activeItem) { activeItem.classList.add('hq-active'); activeItem.style.background = '#eff6ff'; }

  // Update header
  const hdr = document.getElementById('h-chat-hdr');
  hdr.innerHTML = `
    <div style="width:42px;height:42px;background:var(--patient);color:#fff;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:1.1rem">${patientName.charAt(0)}</div>
    <div>
      <strong style="font-size:1rem">${patientName}</strong>
      <div style="font-size:.8rem;color:var(--gray);display:flex;align-items:center;gap:5px"><span style="width:7px;height:7px;background:#10b981;border-radius:50%;display:inline-block"></span> Patient</div>
    </div>`;

  // Enable input
  const input = document.getElementById('h-chat-input');
  const sendBtn = document.getElementById('h-btn-send');
  input.disabled = false; sendBtn.disabled = false; sendBtn.style.opacity = '1';

  const msgs = document.getElementById('h-chat-msgs');

  if (isDemo) {
    activeDemoPatientId = patientId;
    if (hospChatUnsub) { hospChatUnsub(); hospChatUnsub = null; }
    const demoP = DEMO_PATIENTS.find(p => p.id === patientId);

    const renderDemoMsgs = () => {
      msgs.innerHTML = '';
      const allMsgs = [...(demoP ? demoP.messages : []), ...(demoLocalMessages[patientId] || [])];
      allMsgs.forEach(m => {
        const isHosp = m.from === 'hospital';
        const wrapper = document.createElement('div');
        wrapper.style.cssText = `display:flex;flex-direction:column;align-items:${isHosp ? 'flex-end' : 'flex-start'}`;
        const bubble = document.createElement('div');
        bubble.style.cssText = `max-width:68%;padding:11px 15px;border-radius:${isHosp ? '18px 18px 4px 18px' : '18px 18px 18px 4px'};font-size:.9rem;line-height:1.5;word-wrap:break-word;${isHosp ? 'background:var(--primary);color:#fff' : 'background:#fff;color:var(--dark);box-shadow:0 1px 4px rgba(0,0,0,.08)'}`;
        bubble.textContent = m.text;
        const time = document.createElement('div');
        time.style.cssText = 'font-size:.72rem;color:var(--gray);margin-top:4px;padding:0 4px';
        time.textContent = m.time || 'Just now';
        wrapper.appendChild(bubble); wrapper.appendChild(time);
        msgs.appendChild(wrapper);
      });
      msgs.scrollTop = msgs.scrollHeight;
    };
    renderDemoMsgs();

    sendBtn._demoSend = () => {
      const text = input.value.trim(); if (!text) return;
      if (!demoLocalMessages[patientId]) demoLocalMessages[patientId] = [];
      const now = new Date();
      const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      demoLocalMessages[patientId].push({ from: 'hospital', text, time });
      input.value = '';
      renderDemoMsgs();
    };
  } else {
    activeDemoPatientId = null;
    sendBtn._demoSend = null;
    if (hospChatUnsub) hospChatUnsub();
    hospChatUnsub = onSnapshot(collection(db, 'chats', chatId, 'messages'), snap => {
      const sorted = sortAsc(snap.docs);
      msgs.innerHTML = '';
      sorted.forEach(d => {
        const m = d.data();
        const isHosp = m.senderId === CU.uid;
        const wrapper = document.createElement('div');
        wrapper.style.cssText = `display:flex;flex-direction:column;align-items:${isHosp ? 'flex-end' : 'flex-start'}`;
        const bubble = document.createElement('div');
        bubble.style.cssText = `max-width:68%;padding:11px 15px;border-radius:${isHosp ? '18px 18px 4px 18px' : '18px 18px 18px 4px'};font-size:.9rem;line-height:1.5;word-wrap:break-word;${isHosp ? 'background:var(--primary);color:#fff' : 'background:#fff;color:var(--dark);box-shadow:0 1px 4px rgba(0,0,0,.08)'}`;
        bubble.textContent = m.text;
        const time = document.createElement('div');
        time.style.cssText = 'font-size:.72rem;color:var(--gray);margin-top:4px;padding:0 4px';
        time.textContent = m.createdAt?.toDate?.().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}) || 'Just now';
        wrapper.appendChild(bubble); wrapper.appendChild(time);
        msgs.appendChild(wrapper);
      });
      msgs.scrollTop = msgs.scrollHeight;
    });
  }
}

async function sendHospMsg() {
  const input = document.getElementById('h-chat-input');
  const text = input.value.trim();
  if (!text || !hospChatPatientId) return;
  const demoSend = document.getElementById('h-btn-send')._demoSend;
  if (activeDemoPatientId && demoSend) { demoSend(); return; }
  const chatId = [CU.uid, hospChatPatientId].sort().join('_');
  input.value = ''; input.disabled = true;
  try {
    await addDoc(collection(db, 'chats', chatId, 'messages'), {
      text, senderId: CU.uid,
      senderName: UD.hospitalName || 'Hospital',
      senderRole: 'hospital',
      createdAt: serverTimestamp()
    });
  } catch (e) { toast('Error sending message', 'error'); console.error(e); }
  input.disabled = false; input.focus();
}

document.getElementById('btn-refresh-hqueries').addEventListener('click', loadHospQueries);
document.getElementById('h-btn-send').addEventListener('click', sendHospMsg);
document.getElementById('h-chat-input').addEventListener('keypress', e => { if (e.key === 'Enter') sendHospMsg(); });

/* PATIENT: HOSPITALS */
const MOCK_HOSPITALS = [
  { id: 'mock_7', hospitalName: 'Ruby Hall Clinic', address: '40, Sassoon Road, Pune - 411001', contact: '+91-20-66455555', hours: '24/7', specialties: 'Cardiology, Nephrology, Oncology, Neurosciences', description: 'One of Pune\'s oldest and most trusted multi-speciality hospitals since 1959.', verified: true, role: 'hospital' },
  { id: 'mock_8', hospitalName: 'Sahyadri Super Speciality Hospital', address: 'Plot No. 30-C, Karve Road, Pune - 411004', contact: '+91-20-67210000', hours: '24/7', specialties: 'Bone Marrow Transplant, Cancer Care, Neurology', description: 'Maharashtra\'s largest private hospital network headquartered in Pune.', verified: true, role: 'hospital' },
  { id: 'mock_9', hospitalName: 'Jehangir Hospital', address: '32, Sassoon Road, Pune - 411001', contact: '+91-20-66810000', hours: '24/7', specialties: 'General Surgery, Orthopedics, Gynecology, ICU', description: 'A leading 350-bed multi-speciality hospital in the heart of Pune since 1946.', verified: true, role: 'hospital' },
  { id: 'mock_10', hospitalName: 'Deenanath Mangeshkar Hospital', address: 'Erandwane, Pune - 411004', contact: '+91-20-49150000', hours: '24/7', specialties: 'Cardiothoracic, Liver Transplant, Pediatrics, Oncology', description: 'One of Pune\'s premier hospitals known for advanced cardiac and transplant care.', verified: true, role: 'hospital' },
  { id: 'mock_1', hospitalName: 'Apollo Hospitals', address: 'Sarita Vihar, New Delhi - 110076', contact: '+91-11-71021021', hours: '24/7', specialties: 'Cardiology, Neurology, Oncology', description: 'One of India\'s leading hospital chains with world-class facilities.', verified: true, role: 'hospital' },
  { id: 'mock_2', hospitalName: 'Fortis Memorial Research Institute', address: 'Sector 44, Gurugram, Haryana - 122002', contact: '+91-124-4962200', hours: '24/7', specialties: 'Orthopedics, Transplant, Robotic Surgery', description: 'A quaternary care multi-speciality hospital.', verified: true, role: 'hospital' },
  { id: 'mock_3', hospitalName: 'AIIMS New Delhi', address: 'Sri Aurobindo Marg, Ansari Nagar, New Delhi - 110029', contact: '+91-11-26588500', hours: 'Mon–Sat 8AM–5PM (Emergency 24/7)', specialties: 'All Specialties, Research & Teaching', description: 'Premier public medical institute and hospital of India.', verified: true, role: 'hospital' },
  { id: 'mock_4', hospitalName: 'Max Super Speciality Hospital', address: 'Press Enclave Road, Saket, New Delhi - 110017', contact: '+91-11-26515050', hours: '24/7', specialties: 'Cardiac Sciences, Cancer Care, Pediatrics', description: 'Multi-speciality hospital offering comprehensive care.', verified: true, role: 'hospital' },
  { id: 'mock_5', hospitalName: 'Medanta – The Medicity', address: 'Sector 38, Gurugram, Haryana - 122001', contact: '+91-124-4141414', hours: '24/7', specialties: 'Heart Institute, Liver Transplant, Orthopedics', description: 'A multi-super-speciality institute with over 1600 beds.', verified: true, role: 'hospital' },
];

async function loadHospitals() {
  const grid = document.getElementById('p-hosp-grid');
  grid.innerHTML = '<p style="color:var(--gray)">Loading hospitals...</p>';
  try {
    const snap = await getDocs(collection(db, 'users'));
    allHospitals = [];
    snap.forEach(d => { const dat = d.data(); if (dat.role === 'hospital' && _vIsLive(dat)) allHospitals.push({ id: d.id, ...dat }); });
    allHospitals = allHospitals.map(h => ({ ...h, hospitalName: (h.hospitalName || '').replace(/Shri Ganga Ram/gi, 'Sir Ganga Ram'), name: (h.name || '').replace(/Shri Ganga Ram/gi, 'Sir Ganga Ram') }));
    // Deduplicate: keep only one entry per normalised hospital name (first wins = real Firebase entry)
    const seenNames = new Set();
    allHospitals = allHospitals.filter(h => {
      const key = (h.hospitalName || h.name || '').toLowerCase().trim();
      if (seenNames.has(key)) return false;
      seenNames.add(key); return true;
    });
    window._allHospitals = allHospitals;
    // Merge mock hospitals (only add if no real ones found, or always show mocks alongside real ones)
    MOCK_HOSPITALS.forEach(m => {
      const mKey = (m.hospitalName || m.name || '').toLowerCase().trim();
      if (!allHospitals.find(h => h.id === m.id || (h.hospitalName || h.name || '').toLowerCase().trim() === mKey))
        allHospitals.push(m);
    });
    renderHospCards(allHospitals); fillHospSelect();
  } catch (err) {
    // On error, show mock hospitals so UI is never empty
    allHospitals = [...MOCK_HOSPITALS];
    window._allHospitals = allHospitals;
    renderHospCards(allHospitals); fillHospSelect();
  }
}

const MOCK_REVIEWS = {
  'mock_7': { avg: 4.6, total: 312, dist: [5,4,3,2,1], pct: [62,22,10,4,2], reviews: [
    { name: 'Priya S.', date: 'Jan 2025', stars: 5, text: 'Excellent cardiology team! Dr. Kulkarni was extremely thorough and patient. The facilities are world-class and the nursing staff very attentive.' },
    { name: 'Rahul M.', date: 'Dec 2024', stars: 4, text: 'Good experience overall. Clean rooms, responsive staff. Waiting time at OPD could be improved but quality of care is top-notch.' },
    { name: 'Anjali K.', date: 'Nov 2024', stars: 5, text: 'My mother was admitted for a nephrology case. The doctors explained everything clearly. Discharge process was smooth. Highly recommend Ruby Hall.' },
  ]},
  'mock_8': { avg: 4.5, total: 278, dist: [5,4,3,2,1], pct: [58,26,10,4,2], reviews: [
    { name: 'Suresh P.', date: 'Feb 2025', stars: 5, text: 'Sahyadri\'s cancer care unit is outstanding. The oncology team gave my father the best possible treatment with full emotional support.' },
    { name: 'Meena R.', date: 'Jan 2025', stars: 4, text: 'Very professional staff and well-maintained hospital. Neurology department is excellent. Billing was transparent with no hidden charges.' },
    { name: 'Vikas D.', date: 'Dec 2024', stars: 5, text: 'Got bone marrow transplant done here. The BMT unit is state-of-the-art. The care and follow-up from the team throughout was remarkable.' },
  ]},
  'mock_9': { avg: 4.3, total: 195, dist: [5,4,3,2,1], pct: [48,30,14,5,3], reviews: [
    { name: 'Kavita N.', date: 'Jan 2025', stars: 4, text: 'Good orthopedic services. My knee surgery went smoothly. Physiotherapy post-surgery was well-structured. Would recommend for joint issues.' },
    { name: 'Arun T.', date: 'Dec 2024', stars: 5, text: 'Jehangir has been my family\'s go-to hospital for decades. The legacy of trust continues. ICU care during my father\'s emergency was exceptional.' },
    { name: 'Pooja L.', date: 'Nov 2024', stars: 4, text: 'Gynecology department is well-equipped. Doctors are knowledgeable and caring. The hospital could work on reducing OPD waiting times.' },
  ]},
  'mock_10': { avg: 4.8, total: 401, dist: [5,4,3,2,1], pct: [74,18,5,2,1], reviews: [
    { name: 'Deepa M.', date: 'Feb 2025', stars: 5, text: 'Best hospital in Pune for cardiac care. My husband\'s bypass surgery was performed flawlessly. The ICU nurses were incredible — caring and professional.' },
    { name: 'Sanjay K.', date: 'Jan 2025', stars: 5, text: 'Liver transplant done successfully here. The multi-disciplinary team coordination was seamless. Dr. Nagral and team gave us our life back. Forever grateful.' },
    { name: 'Ritu B.', date: 'Dec 2024', stars: 4, text: 'Paediatrics ward is excellent. Doctors are very patient with children. Hospital is clean and spacious. Slightly expensive but worth every rupee.' },
  ]},
  'mock_1': { avg: 4.7, total: 1240, dist: [5,4,3,2,1], pct: [68,20,8,3,1], reviews: [
    { name: 'Nisha G.', date: 'Feb 2025', stars: 5, text: 'Apollo Delhi is a world-class facility. The neurology team handled my father\'s stroke with incredible speed and expertise. He made a full recovery.' },
    { name: 'Karan J.', date: 'Jan 2025', stars: 5, text: 'Outstanding oncology department. Transparent about treatment options, costs, and prognosis. Felt supported throughout the entire cancer treatment journey.' },
    { name: 'Shalini V.', date: 'Dec 2024', stars: 4, text: 'Very professional and organized. International patients wing is excellent. Slightly long wait at OPD but the quality of specialists makes it worth it.' },
  ]},
  'mock_2': { avg: 4.5, total: 890, dist: [5,4,3,2,1], pct: [57,25,11,5,2], reviews: [
    { name: 'Amit S.', date: 'Jan 2025', stars: 5, text: 'Robotic knee surgery at Fortis was a game-changer. Recovery was much faster than expected. The orthopedic team is simply the best in the country.' },
    { name: 'Ravi P.', date: 'Dec 2024', stars: 4, text: 'Great transplant team. My cousin\'s kidney transplant was handled with care and precision. Post-op support and follow-up care has been consistent.' },
    { name: 'Leena H.', date: 'Nov 2024', stars: 4, text: 'Fortis Gurugram is well-equipped and modern. Staff is courteous. Pharmacy and lab services within the campus are very convenient.' },
  ]},
  'mock_3': { avg: 4.2, total: 2100, dist: [5,4,3,2,1], pct: [45,28,16,7,4], reviews: [
    { name: 'Rohan D.', date: 'Feb 2025', stars: 5, text: 'AIIMS remains unmatched for expertise. Despite being crowded, the quality of doctors is unparalleled. Got a rare diagnosis here after years of struggle.' },
    { name: 'Geeta R.', date: 'Jan 2025', stars: 4, text: 'As a public hospital, AIIMS delivers exceptional medical care at minimal cost. Waiting can be challenging but the treatment outcome is outstanding.' },
    { name: 'Manoj T.', date: 'Dec 2024', stars: 3, text: 'Good medical team but the OPD system is very crowded. It took half the day to get a consultation. If you have patience, the care is worth it.' },
  ]},
  'mock_4': { avg: 4.6, total: 760, dist: [5,4,3,2,1], pct: [63,22,10,3,2], reviews: [
    { name: 'Smita C.', date: 'Feb 2025', stars: 5, text: 'Max Saket\'s paediatric cardiac team saved my son\'s life. They are genuinely compassionate and technically brilliant. Forever indebted to them.' },
    { name: 'Vikram N.', date: 'Jan 2025', stars: 5, text: 'Cancer care at Max is top-tier. The multidisciplinary approach, personalized treatment plan, and emotional support made a tough journey manageable.' },
    { name: 'Anita R.', date: 'Nov 2024', stars: 4, text: 'Good hospital with excellent infrastructure. The nurses are very helpful. Billing clarity and insurance desk could be a bit more efficient.' },
  ]},
  'mock_5': { avg: 4.7, total: 1050, dist: [5,4,3,2,1], pct: [66,21,8,3,2], reviews: [
    { name: 'Prakash K.', date: 'Feb 2025', stars: 5, text: 'Medanta\'s heart institute is phenomenal. My bypass surgery went perfectly. The cardiologists are world-trained and the ICU care was 24/7 attentive.' },
    { name: 'Sunita B.', date: 'Jan 2025', stars: 5, text: 'Liver transplant team at Medanta is extraordinary. Everything from pre-op evaluation to post-discharge follow-up was handled with great professionalism.' },
    { name: 'Harish M.', date: 'Dec 2024', stars: 4, text: 'Superb facilities and talented doctors. The hospital campus is huge and very well-organized. Room service and food quality is also commendable.' },
  ]},
};

function starsHtml(n, size='') {
  const full = Math.floor(n); const half = n % 1 >= 0.5;
  let h = '';
  for (let i=0;i<5;i++) {
    if (i < full) h += '<i class="fas fa-star"></i>';
    else if (i === full && half) h += '<i class="fas fa-star-half-alt"></i>';
    else h += '<i class="far fa-star"></i>';
  }
  return `<span class="stars" style="${size?'font-size:'+size:''}">${h}</span>`;
}

const GANGA_RAM_REVIEWS = { avg: 4.6, total: 874, dist: [5,4,3,2,1], pct: [61,23,10,4,2], reviews: [
    { name: 'Aarav M.', date: 'Feb 2025', stars: 5, text: 'Sir Ganga Ram is truly world-class. My father had a complex cardiac procedure and the team was exceptional — knowledgeable, compassionate, and thorough throughout.' },
    { name: 'Sunita K.', date: 'Jan 2025', stars: 5, text: 'The neurology department here is outstanding. Got a diagnosis after visiting multiple hospitals with no result. The doctors really listen and explain everything clearly.' },
    { name: 'Ramesh B.', date: 'Dec 2024', stars: 4, text: 'Very good hospital with experienced specialists. Gastroenterology unit handled my treatment with care. OPD can get busy but the clinical quality is top-notch.' },
]};

function isGangaRam(name) {
  if (!name) return false;
  const n = name.toLowerCase().replace(/[^a-z ]/g, '');
  return /gang[ar]+\s*ram/.test(n);
}

function reviewsHtml(hid, hname) {
  let rd = MOCK_REVIEWS[hid];
  if (!rd && isGangaRam(hname)) rd = GANGA_RAM_REVIEWS;
  if (!rd) return '';
  const bars = rd.dist.map((star, i) => `
    <div class="rating-bar-row">
      <span>${star}★</span>
      <div class="rating-bar-bg"><div class="rating-bar-fill" style="width:${rd.pct[i]}%"></div></div>
      <span>${rd.pct[i]}%</span>
    </div>`).join('');
  const items = rd.reviews.map(r => `
    <div class="review-item">
      <div class="review-top">
        <div class="review-avatar">${r.name.charAt(0)}</div>
        <div>
          <div class="review-name">${r.name}</div>
          <div class="review-stars">${'★'.repeat(r.stars)}${'☆'.repeat(5-r.stars)}</div>
        </div>
        <div class="review-date">${r.date}</div>
      </div>
      <div class="review-text">${r.text}</div>
    </div>`).join('');
  return `
    <div class="reviews-section">
      <div class="reviews-summary">
        <div>
          <div class="rating-big">${rd.avg}</div>
          <div>${starsHtml(rd.avg)}</div>
          <div class="rating-meta">${rd.total.toLocaleString()} reviews</div>
        </div>
        <div class="rating-bar-wrap">${bars}</div>
      </div>
      <button class="btn-toggle-reviews" data-hid="${hid}"><i class="fas fa-chevron-down"></i> Show reviews</button>
      <div class="reviews-list" id="rev-${hid}">${items}</div>
    </div>`;
}

function renderHospCards(list) {
  const grid = document.getElementById('p-hosp-grid');
  const filtered = list
    .filter(h => !(h.hospitalName || h.name || '').toLowerCase().includes('sunflower'))
    .filter(h => !(h.hospitalName || h.name || '').toLowerCase().includes('mjm'))
    .sort((a, b) => {
      const aCity = (h => (h.hospitalName || h.name || '').toLowerCase().includes('city'))(a);
      const bCity = (h => (h.hospitalName || h.name || '').toLowerCase().includes('city'))(b);
      return aCity - bCity;
    });
  if (!filtered.length) { grid.innerHTML = '<div class="card" style="text-align:center"><p>No verified hospitals found.</p></div>'; return; }
  grid.innerHTML = '';

  filtered.forEach(h => {
    const card = document.createElement('div');
    card.className = 'hosp-card';
    card.style.cssText = 'flex-direction:column;';

    // Doctor preview pills (up to 3) — unique per hospital
    const docs = getDoctorsForHospital(h.id, h.hospitalName || h.name || '');
    const docPills = docs.length
      ? docs.slice(0, 3).map((d, di) =>
          `<div style="display:inline-flex;align-items:center;gap:6px;background:#eff6ff;border-radius:20px;padding:3px 4px 3px 4px;border:1px solid #bfdbfe;margin-bottom:2px">
            <span style="width:22px;height:22px;background:var(--primary);color:#fff;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:.65rem;font-weight:700;flex-shrink:0">${d.name.charAt(0)}</span>
            <span style="font-size:.75rem;font-weight:600;color:var(--primary)">${d.name} · ${d.spec}</span>
            <button data-hospid="${h.id}" data-hospname="${(h.hospitalName||h.name||'').replace(/"/g,'')}" data-dridx="${di}" class="hc-viewdrprofile" style="background:var(--primary);color:#fff;border:none;border-radius:12px;padding:2px 9px;font-size:.7rem;font-weight:700;cursor:pointer;white-space:nowrap;line-height:1.6">View Profile</button>
          </div>`
        ).join('') + (docs.length > 3 ? `<span style="background:#f1f5f9;color:var(--gray);border-radius:20px;padding:3px 10px;font-size:.75rem;font-weight:600">+${docs.length - 3} more</span>` : '')
      : '<span style="font-size:.78rem;color:var(--gray);font-style:italic">No doctors listed yet</span>';

    card.innerHTML = `
      <div style="display:flex;gap:18px;align-items:flex-start;width:100%">
        <div class="hosp-card-avatar" style="flex-shrink:0">${(h.hospitalName || 'H').charAt(0)}</div>
        <div class="hosp-card-body" style="flex:1;min-width:0">
          <div class="hosp-hdr">
            <strong style="font-size:1.05rem">${h.hospitalName || h.name || 'Hospital'}</strong>
            <span class="verified-badge"><i class="fas fa-check-circle"></i> Verified</span>
          </div>

          <!-- All hospital details -->
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:6px;margin-bottom:10px">
            <span class="info-row" style="margin:0"><i class="fas fa-map-marker-alt"></i><span>${h.address || 'N/A'}</span></span>
            <span class="info-row" style="margin:0"><i class="fas fa-stethoscope"></i><span>${h.specialties || 'N/A'}</span></span>
            <span class="info-row" style="margin:0"><i class="fas fa-clock"></i><span>${h.hours || 'N/A'}</span></span>
            ${h.contact ? `<span class="info-row" style="margin:0"><i class="fas fa-phone"></i><span>${h.contact}</span></span>` : ''}
            ${h.email ? `<span class="info-row" style="margin:0"><i class="fas fa-envelope"></i><span>${h.email}</span></span>` : ''}
          </div>

          ${h.description ? `<p style="color:var(--gray);font-size:.83rem;margin-bottom:10px;line-height:1.5">${h.description}</p>` : ''}

          <!-- Doctors preview -->
          <div style="background:#f8fafc;border-radius:10px;padding:10px 14px;margin-bottom:12px;border:1px solid var(--gray-light)">
            <div style="font-size:.75rem;font-weight:700;color:var(--gray);text-transform:uppercase;letter-spacing:.5px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center">
              <span><i class="fas fa-user-md" style="color:var(--primary)"></i> Our Doctors</span>
              <span style="font-weight:400;color:var(--primary);font-size:.73rem;cursor:pointer;text-decoration:underline" class="hc-viewdetails-link">View All</span>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px">${docPills}</div>
          </div>

          ${reviewsHtml(h.id, h.hospitalName || h.name || '')}

          <div class="hosp-card-actions">
            <button class="btn btn-primary btn-sm hc-book"><i class="fas fa-calendar-plus"></i> Book</button>
            <button class="btn btn-secondary btn-sm hc-viewdetails"><i class="fas fa-info-circle"></i> View Details</button>
            <button class="btn btn-outline btn-sm hc-query"><i class="fas fa-comment"></i> Query</button>
            ${h.contact ? `<a href="tel:${h.contact}" class="btn btn-outline btn-sm"><i class="fas fa-phone"></i> Call</a>` : ''}
            <button class="btn btn-outline btn-sm hc-location"><i class="fas fa-map-marker-alt"></i> Location</button>
          </div>
        </div>
      </div>`;

    grid.appendChild(card);
    card.querySelector('.hc-book').addEventListener('click', () => { document.getElementById('book-hosp').value = h.id; switchTab('patient', 'p-booking'); });
    card.querySelector('.hc-viewdetails').addEventListener('click', () => openHospitalDetail(h));
    card.querySelector('.hc-viewdetails-link').addEventListener('click', () => openHospitalDetail(h));
    card.querySelector('.hc-query').addEventListener('click', () => { switchTab('patient', 'p-queries'); setTimeout(() => openChat(h.id, h.hospitalName || h.name), 400); });
    card.querySelector('.hc-location').addEventListener('click', () => openMapModal(h.hospitalName || h.name, h.address || '', h.city || ''));
    // View Profile buttons on doctor pills
    card.querySelectorAll('.hc-viewdrprofile').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.dridx);
        const hospDocs = getDoctorsForHospital(h.id, h.hospitalName || h.name || '');
        if (hospDocs[idx]) openDrProfileModal(hospDocs[idx], h);
      });
    });
    const toggleBtn = card.querySelector('.btn-toggle-reviews');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        const list = document.getElementById(`rev-${h.id}`);
        const isOpen = list.classList.toggle('open');
        toggleBtn.innerHTML = isOpen
          ? '<i class="fas fa-chevron-up"></i> Hide reviews'
          : '<i class="fas fa-chevron-down"></i> Show reviews';
      });
    }
  });
}

document.getElementById('p-search').addEventListener('input', function() {
  const t = this.value.toLowerCase();
  renderHospCards(allHospitals.filter(h =>
    (h.hospitalName || '').toLowerCase().includes(t) ||
    (h.address || '').toLowerCase().includes(t) ||
    (h.specialties || '').toLowerCase().includes(t)
  ));
});

function fillHospSelect() {
  const sel = document.getElementById('book-hosp');
  const cur = sel.value;
  sel.innerHTML = '<option value="">-- Select Hospital --</option>';
  allHospitals.forEach(h => { const o = document.createElement('option'); o.value = h.id; o.textContent = h.hospitalName || h.name; sel.appendChild(o); });
  if (cur) sel.value = cur;
}

/* PATIENT: BOOKING */
document.getElementById('btn-my-appts').addEventListener('click', async () => {
  const panel = document.getElementById('my-appts-panel');
  panel.classList.toggle('hidden');
  if (!panel.classList.contains('hidden')) loadMyAppts();
});

async function loadMyAppts() {
  const el = document.getElementById('my-appts-list');
  el.innerHTML = '<p style="color:var(--gray)">Loading...</p>';
  try {
    const raw = await getDocs(collection(db, 'appointments'));
    const snap = sortDesc(raw.docs.filter(d => d.data().patientId === CU.uid));
    if (!snap.length) { el.innerHTML = '<p style="color:var(--gray)">No appointments yet.</p>'; return; }
    el.innerHTML = '';
    snap.forEach(d => {
      const a = d.data();
      const div = document.createElement('div'); div.className = 'appt-item';
      const sc = a.status === 'confirmed' ? 'confirmed' : a.status === 'rejected' ? 'rejected' : a.status === 'completed' ? 'verified' : 'pending';
      div.innerHTML = `
        <div><strong>${a.hospitalName || 'Hospital'}</strong>
        <div style="color:var(--gray);font-size:.85rem">${a.purpose} · ${a.date || ''} at ${a.timeSlot || ''}</div>
        ${a.notes ? `<div style="color:var(--gray);font-size:.82rem">${a.notes}</div>` : ''}</div>
        <span class="status ${sc}">${a.status || 'pending'}</span>`;
      el.appendChild(div);
    });
  } catch (e) { el.innerHTML = '<p style="color:var(--danger)">Error loading.</p>'; }
}

document.getElementById('btn-confirm-book').addEventListener('click', async () => {
  const hid = document.getElementById('book-hosp').value;
  const purp = document.getElementById('book-purpose').value;
  const note = document.getElementById('book-notes').value.trim();
  if (!hid) { toast('Please select a hospital', 'error'); return; }
  if (!selSlot) { toast('Please select a time slot', 'error'); return; }
  const hosp = allHospitals.find(h => h.id === hid);
  spin(true);

  const resetForm = () => {
    document.getElementById('book-notes').value = '';
    selSlot = null;
    document.querySelectorAll('#p-time-slots .time-slot').forEach(s => s.classList.remove('selected'));
  };

  // Mock hospital — simulate locally, no Firestore
  if (isMockHospital(hid)) {
    setTimeout(() => {
      spin(false);
      toast('Appointment booked! The hospital will confirm shortly 🎉', 'success');
      resetForm();
    }, 600);
    return;
  }

  // Real hospital — write to Firestore
  try {
    await addDoc(collection(db, 'appointments'), {
      hospitalId: hid,
      hospitalName: hosp?.hospitalName || hosp?.name || 'Hospital',
      patientId: CU.uid,
      patientName: UD.name || 'Patient',
      patientEmail: CU.email,
      purpose: purp, notes: note,
      date: selDate.toLocaleDateString(),
      timeSlot: selSlot,
      status: 'pending',
      createdAt: serverTimestamp()
    });
    toast('Appointment booked! The hospital will confirm shortly 🎉', 'success');
    resetForm();
  } catch (err) { toast('Error booking. Try again.', 'error'); console.error(err); }
  spin(false);
});

/* PATIENT: MEDICINE ORDERS */
function seedMockOrders() {
  // Only seed once per session
  if (sessionStorage.getItem('mock_orders_seeded')) return;
  sessionStorage.setItem('mock_orders_seeded', '1');
  const preloaded = [
    {
      medicines: 'Paracetamol 500mg × 10, Cetirizine 10mg × 5',
      hospitalName: 'Apollo Pharmacy',
      address: 'B-12, Sector 18, Noida - 201301',
      payment: 'upi',
      status: 'delivered',
      createdAt: Date.now() - 7 * 24 * 60 * 60 * 1000
    },
    {
      medicines: 'Amoxicillin 500mg × 15, Pantoprazole 40mg × 7',
      hospitalName: 'MedPlus Pharmacy',
      address: '42, Connaught Place, New Delhi - 110001',
      payment: 'online',
      status: 'delivered',
      createdAt: Date.now() - 3 * 24 * 60 * 60 * 1000
    },
    {
      medicines: 'Vitamin D3 60K × 4, Calcium Carbonate 500mg × 10',
      hospitalName: '1mg Pharmacy',
      address: 'C-5, Lajpat Nagar II, New Delhi - 110024',
      payment: 'cod',
      status: 'placed',
      createdAt: Date.now() - 1 * 24 * 60 * 60 * 1000
    }
  ];
  // Merge with any existing orders (don't overwrite real new ones)
  const existing = JSON.parse(sessionStorage.getItem('mock_med_orders') || '[]');
  sessionStorage.setItem('mock_med_orders', JSON.stringify([...existing, ...preloaded]));
}

function renderOrderCard(o) {
  const statusColor = o.status === 'delivered' ? 'var(--success)' : o.status === 'cancelled' ? 'var(--danger)' : 'var(--warning)';
  const statusLabel = o.status === 'delivered' ? '✅ Delivered' : o.status === 'cancelled' ? '❌ Cancelled' : '🚚 On the way';
  const payLabel = (o.payment === 'online' || o.payment === 'upi') ? '💳 Paid Online' : '💵 Cash on Delivery';
  const card = document.createElement('div');
  card.className = 'order-card';
  card.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:8px">
      <div>
        <div style="font-weight:700;font-size:.95rem">💊 ${(o.medicines||'Medicine Order').substring(0,50)}${(o.medicines?.length||0)>50?'…':''}</div>
        <div style="color:var(--gray);font-size:.82rem;margin-top:4px">🏪 ${o.hospitalName || 'Pharmacy'}</div>
        <div style="color:var(--gray);font-size:.82rem">📍 ${(o.address||'').substring(0,45)}${(o.address?.length||0)>45?'…':''}</div>
        <div style="color:var(--gray);font-size:.82rem">${payLabel}</div>
      </div>
      <span style="background:${statusColor}20;color:${statusColor};padding:4px 12px;border-radius:20px;font-size:.8rem;font-weight:600;white-space:nowrap">${statusLabel}</span>
    </div>`;
  return card;
}

async function loadMedOrders() {
  const el = document.getElementById('med-orders-list');
  if (!el) return;
  el.innerHTML = '<p style="color:var(--gray);text-align:center;padding:16px">Loading...</p>';

  const emptyHTML = '<div style="text-align:center;padding:28px;color:var(--gray)"><i class="fas fa-box-open" style="font-size:2rem;opacity:.3;display:block;margin-bottom:10px"></i>No orders yet.</div>';

  // Always merge: sessionStorage (mock) + Firestore (real)
  const localOrders = JSON.parse(sessionStorage.getItem('mock_med_orders') || '[]');

  let firestoreOrders = [];
  try {
    const raw = await getDocs(collection(db, 'medicine_orders'));
    firestoreOrders = raw.docs
      .filter(d => d.data().patientId === CU.uid)
      .map(d => ({ ...d.data(), _src: 'firestore' }))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
  } catch(e) { /* Firestore unavailable — show local only */ }

  // Combine: local mock orders first (newest), then real orders
  const allOrders = [
    ...localOrders.map(o => ({ ...o, _src: 'local' })),
    ...firestoreOrders
  ];

  if (!allOrders.length) { el.innerHTML = emptyHTML; return; }
  el.innerHTML = '';
  allOrders.forEach(o => el.appendChild(renderOrderCard(o)));
}

document.getElementById('btn-refresh-orders')?.addEventListener('click', loadMedOrders);

/* =====================================================================
   PATIENT: MY APPOINTMENTS — Full page with status tabs
   ===================================================================== */

const DEMO_MY_APPTS = [
  { id:'ma1', hospitalName:'Apollo Hospitals', purpose:'General Consultation', date:'2025-01-14', timeSlot:'10:00 AM', notes:'Fever and cough for 5 days', status:'completed' },
  { id:'ma2', hospitalName:'Fortis Memorial Research Institute', purpose:'Orthopaedic Check-up', date:'2025-02-03', timeSlot:'11:30 AM', notes:'Knee pain follow-up', status:'completed' },
  { id:'ma3', hospitalName:'AIIMS New Delhi', purpose:'Neurology Consultation', date:'2025-02-20', timeSlot:'09:00 AM', notes:'Persistent headaches', status:'completed' },
  { id:'ma4', hospitalName:'Max Super Speciality Hospital', purpose:'Cardiology Review', date:'2025-03-10', timeSlot:'02:00 PM', notes:'Routine ECG follow-up', status:'confirmed' },
  { id:'ma5', hospitalName:'Ruby Hall Clinic', purpose:'Dermatology', date:'2025-03-18', timeSlot:'10:30 AM', notes:'Skin allergy check', status:'confirmed' },
  { id:'ma6', hospitalName:'Medanta – The Medicity', purpose:'Gastroenterology', date:'2025-03-25', timeSlot:'12:00 PM', notes:'Acidity and bloating since 4 weeks', status:'pending' },
  { id:'ma7', hospitalName:'Jehangir Hospital', purpose:'Ophthalmology', date:'2025-04-01', timeSlot:'09:30 AM', notes:'Eye check-up', status:'pending' },
  { id:'ma8', hospitalName:'Deenanath Mangeshkar Hospital', purpose:'Paediatrics', date:'2025-02-15', timeSlot:'11:00 AM', notes:'Child vaccination', status:'rejected' },
];

let myApptFilter = 'all';

async function loadMyApptsFull() {
  const el = document.getElementById('p-appts-list');
  if (!el) return;
  el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--gray)"><i class="fas fa-spinner fa-spin" style="font-size:1.8rem;opacity:.4;display:block;margin-bottom:12px"></i>Loading…</div>';

  let appts = [...DEMO_MY_APPTS];
  try {
    const raw = await getDocs(collection(db, 'appointments'));
    raw.docs.filter(d => d.data().patientId === CU?.uid).forEach(d => {
      appts.push({ id: d.id, ...d.data(), _real: true });
    });
  } catch(e) { /* show demo only */ }

  // Filter
  const filtered = myApptFilter === 'all' ? appts : appts.filter(a => a.status === myApptFilter);

  if (!filtered.length) {
    el.innerHTML = `<div style="text-align:center;padding:56px 20px;color:var(--gray)">
      <i class="fas fa-calendar-times" style="font-size:2.5rem;opacity:.25;display:block;margin-bottom:14px"></i>
      <strong>No appointments found</strong>
      <p style="font-size:.85rem;margin-top:6px">Try a different filter or book a new appointment</p>
      <button class="btn btn-primary btn-sm" style="margin-top:16px" onclick="switchTab('patient','p-booking')"><i class="fas fa-calendar-plus"></i> Book Appointment</button>
    </div>`;
    return;
  }

  // Sort: newest date first
  filtered.sort((a,b) => {
    const da = new Date(a.date || 0), db2 = new Date(b.date || 0);
    return db2 - da;
  });

  el.innerHTML = '';

  // Group by status for "all" view
  const groups = myApptFilter === 'all'
    ? [
        { label: '⏳ Pending', filter: 'pending',   color: 'var(--warning)',   bg: '#fff7ed', border: '#fde68a' },
        { label: '✅ Confirmed', filter: 'confirmed', color: 'var(--success)',   bg: '#f0fdf4', border: '#bbf7d0' },
        { label: '🏁 Past',     filter: 'completed', color: 'var(--primary)',   bg: '#eff6ff', border: '#bfdbfe' },
        { label: '❌ Cancelled', filter: 'rejected',  color: 'var(--danger)',    bg: '#fef2f2', border: '#fca5a5' },
      ]
    : [{ label: '', filter: myApptFilter, color: '', bg: '', border: '' }];

  groups.forEach(g => {
    const groupItems = filtered.filter(a => a.status === g.filter || myApptFilter !== 'all');
    if (!groupItems.length) return;

    if (myApptFilter === 'all') {
      const hdr = document.createElement('div');
      hdr.style.cssText = `display:flex;align-items:center;gap:10px;margin:18px 0 10px;`;
      hdr.innerHTML = `<span style="font-weight:700;font-size:1rem;color:${g.color}">${g.label}</span>
        <span style="background:${g.color}20;color:${g.color};padding:2px 10px;border-radius:20px;font-size:.78rem;font-weight:700">${groupItems.length}</span>
        <div style="flex:1;height:1.5px;background:${g.border}"></div>`;
      el.appendChild(hdr);
    }

    groupItems.forEach(a => {
      const statusMeta = {
        pending:   { icon:'fa-clock',           color:'var(--warning)', bg:'#fff7ed', label:'Pending Confirmation' },
        confirmed: { icon:'fa-check-circle',     color:'var(--success)', bg:'#f0fdf4', label:'Confirmed' },
        completed: { icon:'fa-flag-checkered',   color:'var(--primary)', bg:'#eff6ff', label:'Completed' },
        rejected:  { icon:'fa-times-circle',     color:'var(--danger)',  bg:'#fef2f2', label:'Cancelled' },
      }[a.status] || { icon:'fa-question', color:'var(--gray)', bg:'#f8fafc', label: a.status };

      const card = document.createElement('div');
      card.style.cssText = `background:#fff;border-radius:14px;padding:18px 20px;box-shadow:0 2px 10px rgba(0,0,0,.06);margin-bottom:12px;border-left:4px solid ${statusMeta.color};`;
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px">
          <div style="flex:1;min-width:180px">
            <div style="font-weight:700;font-size:1rem;color:var(--dark);margin-bottom:6px">
              <i class="fas fa-hospital" style="color:var(--primary);margin-right:6px;font-size:.85rem"></i>${a.hospitalName || 'Hospital'}
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:8px">
              <span style="color:var(--gray);font-size:.84rem"><i class="fas fa-stethoscope" style="margin-right:4px;color:var(--primary)"></i>${a.purpose || 'Consultation'}</span>
              <span style="color:var(--gray);font-size:.84rem"><i class="fas fa-calendar" style="margin-right:4px;color:var(--primary)"></i>${a.date || 'N/A'}</span>
              <span style="color:var(--gray);font-size:.84rem"><i class="fas fa-clock" style="margin-right:4px;color:var(--primary)"></i>${a.timeSlot || 'N/A'}</span>
            </div>
            ${a.notes ? `<div style="background:#f8fafc;border-radius:8px;padding:8px 12px;font-size:.82rem;color:var(--gray);border-left:3px solid var(--gray-light)">📝 ${a.notes}</div>` : ''}
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;flex-shrink:0">
            <span style="background:${statusMeta.bg};color:${statusMeta.color};padding:5px 14px;border-radius:20px;font-size:.8rem;font-weight:700;white-space:nowrap;display:flex;align-items:center;gap:5px">
              <i class="fas ${statusMeta.icon}"></i>${statusMeta.label}
            </span>
            ${a.status === 'pending' ? `<button class="btn btn-outline btn-sm" style="font-size:.78rem;padding:5px 12px" onclick="switchTab('patient','p-queries')"><i class="fas fa-comment"></i> Query Hospital</button>` : ''}
            ${a.status === 'confirmed' ? `<button class="btn btn-secondary btn-sm appt-video-join" style="font-size:.78rem;padding:5px 12px"><i class="fas fa-video"></i> Join Video Call</button>` : ''}
            ${a.status === 'confirmed' ? `<button class="btn btn-outline btn-sm" style="font-size:.78rem;padding:5px 12px" onclick="switchTab('patient','p-queries')"><i class="fas fa-comment"></i> Chat with Hospital</button>` : ''}
          </div>
        </div>`;
      if (a.status === 'confirmed') {
        card.querySelector('.appt-video-join')?.addEventListener('click', () => {
          openVideoCall({ portal: 'patient', peerName: a.hospitalName || 'Doctor', purpose: a.purpose, date: a.date, time: a.timeSlot });
        });
      }
      el.appendChild(card);
    });
  });
}

// Filter tab buttons
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.appt-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      myApptFilter = btn.dataset.filter;
      document.querySelectorAll('.appt-filter-btn').forEach(b => {
        b.style.background = b === btn ? 'var(--primary)' : 'none';
        b.style.color = b === btn ? '#fff' : 'var(--gray)';
      });
      loadMyApptsFull();
    });
  });

  document.getElementById('btn-refresh-myappts')?.addEventListener('click', loadMyApptsFull);
});


/* CALENDAR */
/* =====================================================================
   HOSPITAL AVAILABILITY CALENDAR
   ===================================================================== */

// All available time slots per day
const ALL_TIME_SLOTS = ['8:00 AM','9:00 AM','10:00 AM','11:00 AM','12:00 PM','1:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM','6:00 PM'];

// Hospital schedule: which days are open and which slots are available/booked
// 0=Sun,1=Mon,...,6=Sat
const HOSP_SCHEDULE = {
  0: null, // Sunday closed
  1: { open: true, slots: ['9:00 AM','10:00 AM','11:00 AM','12:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM'] },
  2: { open: true, slots: ['8:00 AM','9:00 AM','10:00 AM','11:00 AM','12:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM','6:00 PM'] },
  3: { open: true, slots: ['9:00 AM','10:00 AM','11:00 AM','12:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM'] },
  4: { open: true, slots: ['8:00 AM','9:00 AM','10:00 AM','11:00 AM','12:00 PM','1:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM','6:00 PM'] },
  5: { open: true, slots: ['9:00 AM','10:00 AM','11:00 AM','12:00 PM','2:00 PM','3:00 PM','4:00 PM'] },
  6: { open: true, slots: ['9:00 AM','10:00 AM','11:00 AM','12:00 PM'] }, // Saturday half-day
};

// Pre-booked slots: key = "YYYY-MM-DD", value = array of booked time strings
const HOSP_BOOKED = (() => {
  const today = new Date();
  const y = today.getFullYear(), m = today.getMonth();
  const fmt = (yr, mo, d) => `${yr}-${String(mo+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  return {
    [fmt(y,m,today.getDate())]:       ['9:00 AM','10:00 AM','11:00 AM','2:00 PM'],
    [fmt(y,m,today.getDate()+1)]:     ['9:00 AM','10:00 AM','11:00 AM','12:00 PM','2:00 PM','3:00 PM'],
    [fmt(y,m,today.getDate()+2)]:     ['9:00 AM'],
    [fmt(y,m,today.getDate()+3)]:     ['9:00 AM','10:00 AM','11:00 AM','12:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM'],
    [fmt(y,m,today.getDate()+5)]:     ['10:00 AM','11:00 AM','2:00 PM','3:00 PM'],
    [fmt(y,m,today.getDate()+7)]:     ['9:00 AM','10:00 AM'],
    [fmt(y,m,today.getDate()+8)]:     ['9:00 AM','10:00 AM','11:00 AM','12:00 PM','1:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM','6:00 PM'],
  };
})();

// Blocked dates (e.g. holidays)
const HOSP_BLOCKED = (() => {
  const today = new Date();
  const y = today.getFullYear(), m = today.getMonth();
  const fmt = (yr, mo, d) => `${yr}-${String(mo+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  return new Set([
    fmt(y, m, today.getDate()+4),  // holiday
    fmt(y, m, today.getDate()+11), // holiday
  ]);
})();

function getDateKey(yr, mo, d) {
  return `${yr}-${String(mo+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}

function getDayStatus(yr, mo, d) {
  const dateKey = getDateKey(yr, mo, d);
  const dayOfWeek = new Date(yr, mo, d).getDay();
  const schedule = HOSP_SCHEDULE[dayOfWeek];
  if (!schedule || HOSP_BLOCKED.has(dateKey)) return 'closed';
  const totalSlots = schedule.slots.length;
  const booked = (HOSP_BOOKED[dateKey] || []).length;
  if (booked >= totalSlots) return 'full';
  if (booked >= Math.ceil(totalSlots * 0.5)) return 'partial';
  return 'available';
}

// ── Hospital availability calendar ──
let hCalDate = new Date();
let hSelDate = null;

function renderHospCal() {
  const grid = document.getElementById('h-cal-grid');
  const mnth = document.getElementById('h-cal-month');
  if (!grid || !mnth) return;
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const yr = hCalDate.getFullYear(), mo = hCalDate.getMonth();
  mnth.textContent = `${MONTHS[mo]} ${yr}`;
  const firstDay = new Date(yr, mo, 1).getDay();
  const days = new Date(yr, mo + 1, 0).getDate();
  const today = new Date();
  grid.innerHTML = '';

  // Day headers
  ['Su','Mo','Tu','We','Th','Fr','Sa'].forEach(d => {
    const el = document.createElement('div');
    el.textContent = d;
    el.style.cssText = 'font-weight:700;color:var(--gray);text-align:center;font-size:.72rem;padding:4px 0;';
    grid.appendChild(el);
  });

  // Empty leading cells
  for (let i = 0; i < firstDay; i++) {
    const e = document.createElement('div'); e.className = 'cal-day empty'; grid.appendChild(e);
  }

  // Day cells
  for (let d = 1; d <= days; d++) {
    const el = document.createElement('div');
    el.className = 'cal-day';
    el.textContent = d;
    const isToday = (d === today.getDate() && mo === today.getMonth() && yr === today.getFullYear());
    const isPast = new Date(yr, mo, d) < new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const status = getDayStatus(yr, mo, d);
    const dateKey = getDateKey(yr, mo, d);
    const isSelected = hSelDate && hSelDate === dateKey;

    if (isSelected) {
      el.style.cssText = 'background:var(--primary);color:#fff;border-radius:8px;cursor:pointer;position:relative;font-weight:700;';
    } else if (isPast) {
      el.style.cssText = 'color:#cbd5e1;cursor:default;border-radius:8px;font-size:.82rem;';
    } else if (isToday) {
      el.style.cssText = 'background:var(--primary);color:#fff;border-radius:8px;cursor:pointer;font-weight:700;box-shadow:0 2px 8px rgba(37,99,235,.4);';
    } else if (status === 'available') {
      el.style.cssText = 'background:#dcfce7;color:#166534;border-radius:8px;cursor:pointer;font-weight:600;border:1px solid #86efac;';
    } else if (status === 'partial') {
      el.style.cssText = 'background:#fef9c3;color:#854d0e;border-radius:8px;cursor:pointer;font-weight:600;border:1px solid #fde047;';
    } else if (status === 'full') {
      el.style.cssText = 'background:#fee2e2;color:#991b1b;border-radius:8px;cursor:pointer;font-weight:600;border:1px solid #fca5a5;';
    } else {
      el.style.cssText = 'background:#f1f5f9;color:#94a3b8;border-radius:8px;cursor:not-allowed;font-size:.82rem;';
    }

    if (!isPast && status !== 'closed') {
      el.style.cursor = 'pointer';
      el.addEventListener('click', () => {
        hSelDate = dateKey;
        renderHospCal();
        renderHospSlots(yr, mo, d);
      });
    }

    grid.appendChild(el);
  }
}

function renderHospSlots(yr, mo, d) {
  const el = document.getElementById('h-time-slots');
  const dateLabel = document.getElementById('h-slots-date');
  const summary = document.getElementById('h-slots-summary');
  if (!el) return;

  const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const dayOfWeek = new Date(yr, mo, d).getDay();
  const dateKey = getDateKey(yr, mo, d);
  const schedule = HOSP_SCHEDULE[dayOfWeek];
  const booked = HOSP_BOOKED[dateKey] || [];

  if (dateLabel) dateLabel.textContent = `${DAYS[dayOfWeek]}, ${d} ${MONTHS_SHORT[mo]} ${yr}`;

  el.innerHTML = '';

  if (!schedule || HOSP_BLOCKED.has(dateKey)) {
    el.innerHTML = '<div style="color:var(--gray);font-size:.85rem;padding:8px 0;width:100%"><i class="fas fa-moon" style="margin-right:6px"></i>Hospital closed on this day</div>';
    if (summary) summary.style.display = 'none';
    return;
  }

  const slots = schedule.slots;
  let availCount = 0;

  slots.forEach(s => {
    const isBooked = booked.includes(s);
    if (!isBooked) availCount++;
    const chip = document.createElement('div');
    chip.style.cssText = `
      padding:8px 12px;border-radius:20px;font-size:.82rem;font-weight:600;
      display:inline-flex;align-items:center;gap:6px;
      ${isBooked
        ? 'background:#fee2e2;color:#991b1b;cursor:not-allowed;border:1.5px solid #fca5a5;'
        : 'background:#dcfce7;color:#166534;cursor:pointer;border:1.5px solid #86efac;transition:all .15s;'}
    `;
    chip.innerHTML = `<i class="fas fa-${isBooked ? 'times-circle' : 'check-circle'}" style="font-size:.75rem"></i>${s}`;
    if (!isBooked) {
      chip.addEventListener('mouseenter', () => { chip.style.background = '#16a34a'; chip.style.color = '#fff'; chip.style.borderColor = '#16a34a'; });
      chip.addEventListener('mouseleave', () => { chip.style.background = '#dcfce7'; chip.style.color = '#166534'; chip.style.borderColor = '#86efac'; });
      chip.addEventListener('click', () => {
        el.querySelectorAll('div[data-sel]').forEach(x => {
          x.removeAttribute('data-sel');
          x.style.background = '#dcfce7'; x.style.color = '#166534'; x.style.borderColor = '#86efac';
        });
        chip.setAttribute('data-sel', '1');
        chip.style.background = 'var(--primary)'; chip.style.color = '#fff'; chip.style.borderColor = 'var(--primary)';
        selSlot = s;
      });
    }
    el.appendChild(chip);
  });

  if (summary) {
    const total = slots.length;
    const pct = Math.round((booked.length / total) * 100);
    summary.style.display = 'block';
    summary.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <span><strong style="color:var(--success)">${availCount}</strong> available &nbsp;·&nbsp; <strong style="color:var(--danger)">${booked.length}</strong> booked</span>
        <span style="font-weight:600;color:${pct >= 80 ? 'var(--danger)' : pct >= 50 ? 'var(--warning)' : 'var(--success)'}">${pct}% full</span>
      </div>
      <div style="background:var(--gray-light);border-radius:20px;height:6px;overflow:hidden">
        <div style="height:100%;width:${pct}%;background:${pct >= 80 ? 'var(--danger)' : pct >= 50 ? 'var(--warning)' : 'var(--success)'};border-radius:20px;transition:width .4s"></div>
      </div>`;
  }
}

// ── Patient-side calendar (kept simple) ──
function renderCal(gridId, monthId, slotsId) {
  const grid = document.getElementById(gridId);
  const mnth = document.getElementById(monthId);
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  mnth.textContent = `${MONTHS[selDate.getMonth()]} ${selDate.getFullYear()}`;
  const yr = selDate.getFullYear(), mo = selDate.getMonth();
  const firstDay = new Date(yr, mo, 1).getDay();
  const days = new Date(yr, mo + 1, 0).getDate();
  const today = new Date();
  grid.innerHTML = '';
  ['Su','Mo','Tu','We','Th','Fr','Sa'].forEach(d => {
    const el = document.createElement('div'); el.textContent = d;
    el.style.cssText = 'font-weight:600;color:var(--gray);text-align:center;font-size:.78rem'; grid.appendChild(el);
  });
  for (let i = 0; i < firstDay; i++) { const e = document.createElement('div'); e.className = 'cal-day empty'; grid.appendChild(e); }
  for (let d = 1; d <= days; d++) {
    const el = document.createElement('div'); el.className = 'cal-day'; el.textContent = d;
    const isToday = (d === today.getDate() && mo === today.getMonth() && yr === today.getFullYear());
    if (isToday) el.classList.add('today');
    el.addEventListener('click', () => {
      grid.querySelectorAll('.cal-day').forEach(c => c.classList.remove('selected'));
      el.classList.add('selected'); selDate = new Date(yr, mo, d); renderSlots(slotsId);
    });
    grid.appendChild(el);
  }
  renderSlots(slotsId);
}
function renderSlots(slotsId) {
  const el = document.getElementById(slotsId); el.innerHTML = '';
  ['9:00 AM','10:00 AM','11:00 AM','12:00 PM','2:00 PM','3:00 PM','4:00 PM','5:00 PM'].forEach(s => {
    const d = document.createElement('div'); d.className = 'time-slot'; d.textContent = s;
    d.addEventListener('click', () => { el.querySelectorAll('.time-slot').forEach(x => x.classList.remove('selected')); d.classList.add('selected'); selSlot = s; });
    el.appendChild(d);
  });
}

document.getElementById('h-cal-prev').addEventListener('click', () => { hCalDate.setMonth(hCalDate.getMonth() - 1); renderHospCal(); });
document.getElementById('h-cal-next').addEventListener('click', () => { hCalDate.setMonth(hCalDate.getMonth() + 1); renderHospCal(); });
document.getElementById('p-cal-prev').addEventListener('click', () => { selDate.setMonth(selDate.getMonth() - 1); renderCal('p-cal-grid','p-cal-month','p-time-slots'); });
document.getElementById('p-cal-next').addEventListener('click', () => { selDate.setMonth(selDate.getMonth() + 1); renderCal('p-cal-grid','p-cal-month','p-time-slots'); });

/* PATIENT: CHAT */
async function loadChatList() {
  if (!allHospitals.length) await loadHospitals();
  const el = document.getElementById('p-chat-list'); el.innerHTML = '';
  const list = allHospitals
    .filter(h => !(h.hospitalName || h.name || '').toLowerCase().includes('sunflower'))
    .filter(h => !(h.hospitalName || h.name || '').toLowerCase().includes('mjm'))
    .sort((a, b) => {
      const aCity = (a.hospitalName || a.name || '').toLowerCase().includes('city');
      const bCity = (b.hospitalName || b.name || '').toLowerCase().includes('city');
      return aCity - bCity;
    });
  if (!list.length) { el.innerHTML = '<p style="padding:14px;color:var(--gray)">No hospitals available.</p>'; return; }
  list.forEach(h => {
    const item = document.createElement('div'); item.className = 'chat-item'; item.dataset.hid = h.id;
    item.innerHTML = `<div class="avatar" style="background:var(--primary)">${(h.hospitalName || 'H').charAt(0)}</div><div><strong style="font-size:.9rem">${h.hospitalName || h.name}</strong><div style="font-size:.78rem;color:var(--gray)">${h.specialties || 'Tap to message'}</div></div>`;
    item.addEventListener('click', () => openChat(h.id, h.hospitalName || h.name));
    el.appendChild(item);
  });
}

const MOCK_REPLIES = [
  "Thank you for reaching out! Our team will get back to you shortly.",
  "Hello! Please visit our OPD between 9AM–5PM or call us to book an appointment.",
  "We have specialists available for your concern. Would you like to book a consultation?",
  "For emergencies please call our helpline directly. For general queries, our team usually responds within a few hours.",
  "Thank you for your query. We recommend scheduling an in-person consultation for a proper diagnosis.",
  "Our doctors are available 24/7 for emergency care. For routine checkups, please book via the Book tab.",
];

// Pre-populated mock conversations per hospital (shown when first opening a chat)
const MOCK_CONVERSATIONS = {
  'mock_7': [ // Ruby Hall Clinic
    { role: 'hospital', text: '👋 Hello! Welcome to Ruby Hall Clinic. How can we assist you today?', time: '9:02 AM' },
    { role: 'patient', text: 'Hi, I would like to know about your cardiology department and appointment availability.', time: '9:05 AM' },
    { role: 'hospital', text: 'Our Cardiology department is one of the best in Pune with a team of 12 senior cardiologists. Appointments are available Monday–Saturday, 10AM–4PM. Would you like to book one?', time: '9:06 AM' },
    { role: 'patient', text: 'Yes please. Do I need any prior tests before the consultation?', time: '9:08 AM' },
    { role: 'hospital', text: 'For a first consultation, please bring any previous ECG, echo reports, or blood test results if available. Otherwise, our team will guide you after the initial assessment. Shall I book a slot for you?', time: '9:09 AM' },
  ],
  'mock_8': [ // Sahyadri
    { role: 'hospital', text: '👋 Welcome to Sahyadri Super Speciality Hospital! How may we help you?', time: '10:15 AM' },
    { role: 'patient', text: 'I need information about bone marrow transplant procedures at your hospital.', time: '10:18 AM' },
    { role: 'hospital', text: 'Sahyadri has a dedicated BMT unit with state-of-the-art isolation wards and an experienced haematology team. We perform both autologous and allogeneic transplants.', time: '10:19 AM' },
    { role: 'patient', text: 'What documents would I need to initiate the process?', time: '10:21 AM' },
    { role: 'hospital', text: 'Please bring: recent CBC reports, bone marrow biopsy (if done), HLA typing report of patient & donor, and a referral letter. Our BMT coordinator can guide you further. Would you like us to schedule an initial consultation?', time: '10:22 AM' },
  ],
  'mock_9': [ // Jehangir Hospital
    { role: 'hospital', text: '👋 Hello! Thank you for contacting Jehangir Hospital. How can we help you today?', time: '11:00 AM' },
    { role: 'patient', text: 'I have a knee pain issue and want to see an orthopedic specialist.', time: '11:03 AM' },
    { role: 'hospital', text: 'We have excellent orthopedic surgeons specializing in knee and joint care. Outpatient consultations are available daily from 9AM–6PM.', time: '11:04 AM' },
    { role: 'patient', text: 'Is there any waiting time? I would like to visit this week.', time: '11:06 AM' },
    { role: 'hospital', text: 'Walk-ins are welcome, but to minimize waiting we recommend booking an appointment. Slots are available Wednesday and Friday this week. Shall I reserve one for you?', time: '11:07 AM' },
  ],
  'mock_10': [ // Deenanath Mangeshkar
    { role: 'hospital', text: '👋 Welcome to Deenanath Mangeshkar Hospital! We are happy to assist you.', time: '2:30 PM' },
    { role: 'patient', text: 'Hello, my father needs a liver transplant evaluation. What is the procedure?', time: '2:33 PM' },
    { role: 'hospital', text: 'Our Liver Transplant Program is fully equipped with a dedicated multi-disciplinary team. The evaluation involves hepatology consult, imaging, liver function tests, and a surgical assessment.', time: '2:34 PM' },
    { role: 'patient', text: 'How long does the evaluation take and what are the costs involved?', time: '2:36 PM' },
    { role: 'hospital', text: 'The pre-transplant evaluation typically takes 3–5 days. Our patient services team will provide a detailed cost estimate after the initial consult. Would you like to schedule an appointment with our hepatology team?', time: '2:37 PM' },
  ],
  'mock_1': [ // Apollo
    { role: 'hospital', text: '👋 Hello! Welcome to Apollo Hospitals. How may I assist you today?', time: '3:00 PM' },
    { role: 'patient', text: 'I need to know about neurological treatment for epilepsy management.', time: '3:02 PM' },
    { role: 'hospital', text: 'Apollo has a dedicated Neurosciences Centre with experienced neurologists and epileptologists. We offer video EEG monitoring, ketogenic diet therapy, and if required, epilepsy surgery evaluations.', time: '3:03 PM' },
    { role: 'patient', text: 'Is the neurology OPD available on weekends?', time: '3:05 PM' },
    { role: 'hospital', text: 'Yes! Our Neurology OPD is available Monday to Saturday, 8AM–6PM. Emergency neurology services are available 24/7. Would you like me to schedule a consultation?', time: '3:06 PM' },
  ],
  'mock_2': [ // Fortis
    { role: 'hospital', text: '👋 Welcome to Fortis Memorial Research Institute! How can we help you?', time: '4:10 PM' },
    { role: 'patient', text: 'I am looking for a knee replacement surgery. What are the success rates and recovery time?', time: '4:13 PM' },
    { role: 'hospital', text: 'Our orthopedic team has performed over 5,000 successful knee replacements with a 98% patient satisfaction rate. Recovery typically takes 6–8 weeks with physiotherapy.', time: '4:14 PM' },
    { role: 'patient', text: 'Do you offer robotic-assisted knee surgery?', time: '4:16 PM' },
    { role: 'hospital', text: 'Yes! Fortis is equipped with the MAKO Robotic Arm system for precise, minimally invasive knee replacements. It results in faster recovery and better outcomes. Shall we arrange a consultation with our joint replacement specialist?', time: '4:17 PM' },
  ],
  'mock_3': [ // AIIMS
    { role: 'hospital', text: '👋 Hello! This is AIIMS New Delhi patient helpdesk. How can we help you?', time: '9:30 AM' },
    { role: 'patient', text: 'I need to register as a new patient for a general medicine OPD.', time: '9:34 AM' },
    { role: 'hospital', text: 'New OPD registrations are done at the Registration Counter, Gate No. 1, Monday to Saturday, 8AM–12PM. Online registration is also available via the AIIMS website.', time: '9:35 AM' },
    { role: 'patient', text: 'What documents should I carry?', time: '9:37 AM' },
    { role: 'hospital', text: 'Please carry a valid government ID (Aadhaar/Voter ID), previous medical records if any, and your referral letter if you have one. Registration fees are nominal. Is there anything else you would like to know?', time: '9:38 AM' },
  ],
  'mock_4': [ // Max
    { role: 'hospital', text: '👋 Hello! Welcome to Max Super Speciality Hospital. How may we assist?', time: '11:45 AM' },
    { role: 'patient', text: 'My child has been diagnosed with a congenital heart defect. I need to know about your pediatric cardiology services.', time: '11:49 AM' },
    { role: 'hospital', text: 'We deeply empathize with your concern. Max has one of the best Paediatric Cardiac Care units in North India, with experienced paediatric cardiologists and cardiac surgeons.', time: '11:50 AM' },
    { role: 'patient', text: 'Does your hospital handle complex surgical cases like VSD repair?', time: '11:52 AM' },
    { role: 'hospital', text: 'Yes, our team regularly performs complex procedures including VSD, ASD closures, TOF repairs, and neonatal cardiac surgeries with excellent outcomes. Would you like to schedule an urgent consultation?', time: '11:53 AM' },
  ],
  'gangaram': [ // Sir Ganga Ram Hospital (matched by name)
    { role: 'hospital', text: '👋 Hello! Welcome to Sir Ganga Ram Hospital. How can we assist you today?', time: '10:05 AM' },
    { role: 'patient', text: 'Hi, I would like to know more about your Gastroenterology department. I have been having persistent acidity and bloating for about a month.', time: '10:08 AM' },
    { role: 'hospital', text: 'Hello Priya! Our Gastroenterology department is one of the finest in Delhi, with senior consultants specialising in digestive diseases, endoscopy, and hepatology. Persistent acidity lasting a month definitely needs evaluation.', time: '10:10 AM' },
    { role: 'patient', text: 'What would the consultation involve? And are there slots available this week?', time: '10:13 AM' },
    { role: 'hospital', text: 'The initial consultation involves a detailed history, examination, and possibly an upper endoscopy if needed. Slots are available Wednesday and Friday, 10AM–1PM. Would you like us to book one for you?', time: '10:15 AM' },
  ],
  'mock_5': [ // Medanta
    { role: 'hospital', text: '👋 Welcome to Medanta – The Medicity! How can we assist you today?', time: '1:00 PM' },
    { role: 'patient', text: 'I am interested in the heart bypass surgery. Can you tell me about the procedure and recovery?', time: '1:04 PM' },
    { role: 'hospital', text: 'Medanta\'s Heart Institute is one of Asia\'s finest, performing over 4,000 cardiac surgeries annually. Bypass surgery (CABG) at Medanta takes 4–6 hours and recovery is typically 4–6 weeks.', time: '1:05 PM' },
    { role: 'patient', text: 'What is the average waiting time to get a surgery date?', time: '1:07 PM' },
    { role: 'hospital', text: 'Once all evaluations are complete, surgery can typically be scheduled within 1–2 weeks for elective cases. Emergency cases are prioritized immediately. Shall we arrange an evaluation appointment with our cardiac surgery team?', time: '1:08 PM' },
  ],
};

function isMockHospital(hid) { return String(hid).startsWith('mock_') || String(hid).startsWith('ph_'); }

function openChat(hid, hname) {
  chatHospId = hid;
  document.querySelectorAll('#p-chat-list .chat-item').forEach(i => i.classList.remove('active'));
  const activeItem = document.querySelector(`#p-chat-list .chat-item[data-hid="${hid}"]`);
  if (activeItem) activeItem.classList.add('active');
  document.getElementById('p-chat-hdr').innerHTML = `<div class="avatar" style="background:var(--primary)">${hname.charAt(0)}</div><div><strong>${hname}</strong><div style="font-size:.82rem;color:var(--gray)">${isMockHospital(hid) ? 'Verified Hospital · Demo' : 'Verified Hospital'}</div></div>`;
  document.getElementById('p-chat-input').disabled = false;
  document.getElementById('btn-send-msg').disabled = false;
  const msgs = document.getElementById('p-chat-msgs');
  msgs.innerHTML = '';

  const treatAsMock = isMockHospital(hid) || isGangaRam(hname);
  const mockKey = isGangaRam(hname) ? 'gangaram' : hid;

  if (treatAsMock) {
    // Mock/named hospital — show pre-populated + session chat
    if (chatUnsub) { chatUnsub(); chatUnsub = null; }
    const key = `chat_${CU.uid}_${hid}`;
    const stored = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (stored) {
      // Already chatted — show full history
      stored.forEach(m => appendMsg(msgs, m.text, m.role === 'patient', m.time));
    } else {
      // First open — show pre-populated mock conversation
      const preMsgs = MOCK_CONVERSATIONS[mockKey] || [
        { role: 'hospital', text: '👋 Hello! Welcome. How can we help you today?', time: '9:00 AM' }
      ];
      preMsgs.forEach(m => appendMsg(msgs, m.text, m.role === 'patient', m.time));
      sessionStorage.setItem(key, JSON.stringify(preMsgs));
    }
    msgs.scrollTop = msgs.scrollHeight;
  } else {
    // Real hospital — Firestore real-time
    if (chatUnsub) chatUnsub();
    const chatId = [CU.uid, hid].sort().join('_');
    chatUnsub = onSnapshot(collection(db, 'chats', chatId, 'messages'), snap => {
      const sorted = sortAsc(snap.docs);
      msgs.innerHTML = '';
      sorted.forEach(d => {
        const m = d.data();
        appendMsg(msgs, m.text, m.senderId === CU.uid, m.createdAt?.toDate?.().toLocaleTimeString() || 'Just now');
      });
      msgs.scrollTop = msgs.scrollHeight;
    });
  }
}

function appendMsg(container, text, isSent, time) {
  const div = document.createElement('div');
  div.className = `msg ${isSent ? 'sent' : 'recv'}`;
  div.innerHTML = `<div>${text}</div><div class="msg-time">${time || new Date().toLocaleTimeString()}</div>`;
  container.appendChild(div);
}

async function sendMsg() {
  const input = document.getElementById('p-chat-input');
  const text = input.value.trim();
  if (!text || !chatHospId) return;
  input.value = '';
  const msgs = document.getElementById('p-chat-msgs');
  const now = new Date().toLocaleTimeString();

  if (isMockHospital(chatHospId)) {
    // Append patient message locally
    appendMsg(msgs, text, true, now);
    msgs.scrollTop = msgs.scrollHeight;
    // Save to sessionStorage
    const key = `chat_${CU.uid}_${chatHospId}`;
    const stored = JSON.parse(sessionStorage.getItem(key) || '[]');
    stored.push({ text, role: 'patient', time: now });
    // Simulate hospital reply after 1.2s
    input.disabled = true;
    setTimeout(() => {
      const reply = MOCK_REPLIES[Math.floor(Math.random() * MOCK_REPLIES.length)];
      const replyTime = new Date().toLocaleTimeString();
      appendMsg(msgs, reply, false, replyTime);
      msgs.scrollTop = msgs.scrollHeight;
      stored.push({ text: reply, role: 'hospital', time: replyTime });
      sessionStorage.setItem(key, JSON.stringify(stored));
      input.disabled = false;
      input.focus();
    }, 1200);
  } else {
    // Real hospital — write to Firestore
    input.disabled = true;
    const chatId = [CU.uid, chatHospId].sort().join('_');
    try {
      await addDoc(collection(db, 'chats', chatId, 'messages'), {
        text, senderId: CU.uid, senderName: UD.name || 'Patient',
        senderRole: 'patient', createdAt: serverTimestamp()
      });
    } catch (e) { toast('Error sending message', 'error'); console.error(e); }
    input.disabled = false; input.focus();
  }
}
document.getElementById('btn-send-msg').addEventListener('click', sendMsg);
document.getElementById('p-chat-input').addEventListener('keypress', e => { if (e.key === 'Enter') sendMsg(); });

/* PATIENT: PROFILE */
function prefillPatProfile() {
  if (!UD) return;
  document.getElementById('pp-name').value = UD.name || '';
  document.getElementById('pp-email').value = CU.email || '';
  document.getElementById('pp-phone').value = UD.phone || '';
  document.getElementById('pp-dob').value = UD.dob || '';
  document.getElementById('pp-blood').value = UD.blood || 'O+';
  document.getElementById('pp-addr').value = UD.address || '';
}
document.getElementById('form-pprofile').addEventListener('submit', async e => {
  e.preventDefault(); spin(true);
  try {
    const u = { name: document.getElementById('pp-name').value.trim(), phone: document.getElementById('pp-phone').value.trim(), dob: document.getElementById('pp-dob').value, blood: document.getElementById('pp-blood').value, address: document.getElementById('pp-addr').value.trim() };
    await updateDoc(doc(db, 'users', CU.uid), u);
    UD = { ...UD, ...u }; updateHeader(); toast('Profile saved ✅', 'success');
  } catch (err) { toast('Error saving', 'error'); }
  spin(false);
});

/* =====================================================================
   MEDICINE BOOKING — orders go to selected hospital
   ===================================================================== */
let medStep = 'idle', medPayment = null, medHospId = null, medHospName = null, medMedicines = null;

/* ── Mock pharmacy data (GPS-based nearest selection) ── */
const MOCK_PHARMACIES = [
  { id: 'ph_1', name: 'MedPlus Pharmacy',        lat: 28.6328, lng: 77.2197, area: 'Connaught Place, Delhi' },
  { id: 'ph_2', name: 'Apollo Pharmacy',          lat: 28.5355, lng: 77.3910, area: 'Sector 18, Noida' },
  { id: 'ph_3', name: 'Wellness Forever',         lat: 28.4595, lng: 77.0266, area: 'DLF Phase 2, Gurugram' },
  { id: 'ph_4', name: '1mg Pharmacy',             lat: 28.5672, lng: 77.2100, area: 'Lajpat Nagar, Delhi' },
  { id: 'ph_5', name: 'Netmeds Store',            lat: 18.5195, lng: 73.8553, area: 'Koregaon Park, Pune' },
  { id: 'ph_6', name: 'Guardian Pharmacy',        lat: 18.5074, lng: 73.8077, area: 'Kothrud, Pune' },
  { id: 'ph_7', name: 'Frank Ross Pharmacy',      lat: 18.5089, lng: 73.8259, area: 'Shivajinagar, Pune' },
  { id: 'ph_8', name: 'Sastasundar Pharmacy',     lat: 28.5274, lng: 77.2167, area: 'Saket, Delhi' },
];

function getDistancePh(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2-lat1)*Math.PI/180, dLng = (lng2-lng1)*Math.PI/180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLng/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

function findNearestPharmacy(userLat, userLng) {
  let nearest = null, minDist = Infinity;
  MOCK_PHARMACIES.forEach(ph => {
    const d = getDistancePh(userLat, userLng, ph.lat, ph.lng);
    if (d < minDist) { minDist = d; nearest = ph; }
  });
  return { pharmacy: nearest, distKm: minDist };
}

function medAddBot(html) {
  const area = document.getElementById('med-msgs');
  setTimeout(() => { area.innerHTML += `<div class="med-bubble">${html}</div><div class="med-meta">MedBot · just now</div>`; area.scrollTop = area.scrollHeight; }, 300);
}
function medAddUser(text) {
  const area = document.getElementById('med-msgs');
  area.innerHTML += `<div class="med-bubble user">${text}</div><div class="med-meta user">You · just now</div>`;
  area.scrollTop = area.scrollHeight;
}
function medReset() {
  document.getElementById('med-msgs').innerHTML = '<div class="med-bubble">👋 Click <strong>+</strong> to upload a prescription, or type medicine names directly.</div><div class="med-meta">MedBot · just now</div>';
  medStep = 'idle'; medPayment = null; medHospId = null; medHospName = null; medMedicines = null;
  const area = document.getElementById('med-msgs');
  if (area._payHandler)  { area.removeEventListener('click', area._payHandler);  area._payHandler = null; }
  if (area._addrHandler) { area.removeEventListener('click', area._addrHandler); area._addrHandler = null; }
}

/* After medicine entered — auto-detect nearest pharmacy via GPS */
function medFindNearestPharmacy(rxHTML) {
  medAddBot('📍 Detecting your location to find nearest pharmacy...');
  if (!navigator.geolocation) {
    medPickFallbackPharmacy(rxHTML); return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude: lat, longitude: lng } = pos.coords;
      const { pharmacy, distKm } = findNearestPharmacy(lat, lng);
      const eta = Math.max(20, Math.round(distKm / 20 * 60));
      medHospId   = pharmacy.id;
      medHospName = pharmacy.name;
      const distLabel = distKm < 1 ? `${Math.round(distKm*1000)}m` : `${distKm.toFixed(1)} km`;
      medAddBot(`${rxHTML}
        <div style="margin-top:10px;background:#f0fdf4;border:1.5px solid #86efac;border-radius:14px;padding:12px 14px">
          <div style="font-weight:700;color:#166534;margin-bottom:4px">📍 Nearest Pharmacy Found!</div>
          <div style="font-size:.92rem;color:#14532d"><strong>${pharmacy.name}</strong></div>
          <div style="font-size:.82rem;color:#4ade80;margin-top:2px">📌 ${pharmacy.area}</div>
          <div style="display:flex;gap:12px;margin-top:8px;font-size:.8rem;color:#166534">
            <span>📏 ${distLabel} away</span>
            <span>⏱ ~${eta} min delivery</span>
            <span>✅ Open Now</span>
          </div>
        </div>`);
      setTimeout(() => {
        medStep = 'payment';
        medAddBot(`<p style="font-weight:500;margin-bottom:6px">Choose payment method:</p>
          <div class="pay-btns"><button class="pay-btn" id="pay-online">💳 Card</button><button class="pay-btn" id="pay-upi">📱 UPI</button><button class="pay-btn" id="pay-cod">💵 Cash on Delivery</button></div>`);
        setTimeout(attachPayListeners, 100);
      }, 400);
    },
    () => { medPickFallbackPharmacy(rxHTML); },
    { timeout: 8000, enableHighAccuracy: true }
  );
}

/* Fallback if GPS denied — pick first pharmacy */
function medPickFallbackPharmacy(rxHTML) {
  const pharmacy = MOCK_PHARMACIES[0];
  medHospId   = pharmacy.id;
  medHospName = pharmacy.name;
  medAddBot(`${rxHTML}
    <div style="margin-top:10px;background:#fffbeb;border:1.5px solid #fcd34d;border-radius:14px;padding:12px 14px">
      <div style="font-weight:700;color:#92400e;margin-bottom:4px">🏪 Pharmacy Assigned</div>
      <div style="font-size:.92rem;color:#78350f"><strong>${pharmacy.name}</strong></div>
      <div style="font-size:.82rem;color:#92400e;margin-top:2px">📌 ${pharmacy.area}</div>
      <div style="font-size:.78rem;color:#b45309;margin-top:6px">⚠️ Enable location for nearest pharmacy</div>
    </div>`);
  setTimeout(() => {
    medStep = 'payment';
    medAddBot(`<p style="font-weight:500;margin-bottom:6px">Choose payment method:</p>
      <div class="pay-btns"><button class="pay-btn" id="pay-online">💳 Card</button><button class="pay-btn" id="pay-upi">📱 UPI</button><button class="pay-btn" id="pay-cod">💵 Cash on Delivery</button></div>`);
    setTimeout(attachPayListeners, 100);
  }, 400);
}

function medHandleUpload(file, src) {
  if (!file) return;
  if (medStep !== 'idle') { medAddBot('Please reset the current order first.'); return; }
  medAddUser(`📎 Uploaded from ${src}: ${file.name}`);
  medMedicines = file.name;
  medStep = 'locating';
  medAddBot('🔍 Scanning prescription...');
  const rxHTML = `<div class="rx-preview"><div class="rx-icon">📋</div><div><strong>✅ Scanned</strong><br><small>Amoxicillin 500mg · Paracetamol 650mg · Vitamin D3</small></div></div>`;
  setTimeout(() => medFindNearestPharmacy(rxHTML), 900);
}

function medHandleText(text) {
  if (medStep !== 'idle') { medAddUser(text); medAddBot('Reset order first to start a new one.'); return; }
  medAddUser(text); medMedicines = text;
  medStep = 'locating';
  medAddBot(`📝 Processing: <em>${text}</em>`);
  const rxHTML = `<div class="rx-preview"><div class="rx-icon">📝</div><div><strong>✅ Noted</strong><br><small>${text.substring(0,40)}${text.length>40?'…':''}</small></div></div>`;
  setTimeout(() => medFindNearestPharmacy(rxHTML), 700);
}

function attachPayListeners() {
  const area = document.getElementById('med-msgs');
  if (area._payHandler) area.removeEventListener('click', area._payHandler);
  area._payHandler = function(e) {
    const btn = e.target.closest('#pay-online, #pay-upi, #pay-cod');
    if (!btn) return;
    if (medStep !== 'payment') return;
    area.removeEventListener('click', area._payHandler);
    selectPay(btn.id === 'pay-online' ? 'online' : btn.id === 'pay-upi' ? 'upi' : 'cod');
  };
  area.addEventListener('click', area._payHandler);
}

function selectPay(method) {
  medPayment = method;
  medAddUser(method === 'online' ? '💳 Online payment' : method === 'upi' ? '📱 UPI payment' : '💵 Cash on Delivery');
  medStep = 'address';

  if (method === 'online' || method === 'upi') {
    // Open payment gateway modal first
    openPaymentModal(method);
  } else {
    // COD — go straight to address
    medAddBot(`✅ Cash on delivery selected.<br>Enter your delivery address:`);
    showAddressStep();
  }
}

function showAddressStep() {
  const area = document.getElementById('med-msgs');
  // Inject DOM directly so button exists before we attach the listener
  const bubble = document.createElement('div');
  bubble.className = 'med-bubble';
  bubble.innerHTML = '<div class="addr-area"><textarea id="med-addr" class="addr-field" rows="3" placeholder="House no, street, city, pincode..."></textarea><button class="addr-submit" id="med-addr-btn">\u2705 Place Order</button></div>';
  area.appendChild(bubble);
  const meta = document.createElement('div');
  meta.className = 'med-meta';
  meta.textContent = 'MedBot \u00b7 just now';
  area.appendChild(meta);
  area.scrollTop = area.scrollHeight;
  if (area._addrHandler) area.removeEventListener('click', area._addrHandler);
  area._addrHandler = function(e) {
    const btn = e.target.closest('#med-addr-btn');
    if (!btn) return;
    if (medStep !== 'address') return;
    const addr = document.getElementById('med-addr')?.value.trim();
    if (!addr) { toast('Enter delivery address', 'error'); return; }
    area.removeEventListener('click', area._addrHandler);
    placeOrder(addr);
  };
  area.addEventListener('click', area._addrHandler);
}

/* ── Payment Gateway Modal ── */
function openPaymentModal(method) {
  const modal = document.getElementById('pay-gateway-modal');
  document.getElementById('pgw-amount').textContent = '₹349.00';
  document.getElementById('pgw-method-card').style.display = method === 'online' ? 'block' : 'none';
  document.getElementById('pgw-method-upi').style.display  = method === 'upi'    ? 'block' : 'none';
  // Reset fields
  ['pgw-card-num','pgw-card-name','pgw-card-exp','pgw-card-cvv','pgw-upi-id'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  document.getElementById('pgw-error').style.display = 'none';
  modal.style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

window.closePayGateway = function() {
  document.getElementById('pay-gateway-modal').style.display = 'none';
  document.body.style.overflow = '';
  // If user closes without paying, go back to payment step
  if (medStep === 'address') { medStep = 'payment'; }
};

window.submitPayment = function() {
  const errEl = document.getElementById('pgw-error');
  errEl.style.display = 'none';

  if (medPayment === 'online') {
    const num  = document.getElementById('pgw-card-num').value.replace(/\s/g,'');
    const name = document.getElementById('pgw-card-name').value.trim();
    const exp  = document.getElementById('pgw-card-exp').value.trim();
    const cvv  = document.getElementById('pgw-card-cvv').value.trim();
    if (num.length < 16 || !name || !exp || cvv.length < 3) {
      errEl.textContent = 'Please fill all card details correctly.';
      errEl.style.display = 'block'; return;
    }
  } else {
    const upi = document.getElementById('pgw-upi-id').value.trim();
    if (!upi.includes('@')) {
      errEl.textContent = 'Enter a valid UPI ID (e.g. name@upi).';
      errEl.style.display = 'block'; return;
    }
  }

  // Simulate processing
  const btn = document.getElementById('pgw-pay-btn');
  btn.disabled = true; btn.textContent = '⏳ Processing…';
  setTimeout(() => {
    btn.disabled = false; btn.textContent = 'Pay ₹349';
    document.getElementById('pay-gateway-modal').style.display = 'none';
    document.body.style.overflow = '';
    toast('✅ Payment successful!', 'success');
    medAddBot('✅ <strong>Payment of ₹349 confirmed!</strong><br>Enter your delivery address:');
    showAddressStep();
  }, 1800);
};

// Card number formatting
document.addEventListener('input', function(e) {
  if (e.target.id === 'pgw-card-num') {
    let v = e.target.value.replace(/\D/g,'').substring(0,16);
    e.target.value = v.replace(/(.{4})/g,'$1 ').trim();
  }
  if (e.target.id === 'pgw-card-exp') {
    let v = e.target.value.replace(/\D/g,'').substring(0,4);
    if (v.length > 2) v = v.substring(0,2) + '/' + v.substring(2);
    e.target.value = v;
  }
});

// UPI app button selection
document.addEventListener('click', function(e) {
  const app = e.target.closest('.pgw-upi-app');
  if (!app) return;
  // Deselect all
  document.querySelectorAll('.pgw-upi-app').forEach(a => {
    a.style.borderColor = '#e2e8f0';
    a.style.background = '#fff';
    a.style.color = '#374151';
  });
  // Highlight selected
  app.style.borderColor = '#0b3b5c';
  app.style.background = '#e0f2fe';
  app.style.color = '#0b3b5c';
  // Set UPI ID placeholder so user knows the suffix
  const suffix = app.dataset.suffix || '@upi';
  const input = document.getElementById('pgw-upi-id');
  if (input) {
    // Keep whatever the user typed before @ and append the app suffix
    const existing = input.value.trim();
    const base = existing.includes('@') ? existing.split('@')[0] : existing;
    input.value = base ? base + suffix : '';
    input.placeholder = 'yourname' + suffix;
    input.focus();
  }
});

async function placeOrder(address) {
  if (medStep !== 'address') return;
  medAddUser(`📍 ${address}`);
  medStep = 'placing';
  spin(true);

  const successMsg = `🎉 <strong>Order Placed!</strong><br><br>🏪 Pharmacy: <strong>${medHospName}</strong><br>📦 Delivering to: <span style="background:#eaf3fc;padding:3px 10px;border-radius:10px">${address}</span><br>💰 Payment: ${medPayment === 'online' || medPayment === 'upi' ? 'Paid Online ✅' : 'Cash on Delivery'}<br>🚚 Estimated delivery: 20–45 min.<br><br>🙏 Thank you!`;

  // Mock pharmacy — simulate locally + save to sessionStorage for order history
  if (isMockHospital(medHospId)) {
    setTimeout(() => {
      spin(false);
      medAddBot(successMsg);
      medStep = 'done';
      // Save to sessionStorage so order history shows it
      const orders = JSON.parse(sessionStorage.getItem('mock_med_orders') || '[]');
      orders.unshift({ medicines: medMedicines, hospitalName: medHospName, address, payment: medPayment, status: 'placed', createdAt: Date.now() });
      sessionStorage.setItem('mock_med_orders', JSON.stringify(orders));
      loadMedOrders();
    }, 800);
    return;
  }

  // Real hospital — write to Firestore
  try {
    await addDoc(collection(db, 'medicine_orders'), {
      patientId: CU.uid,
      patientName: UD?.name || 'Patient',
      patientEmail: CU?.email || '',
      hospitalId: medHospId,
      hospitalName: medHospName,
      medicines: medMedicines || 'See prescription',
      address,
      payment: medPayment,
      status: 'placed',
      createdAt: serverTimestamp()
    });
    medAddBot(successMsg);
    medStep = 'done';
  } catch (e) {
    console.error('Order error:', e);
    toast('Error placing order. Please try again.', 'error');
    medStep = 'address';
  }
  spin(false);
}

/* Med menu */
document.getElementById('med-plus').addEventListener('click', e => { e.stopPropagation(); document.getElementById('med-menu').classList.toggle('open'); });
document.addEventListener('click', () => document.getElementById('med-menu').classList.remove('open'));
document.getElementById('med-camera').addEventListener('click', () => { document.getElementById('med-menu').classList.remove('open'); document.getElementById('inp-camera').click(); });
document.getElementById('med-photos').addEventListener('click', () => { document.getElementById('med-menu').classList.remove('open'); document.getElementById('inp-photos').click(); });
document.getElementById('med-files').addEventListener('click', () => { document.getElementById('med-menu').classList.remove('open'); document.getElementById('inp-files').click(); });
document.getElementById('inp-camera').addEventListener('change', function() { if (this.files[0]) medHandleUpload(this.files[0], 'camera'); this.value = ''; });
document.getElementById('inp-photos').addEventListener('change', function() { if (this.files[0]) medHandleUpload(this.files[0], 'photos'); this.value = ''; });
document.getElementById('inp-files').addEventListener('change', function() { if (this.files[0]) medHandleUpload(this.files[0], 'files'); this.value = ''; });
document.getElementById('med-send').addEventListener('click', () => { const t = document.getElementById('med-text').value.trim(); if (t) { medHandleText(t); document.getElementById('med-text').value = ''; } });
document.getElementById('med-text').addEventListener('keypress', e => { if (e.key === 'Enter') document.getElementById('med-send').click(); });
document.getElementById('btn-med-reset').addEventListener('click', medReset);

/* ═══════════════════════════════════════════════════════════════
   HOSPITAL VERIFICATION — submit → automatic pre-checks → admin review
   (replaces the old demo auto-approve)
═══════════════════════════════════════════════════════════════ */
function _vEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _vFmt(iso) { if (!iso) return '—'; const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); }
function vStatusOf(u) { return (u && u.verificationStatus) || (u && u.verified ? 'verified' : 'not_submitted'); }
function _vIsLive(u) {
  if (!u || !u.verified) return false;
  if (u.verificationStatus === 'suspended') return false;
  if (u.validUntil && new Date(u.validUntil) < new Date()) return false;
  return true;
}
window._vIsLive = _vIsLive;

const _V_BADGE = {
  not_submitted: ['#475569', '#f1f5f9', 'fa-file-circle-plus', 'Not submitted'],
  under_review:  ['#b45309', '#fffbeb', 'fa-hourglass-half', 'Under review'],
  verified:      ['#15803d', '#f0fdf4', 'fa-check-circle', 'Verified'],
  rejected:      ['#b91c1c', '#fef2f2', 'fa-times-circle', 'Rejected'],
  suspended:     ['#b91c1c', '#fef2f2', 'fa-ban', 'Suspended'],
  expired:       ['#b45309', '#fffbeb', 'fa-calendar-xmark', 'Expired'],
  legacy:        ['#6d28d9', '#f5f3ff', 'fa-clock-rotate-left', 'Old process – re-verify']
};
function _vBadge(k) {
  const m = _V_BADGE[k] || _V_BADGE.not_submitted;
  return `<span style="display:inline-flex;align-items:center;gap:6px;background:${m[1]};color:${m[0]};border:1px solid ${m[0]}33;border-radius:20px;padding:4px 12px;font-size:.78rem;font-weight:700"><i class="fas ${m[2]}"></i>${m[3]}</span>`;
}
function _vHeaderBadge() {
  const b = document.getElementById('h-verify-badge'); if (!b || !UD) return;
  const st = vStatusOf(UD), m = _V_BADGE[st] || _V_BADGE.not_submitted;
  b.className = 'status ' + (st === 'verified' ? 'verified' : 'pending');
  b.style.display = 'inline-flex'; b.style.background = m[1]; b.style.color = m[0];
  b.innerHTML = `<i class="fas ${m[2]}"></i> ${m[3]}`;
}
window._vHeaderBadge = _vHeaderBadge;

/* ---- GSTIN structural validation (format + state code + checksum) ---- */
const _GST_STATES = new Set(['01','02','03','04','05','06','07','08','09','10','11','12','13','14','15','16','17','18','19','20','21','22','23','24','25','26','27','28','29','30','31','32','33','34','35','36','37','38','97','99']);
function gstChecksumOk(g) {
  const cs = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'; let sum = 0;
  for (let i = 0; i < 14; i++) { const v = cs.indexOf(g[i]) * (i % 2 === 0 ? 1 : 2); sum += Math.floor(v / 36) + (v % 36); }
  return cs[(36 - (sum % 36)) % 36] === g[14];
}
window.gstChecksumOk = gstChecksumOk;
const _GST_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/* ---- document handling (images are resized/compressed so they fit in a Firestore document) ---- */
let _vDoc = null;
let _vUnlocked = false;
function _fileToDataURL(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read the file.')); r.readAsDataURL(file); }); }
function _loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('This image could not be opened.')); i.src = src; }); }
async function _prepareVerifyDoc(file) {
  const okType = /^image\/(jpeg|png|webp)$/.test(file.type) || file.type === 'application/pdf';
  if (!okType) throw new Error('Please upload a JPG, PNG or PDF file.');
  if (file.size > 10 * 1024 * 1024) throw new Error('File is too large (max 10 MB).');
  const url = await _fileToDataURL(file);
  if (file.type === 'application/pdf') {
    if (file.size > 600 * 1024) throw new Error('PDF is larger than 600 KB. Please compress it, or upload a clear photo/scan as JPG.');
    return { mime: file.type, name: file.name, size: file.size, data: url.split(',')[1], width: 0, height: 0 };
  }
  const img = await _loadImg(url);
  const sc = Math.min(1, 1600 / Math.max(img.width, img.height));
  const w = Math.round(img.width * sc), h = Math.round(img.height * sc);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
  let q = 0.8, out = cv.toDataURL('image/jpeg', q);
  while (out.length > 850 * 1024 && q > 0.4) { q -= 0.1; out = cv.toDataURL('image/jpeg', q); }
  if (out.length > 900 * 1024) throw new Error('This image is too large to store. Please upload a smaller photo.');
  return { mime: 'image/jpeg', name: file.name, size: file.size, data: out.split(',')[1], width: img.width, height: img.height };
}

window.handleDocUpload = async function (input) {
  const file = input.files[0]; if (!file) return;
  try {
    spin(true);
    _vDoc = await _prepareVerifyDoc(file);
    document.getElementById('doc-filename').textContent = _vDoc.name;
    document.getElementById('doc-filesize').textContent = (_vDoc.size / 1024).toFixed(1) + ' KB · ' + file.type;
    document.getElementById('doc-preview').style.display = 'flex';
    document.getElementById('doc-verify-status').style.display = 'none';
  } catch (e) { _vDoc = null; input.value = ''; toast(e.message || 'Could not use this file.', 'error'); }
  spin(false);
};
window.clearDocUpload = function () {
  _vDoc = null;
  document.getElementById('doc-preview').style.display = 'none';
  document.getElementById('doc-verify-status').style.display = 'none';
  document.getElementById('doc-file-input').value = '';
};

/* ---- automatic pre-checks (these catch mistakes and obvious problems; they do NOT prove authenticity) ---- */
async function _findDuplicates(d, uid) {
  const out = [], qs = [];
  if (d.gstNumber) qs.push(['GST number', query(collection(db, 'users'), where('gstNumber', '==', d.gstNumber))]);
  if (d.regNumber) qs.push(['Registration number', query(collection(db, 'users'), where('regNumber', '==', d.regNumber))]);
  for (const [lbl, q] of qs) {
    try { const sn = await getDocs(q); sn.forEach(x => { if (x.id !== uid && x.data().role === 'hospital') out.push({ field: lbl, name: x.data().hospitalName || '(unnamed)', status: vStatusOf(x.data()) }); }); } catch (e) {}
  }
  return out;
}
async function runVerifyPreChecks(d, doc_, uid) {
  const checks = []; const add = (id, label, status, detail) => checks.push({ id, label, status, detail });
  // GST (optional – many hospitals are GST-exempt)
  if (d.gstNumber) {
    if (!_GST_RE.test(d.gstNumber)) add('gst', 'GST number', 'fail', 'Not a valid 15-character GSTIN.');
    else if (!_GST_STATES.has(d.gstNumber.slice(0, 2))) add('gst', 'GST number', 'fail', 'State code ' + d.gstNumber.slice(0, 2) + ' does not exist.');
    else if (!gstChecksumOk(d.gstNumber)) add('gst', 'GST number', 'fail', 'The last (check) character does not match — the number is mistyped or invalid.');
    else add('gst', 'GST number', 'pass', 'Format, state code and checksum are valid. The reviewer still confirms it on the GST portal.');
  } else add('gst', 'GST number', 'info', 'Not provided (optional).');
  // Registration number (required)
  if (!d.regNumber || d.regNumber.length < 6 || !/\d/.test(d.regNumber)) add('reg', 'Registration number', 'fail', 'Enter your full Clinical Establishment / Nursing Home registration number.');
  else add('reg', 'Registration number', 'pass', 'Provided: ' + d.regNumber + ' (the reviewer confirms it with the issuing authority).');
  // Document
  if (!doc_) add('doc', 'Registration document', 'fail', 'No document uploaded.');
  else if (doc_.width && Math.max(doc_.width, doc_.height) < 700) add('doc', 'Registration document', 'warn', 'Image resolution is low (' + doc_.width + '×' + doc_.height + '). Text may be hard to read.');
  else add('doc', 'Registration document', 'pass', doc_.name + ' uploaded and readable.');
  // Basic profile quality
  const pin = /\b\d{6}\b/.test(d.address || '');
  if ((d.address || '').length < 15 || !pin) add('addr', 'Address', 'warn', 'Address looks short or has no 6-digit PIN code.');
  else add('addr', 'Address', 'pass', 'Address includes a PIN code.');
  if (!/^\+?[0-9\s\-]{10,15}$/.test(d.contact || '')) add('contact', 'Contact number', 'warn', 'Contact number looks unusual.');
  else add('contact', 'Contact number', 'pass', d.contact);
  if (/@(gmail|yahoo|outlook|hotmail|rediffmail)\./i.test(d.email || '')) add('email', 'Email', 'warn', 'Free email address. An official hospital email is more trustworthy.');
  else if (d.email) add('email', 'Email', 'pass', d.email);
  // Phone OTP
  if (UD && UD.phoneVerified) add('phone', 'Phone OTP', 'pass', 'Verified' + (UD.phoneVerifiedNumber ? ' (' + UD.phoneVerifiedNumber + ')' : '') + '.');
  else add('phone', 'Phone OTP', 'warn', 'Phone number not verified by OTP yet.');
  // Duplicates
  const dups = await _findDuplicates(d, uid);
  if (dups.length) add('dup', 'Duplicate check', 'warn', dups.map(x => x.field + ' is also used by "' + x.name + '" (' + x.status.replace('_', ' ') + ')').join('; '));
  else add('dup', 'Duplicate check', 'pass', 'No other hospital uses this GST or registration number.');
  return checks;
}

const _CHK_ICON = { pass: ['fa-check-circle', '#16a34a'], warn: ['fa-exclamation-triangle', '#d97706'], fail: ['fa-times-circle', '#dc2626'], info: ['fa-info-circle', '#64748b'] };
function _vChecksHtml(checks) {
  return (checks || []).map(c => { const m = _CHK_ICON[c.status] || _CHK_ICON.info;
    return `<div style="display:flex;gap:10px;padding:8px 0;border-bottom:1px solid #f1f5f9"><i class="fas ${m[0]}" style="color:${m[1]};margin-top:3px"></i><div><div style="font-weight:600;font-size:.88rem">${_vEsc(c.label)}</div><div style="font-size:.8rem;color:var(--gray)">${_vEsc(c.detail)}</div></div></div>`; }).join('');
}

/* ---- hospital side: form + status card ---- */
function _readVerifyForm() {
  return {
    hospitalName: document.getElementById('hd-name').value.trim(),
    address: document.getElementById('hd-addr').value.trim(),
    contact: document.getElementById('hd-phone').value.trim(),
    email: document.getElementById('hd-email').value.trim(),
    specialties: document.getElementById('hd-spec').value.trim(),
    hours: document.getElementById('hd-hours').value.trim(),
    gstNumber: document.getElementById('hd-gst').value.trim().toUpperCase(),
    regNumber: document.getElementById('hd-reg').value.trim().toUpperCase()
  };
}
window.unlockVerifyForm = function () { _vUnlocked = true; renderVerificationStatus(); };

window.submitForVerification = async function () {
  if (!CU || !UD) return;
  const st = vStatusOf(UD);
  const d = _readVerifyForm();
  if (d.hospitalName.length < 3) { toast('Enter the hospital name.', 'error'); return; }
  if (!_vDoc) { toast('Upload your registration document first.', 'error'); return; }
  if (st === 'verified' && !confirm('Submitting new documents takes your hospital off the patient list until it is approved again. Continue?')) return;
  const btn = document.getElementById('btn-submit-verify'); btn.disabled = true; spin(true);
  const statusEl = document.getElementById('doc-verify-status');
  try {
    const checks = await runVerifyPreChecks(d, _vDoc, CU.uid);
    const fails = checks.filter(c => c.status === 'fail');
    if (fails.length) {
      statusEl.style.cssText = 'display:block;margin-top:12px;padding:12px 14px;border-radius:8px;font-size:.88rem;background:#fef2f2;color:#b91c1c;border:1px solid #fca5a5';
      statusEl.innerHTML = '<strong><i class="fas fa-times-circle"></i> Fix these before submitting:</strong>' + _vChecksHtml(fails);
      toast('Please fix the highlighted problems.', 'error'); btn.disabled = false; spin(false); return;
    }
    const now = new Date().toISOString();
    const attempt = (UD.verificationAttempts || 0) + 1;
    const docType = document.getElementById('hd-doctype').value;
    await setDoc(doc(db, 'verification_docs', CU.uid), { uid: CU.uid, mime: _vDoc.mime, name: _vDoc.name, data: _vDoc.data, savedAt: now });
    await setDoc(doc(db, 'verification_requests', CU.uid), {
      uid: CU.uid, ...d, docType, docName: _vDoc.name, docMime: _vDoc.mime, docSize: _vDoc.size,
      phoneVerified: !!UD.phoneVerified, phoneVerifiedNumber: UD.phoneVerifiedNumber || '',
      checks, submittedAt: now, attempt, status: 'under_review', adminReview: null
    });
    await updateDoc(doc(db, 'users', CU.uid), { ...d, verificationStatus: 'under_review', verified: false, verificationRequested: true, verificationSubmittedAt: now, verificationAttempts: attempt, rejectionReason: '' });
    UD = { ...UD, ...d, verificationStatus: 'under_review', verified: false, verificationRequested: true, verificationSubmittedAt: now, verificationAttempts: attempt, rejectionReason: '' };
    _vDoc = null; _vUnlocked = false; window.clearDocUpload();
    statusEl.style.display = 'none';
    updateHeader(); renderVerificationStatus();
    toast('Submitted for verification ✅ Our team will review it.', 'success');
  } catch (err) {
    console.error('[submitForVerification]', err);
    toast('Could not submit: ' + (err.code || err.message), 'error');
  }
  btn.disabled = false; spin(false);
};

async function renderVerificationStatus() {
  const host = document.getElementById('verify-status-card'); if (!host || !UD || !CU) return;
  const st = vStatusOf(UD);
  const legacy = !!UD.verified && !UD.verificationStatus;
  const expired = st === 'verified' && UD.validUntil && new Date(UD.validUntil) < new Date();
  let req = null;
  if (st !== 'not_submitted') { try { const sn = await getDoc(doc(db, 'verification_requests', CU.uid)); if (sn.exists()) req = sn.data(); } catch (e) {} }
  const detailsOk = !!(UD.hospitalName && UD.address && UD.contact && UD.regNumber);
  const step = (ok, label, sub) => `<div style="flex:1;min-width:120px;text-align:center"><div style="width:30px;height:30px;border-radius:50%;margin:0 auto 6px;display:flex;align-items:center;justify-content:center;font-size:.8rem;background:${ok ? '#16a34a' : '#e2e8f0'};color:${ok ? '#fff' : '#64748b'}"><i class="fas ${ok ? 'fa-check' : 'fa-circle'}" style="${ok ? '' : 'font-size:.4rem'}"></i></div><div style="font-size:.78rem;font-weight:700">${label}</div><div style="font-size:.7rem;color:var(--gray)">${sub}</div></div>`;
  let msg = '', extra = '';
  if (st === 'not_submitted') msg = 'Complete your details, verify your phone and upload your registration certificate. Patients can see your hospital only after our team approves it.';
  else if (st === 'under_review') msg = 'Submitted on ' + _vFmt(UD.verificationSubmittedAt) + '. Our team is reviewing your documents. Your hospital is not visible to patients until it is approved.';
  else if (st === 'verified') {
    msg = (expired ? 'Your verification expired on ' + _vFmt(UD.validUntil) + '. Please re-submit your documents. ' : 'Verified on ' + _vFmt(UD.verifiedAt) + (UD.validUntil ? ' · valid till ' + _vFmt(UD.validUntil) : '') + '. Patients can see your hospital.');
    if (legacy) msg += ' (You were verified under the old process — please upload your registration certificate so we can re-verify you properly.)';
    if (!_vUnlocked) extra = `<button type="button" class="btn btn-outline btn-sm" style="margin-top:12px" onclick="unlockVerifyForm()"><i class="fas fa-file-upload"></i> ${legacy || expired ? 'Upload documents' : 'Update details / re-verify'}</button>`;
  }
  else if (st === 'rejected') msg = 'Your request was rejected' + (UD.rejectionReason ? ': ' + UD.rejectionReason : '.') + ' Fix the issue, upload a clear document and submit again.';
  else if (st === 'suspended') msg = 'Your hospital has been suspended' + (UD.rejectionReason ? ': ' + UD.rejectionReason : '.') + ' Please contact VeraCare support.';
  const live = _vIsLive(UD) || (st === 'verified' && !expired);
  host.innerHTML = `<div style="border:1.5px solid #e2e8f0;border-radius:12px;padding:18px;background:#fff">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px"><strong>Verification status</strong>${_vBadge(expired ? 'expired' : (legacy ? 'legacy' : st))}</div>
    <p style="font-size:.88rem;color:var(--gray);margin:0 0 14px">${_vEsc(msg)}</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px">
      ${step(detailsOk, 'Details', detailsOk ? 'Saved' : 'Fill & save')}
      ${step(!!UD.phoneVerified, 'Phone OTP', UD.phoneVerified ? 'Verified' : 'Pending')}
      ${step(st !== 'not_submitted' && st !== 'rejected', 'Document', st === 'not_submitted' ? 'Not sent' : st === 'rejected' ? 'Re-send' : 'Submitted')}
      ${step(live && !expired, 'Admin approval', live && !expired ? 'Approved' : st === 'under_review' ? 'In progress' : 'Pending')}
    </div>
    ${extra}
    ${req && (st === 'under_review' || st === 'rejected') ? `<details style="margin-top:12px"><summary style="cursor:pointer;font-size:.82rem;font-weight:600;color:var(--primary)">Automatic checks on your last submission</summary>${_vChecksHtml(req.checks)}</details>` : ''}
  </div>`;
  // lock/unlock the form
  const locked = st === 'under_review' || st === 'suspended' || (st === 'verified' && !_vUnlocked && !legacy && !expired);
  ['hd-name', 'hd-gst', 'hd-reg'].forEach(id => { const e = document.getElementById(id); if (e) e.readOnly = (st === 'under_review' || st === 'suspended' || (st === 'verified' && !_vUnlocked)); });
  const up = document.getElementById('doc-upload-section'); if (up) up.style.display = (locked || (st === 'verified' && !_vUnlocked)) ? 'none' : 'block';
  const sb = document.getElementById('btn-submit-verify'); if (sb) sb.style.display = (locked || (st === 'verified' && !_vUnlocked)) ? 'none' : 'inline-flex';
  _vHeaderBadge();
}
window.renderVerificationStatus = renderVerificationStatus;

/* ═══════════════ ADMIN PANEL ═══════════════ */
let _admReq = [], _admHosp = [], _admFilter = 'under_review', _admCur = null;

async function loadAdminQueue() {
  spin(true);
  try {
    const [rs, us] = await Promise.all([getDocs(collection(db, 'verification_requests')), getDocs(query(collection(db, 'users'), where('role', '==', 'hospital')))]);
    _admReq = rs.docs.map(d => ({ id: d.id, ...d.data() }));
    _admHosp = us.docs.map(d => ({ id: d.id, ...d.data() }));
    renderAdminQueue();
  } catch (e) { console.error(e); toast('Could not load requests: ' + (e.code || e.message), 'error'); }
  spin(false);
}
window.loadAdminQueue = loadAdminQueue;

function _admRows() {
  return _admHosp.map(h => {
    const req = _admReq.find(r => r.id === h.id) || null;
    let st = vStatusOf(h);
    const legacy = !!h.verified && !h.verificationStatus && !req;
    const expired = st === 'verified' && h.validUntil && new Date(h.validUntil) < new Date();
    const bucket = legacy ? 'legacy' : expired ? 'expired' : st;
    return { h, req, st, bucket, legacy, expired };
  }).filter(r => r.bucket !== 'not_submitted' || r.req);
}
window.setAdminFilter = function (f) { _admFilter = f; renderAdminQueue(); };

function renderAdminQueue() {
  const rows = _admRows();
  const cnt = k => rows.filter(r => r.bucket === k).length;
  const tabs = [['under_review', 'Under review'], ['verified', 'Verified'], ['rejected', 'Rejected'], ['suspended', 'Suspended'], ['expired', 'Expired'], ['legacy', 'Old process'], ['all', 'All']];
  document.getElementById('adm-stats').innerHTML = [
    ['fa-hourglass-half', cnt('under_review'), 'Waiting for review', 'pending'], ['fa-check-circle', cnt('verified'), 'Verified', 'completed'],
    ['fa-times-circle', cnt('rejected') + cnt('suspended'), 'Rejected / suspended', ''], ['fa-clock-rotate-left', cnt('legacy') + cnt('expired'), 'Need re-verification', 'upcoming']
  ].map(x => `<div class="doc-ov-card ${x[3]}"><div class="doc-ov-icon"><i class="fas ${x[0]}"></i></div><div><div class="doc-ov-num">${x[1]}</div><div class="doc-ov-label">${x[2]}</div></div></div>`).join('');
  document.getElementById('adm-tabs').innerHTML = tabs.map(t => `<button class="prio-filter-chip ${_admFilter === t[0] ? 'active' : ''}" onclick="setAdminFilter('${t[0]}')">${t[1]} (${t[0] === 'all' ? rows.length : cnt(t[0])})</button>`).join('');
  const list = rows.filter(r => _admFilter === 'all' || r.bucket === _admFilter).sort((a, b) => new Date((b.req && b.req.submittedAt) || 0) - new Date((a.req && a.req.submittedAt) || 0));
  const el = document.getElementById('adm-list');
  if (!list.length) { el.innerHTML = '<div class="card" style="text-align:center;color:var(--gray)">Nothing here.</div>'; return; }
  el.innerHTML = list.map(r => {
    const ch = (r.req && r.req.checks) || [], w = ch.filter(c => c.status === 'warn').length, f = ch.filter(c => c.status === 'fail').length;
    return `<div class="card" style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-start">
      <div style="min-width:220px"><div style="font-weight:700;font-size:1rem">${_vEsc(r.h.hospitalName || r.h.name || '(no name)')}</div>
      <div style="font-size:.82rem;color:var(--gray);margin-top:2px">${_vEsc(r.h.address || '')}</div>
      <div style="font-size:.78rem;color:var(--gray);margin-top:6px">${r.req ? 'Submitted ' + _vFmt(r.req.submittedAt) + ' · attempt ' + (r.req.attempt || 1) : 'No document on file'}${w || f ? ` · <span style="color:${f ? '#dc2626' : '#d97706'}">${f ? f + ' failed, ' : ''}${w} warning${w === 1 ? '' : 's'}</span>` : ''}</div></div>
      <div style="text-align:right">${_vBadge(r.bucket === 'all' ? r.st : r.bucket)}<div style="margin-top:10px">${r.req ? `<button class="btn btn-primary btn-sm" onclick="openAdminReview('${r.h.id}')"><i class="fas fa-search"></i> Review</button>` : `<button class="btn btn-outline btn-sm" onclick="adminRequestReverify('${r.h.id}')">Ask to re-verify</button>`}</div></div></div></div>`;
  }).join('');
}

window.adminRequestReverify = async function (uid) {
  if (!confirm('This takes the hospital off the patient list until it uploads its documents and is approved. Continue?')) return;
  try {
    await updateDoc(doc(db, 'users', uid), { verified: false, verificationStatus: 'not_submitted', verificationRequested: false, rejectionReason: '' });
    toast('Hospital asked to re-verify.', 'success'); loadAdminQueue();
  } catch (e) { toast('Failed: ' + (e.code || e.message), 'error'); }
};

window.openAdminReview = function (uid) {
  const h = _admHosp.find(x => x.id === uid), req = _admReq.find(x => x.id === uid); if (!h || !req) return;
  _admCur = uid;
  const st = vStatusOf(h);
  const row = (k, v) => `<div style="display:flex;gap:10px;padding:6px 0;border-bottom:1px solid #f1f5f9;font-size:.86rem"><div style="width:140px;color:var(--gray);flex-shrink:0">${k}</div><div style="font-weight:600;word-break:break-word">${v || '—'}</div></div>`;
  const chk = (id, t) => `<label style="display:flex;gap:10px;align-items:flex-start;font-size:.85rem;margin:8px 0;cursor:pointer"><input type="checkbox" class="adm-tick" data-k="${id}" onchange="_admTickChange()" style="margin-top:3px"><span>${t}</span></label>`;
  document.getElementById('adm-review-modal').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px"><h3 style="margin:0">${_vEsc(req.hospitalName || h.hospitalName || 'Hospital')}</h3>
      <button onclick="closeAdminReview()" style="background:#f1f5f9;border:none;width:30px;height:30px;border-radius:50%;cursor:pointer"><i class="fas fa-times"></i></button></div>
    <div style="margin-bottom:12px">${_vBadge(st)}</div>
    ${row('Address', _vEsc(req.address))}${row('Contact', _vEsc(req.contact))}${row('Email', _vEsc(req.email))}${row('Specialties', _vEsc(req.specialties))}
    ${row('Registration no.', _vEsc(req.regNumber))}
    ${row('GST number', req.gstNumber ? _vEsc(req.gstNumber) + ' <a href="https://services.gst.gov.in/services/searchtp" target="_blank" rel="noopener" style="font-weight:600;font-size:.78rem;margin-left:8px">Check on GST portal ↗</a>' : '')}
    ${row('Document type', _vEsc(req.docType))}${row('Phone OTP', req.phoneVerified ? 'Verified ' + _vEsc(req.phoneVerifiedNumber || '') : 'Not verified')}
    ${row('Submitted', _vFmt(req.submittedAt) + ' (attempt ' + (req.attempt || 1) + ')')}
    ${h.validUntil ? row('Valid till', _vFmt(h.validUntil)) : ''}
    <h4 style="margin:16px 0 4px">Automatic checks</h4>${_vChecksHtml(req.checks)}
    <h4 style="margin:16px 0 8px">Document</h4>
    <button class="btn btn-outline btn-sm" onclick="adminViewDoc('${uid}')"><i class="fas fa-file-image"></i> View uploaded document</button>
    <div id="adm-doc-view" style="margin-top:10px"></div>
    ${req.adminReview ? `<div style="margin-top:14px;padding:10px 12px;background:#f8fafc;border-radius:8px;font-size:.82rem"><strong>Last decision:</strong> ${_vEsc(req.adminReview.decision)} by ${_vEsc(req.adminReview.by)} on ${_vFmt(req.adminReview.at)}${req.adminReview.notes ? '<br>' + _vEsc(req.adminReview.notes) : ''}</div>` : ''}
    <h4 style="margin:18px 0 4px">Your checks (all required to approve)</h4>
    ${chk('reg', 'Registration number matches the official record of the issuing authority')}
    ${chk('name', 'Hospital name and address on the document match the details entered')}
    ${chk('genuine', 'Document is readable, not edited, and not expired')}
    ${req.gstNumber ? chk('gst', 'GSTIN checked on the GST portal (status Active, name matches)') : ''}
    <div class="form-group" style="margin-top:12px"><label>Notes / reason (required to reject or suspend)</label><textarea id="adm-reason" class="form-control" rows="2"></textarea></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px">
      <button id="adm-approve" class="btn btn-primary" disabled onclick="adminDecide('approve')"><i class="fas fa-check"></i> ${st === 'suspended' ? 'Reinstate' : st === 'verified' ? 'Renew for 1 year' : 'Approve'}</button>
      ${st !== 'rejected' ? `<button class="btn btn-outline" style="border-color:#dc2626;color:#dc2626" onclick="adminDecide('${st === 'verified' ? 'suspend' : 'reject'}')"><i class="fas fa-ban"></i> ${st === 'verified' ? 'Suspend' : 'Reject'}</button>` : ''}
    </div>`;
  document.getElementById('adm-review-overlay').classList.add('open');
};
window._admTickChange = function () {
  const t = [...document.querySelectorAll('#adm-review-modal .adm-tick')];
  document.getElementById('adm-approve').disabled = !t.every(x => x.checked);
};
window.closeAdminReview = function () { document.getElementById('adm-review-overlay').classList.remove('open'); _admCur = null; };

window.adminViewDoc = async function (uid) {
  const box = document.getElementById('adm-doc-view'); box.innerHTML = 'Loading…';
  try {
    const sn = await getDoc(doc(db, 'verification_docs', uid));
    if (!sn.exists()) { box.innerHTML = '<span style="color:#dc2626">No document found.</span>'; return; }
    const d = sn.data();
    if (d.mime === 'application/pdf') {
      const bin = atob(d.data), arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([arr], { type: 'application/pdf' }));
      box.innerHTML = `<a href="${url}" target="_blank" rel="noopener" class="btn btn-primary btn-sm"><i class="fas fa-file-pdf"></i> Open PDF (${_vEsc(d.name)})</a>`;
    } else box.innerHTML = `<img src="data:${d.mime};base64,${d.data}" alt="Uploaded document" style="max-width:100%;border:1px solid #e2e8f0;border-radius:8px">`;
  } catch (e) { box.innerHTML = '<span style="color:#dc2626">Could not load the document.</span>'; }
};

window.adminDecide = async function (action) {
  const uid = _admCur; if (!uid) return;
  const reason = document.getElementById('adm-reason').value.trim();
  const by = (CU && (CU.email || CU.uid)) || 'admin', now = new Date().toISOString();
  const ticks = Object.fromEntries([...document.querySelectorAll('#adm-review-modal .adm-tick')].map(x => [x.dataset.k, x.checked]));
  if ((action === 'reject' || action === 'suspend') && reason.length < 5) { toast('Write a reason (the hospital will see it).', 'error'); return; }
  spin(true);
  try {
    let userPatch, decision;
    if (action === 'approve') {
      userPatch = { verified: true, verificationStatus: 'verified', verifiedAt: now, validUntil: new Date(Date.now() + 365 * 864e5).toISOString(), verifiedBy: by, rejectionReason: '' }; decision = 'approved';
    } else if (action === 'reject') { userPatch = { verified: false, verificationStatus: 'rejected', rejectionReason: reason }; decision = 'rejected'; }
    else { userPatch = { verified: false, verificationStatus: 'suspended', rejectionReason: reason }; decision = 'suspended'; }
    await updateDoc(doc(db, 'verification_requests', uid), { status: userPatch.verificationStatus, adminReview: { decision, by, at: now, notes: reason, checklist: ticks } });
    await updateDoc(doc(db, 'users', uid), userPatch);
    toast('Decision saved: ' + decision, 'success');
    closeAdminReview(); loadAdminQueue();
  } catch (e) { console.error(e); toast('Could not save: ' + (e.code || e.message), 'error'); }
  spin(false);
};


showPage('page-landing');

// Feature tab toggle on landing page
window.switchFeatureTab = function switchFeatureTab(tab) {
  const isPatient = tab === 'patient';
  document.getElementById('feat-patient').style.display = isPatient ? 'grid' : 'none';
  document.getElementById('feat-hospital').style.display = isPatient ? 'none' : 'grid';
  const pBtn = document.getElementById('feat-tab-patient');
  const hBtn = document.getElementById('feat-tab-hospital');
  pBtn.style.background = isPatient ? 'var(--primary)' : 'transparent';
  pBtn.style.color = isPatient ? '#fff' : 'var(--gray)';
  hBtn.style.background = isPatient ? 'transparent' : 'var(--secondary)';
  hBtn.style.color = isPatient ? 'var(--gray)' : '#fff';
}

// Landing page button wiring
document.getElementById('land-login-btn').addEventListener('click', () => { showPage('page-auth'); document.getElementById('tab-login').click(); });
document.getElementById('land-signup-btn').addEventListener('click', () => { showPage('page-auth'); document.getElementById('tab-signup').click(); });
document.getElementById('btn-back-landing').addEventListener('click', () => showPage('page-landing'));
document.getElementById('land-hero-getstarted').addEventListener('click', () => { showPage('page-auth'); document.getElementById('tab-signup').click(); });
document.getElementById('land-hero-login').addEventListener('click', () => { showPage('page-auth'); document.getElementById('tab-login').click(); });
document.getElementById('land-cta-patient').addEventListener('click', () => { showPage('page-auth'); document.getElementById('tab-signup').click(); });
document.getElementById('land-cta-hospital').addEventListener('click', () => { showPage('page-auth'); document.getElementById('tab-signup').click(); });

// Sticky nav scroll effect on landing page
window.addEventListener('scroll', () => {
  const hdr = document.getElementById('land-header');
  if (hdr) hdr.classList.toggle('scrolled', window.scrollY > 40);
}, { passive: true });

/* MAP MODAL */
window.openMapModal = function openMapModal(name, address, city) {
  const query = encodeURIComponent(name + ' ' + address);
  document.getElementById('map-modal-name').textContent = name;
  document.getElementById('map-modal-addr').textContent = address;
  document.getElementById('map-modal-link').href = `https://www.google.com/maps/search/?api=1&query=${query}`;
  document.getElementById('map-modal-directions').href = `https://www.google.com/maps/dir/?api=1&destination=${query}`;
  document.getElementById('map-modal-iframe').src = `https://maps.google.com/maps?q=${query}&output=embed&z=15`;
  const modal = document.getElementById('map-modal');
  modal.style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

window.closeMapModal = function closeMapModal() {
  const modal = document.getElementById('map-modal');
  modal.style.display = 'none';
  document.getElementById('map-modal-iframe').src = '';
  document.body.style.overflow = '';
}

// Wire up map modal controls after DOM is ready
document.getElementById('map-back-btn').onclick = function(e) {
  e.stopPropagation();
  e.preventDefault();
  closeMapModal();
};
document.getElementById('map-modal').addEventListener('click', function(e) {
  if (e.target === this) closeMapModal();
});
document.getElementById('map-modal-sheet').addEventListener('click', function(e) {
  e.stopPropagation();
});
document.addEventListener('keydown', function(e) {
  if (e.key === 'Escape') closeMapModal();
});

/* ══════════════════════════════════════════
   PHONE OTP VERIFICATION — Firebase Phone Auth
══════════════════════════════════════════ */
let _resendInterval = null;
let _confirmationResult = null;
// _recaptchaVerifier is pre-initialized above

window.openPhoneVerifyModal = function() {
  const modal = document.getElementById('phone-verify-modal');
  modal.style.display = 'flex';
  document.body.style.overflow = 'hidden';
  // Reset to step 1 every time
  document.getElementById('modal-step-phone').style.display = 'block';
  document.getElementById('modal-step-otp').style.display = 'none';
  document.getElementById('modal-step-success').style.display = 'none';
  document.getElementById('otp-phone-input').value = '';
  document.getElementById('otp-send-error').style.display = 'none';
  setTimeout(() => document.getElementById('otp-phone-input').focus(), 100);
  // reCAPTCHA pre-initialized at page load — no delay needed
  if (!_recaptchaVerifier) initRecaptcha();
}

window.reVerifyPhone = async function() {
  try {
    if (CU) { await updateDoc(doc(db, 'users', CU.uid), { phoneVerified: false }); UD = { ...UD, phoneVerified: false }; }
  } catch(e) { console.error('re-verify reset error', e); }
  document.getElementById('phone-verified-wrap').style.display = 'none';
  document.getElementById('btn-open-phone-verify').style.display = 'flex';
  renderVerificationStatus();
  openPhoneVerifyModal();
}

window.closePhoneVerifyModal = function() {
  document.getElementById('phone-verify-modal').style.display = 'none';
  document.body.style.overflow = '';
}

document.getElementById('phone-verify-modal').addEventListener('click', function(e) {
  if (e.target === this) closePhoneVerifyModal();
});

/* GST VALIDATION */
window.validateGST = function(input) {
  const val = input.value.trim();
  const feedback = document.getElementById('gst-feedback');
  if (!feedback) return;
  const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
  if (!val) { feedback.style.display = 'none'; input.style.borderColor = ''; return; }
  if (gstRegex.test(val) && !gstChecksumOk(val)) {
    feedback.style.display = 'block';
    feedback.style.color = 'var(--warning, #d97706)';
    feedback.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Format is right but the check character does not match — please re-check for typos';
    input.style.borderColor = 'var(--warning, #d97706)';
  } else if (gstRegex.test(val)) {
    feedback.style.display = 'block';
    feedback.style.color = 'var(--success)';
    feedback.innerHTML = '<i class="fas fa-check-circle"></i> Valid GST format ✓';
    input.style.borderColor = 'var(--success)';
  } else {
    feedback.style.display = 'block';
    feedback.style.color = 'var(--danger)';
    feedback.innerHTML = '<i class="fas fa-times-circle"></i> Invalid format — must be 15 chars like: 22AAAAA0000A1Z5';
    input.style.borderColor = 'var(--danger)';
  }
}

window.sendOTP = async function() {
  const phone = document.getElementById('otp-phone-input').value.trim();
  const errEl = document.getElementById('otp-send-error');
  const errSpan = errEl.querySelector('span');
  errEl.style.display = 'none';

  if (!/^[6-9]\d{9}$/.test(phone)) {
    errSpan.textContent = 'Please enter a valid 10-digit Indian mobile number.';
    errEl.style.display = 'flex';
    document.getElementById('modal-phone-wrap').style.borderColor = 'var(--danger)';
    setTimeout(() => document.getElementById('modal-phone-wrap').style.borderColor = 'var(--gray-light)', 1500);
    return;
  }

  const sendBtn = document.querySelector('#modal-step-phone .btn-primary');
  if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = 'Sending…'; }

  try {
    const fullPhone = '+91' + phone;
    if (!_recaptchaVerifier) initRecaptcha();
    _confirmationResult = await window._signInWithPhoneNumber(window._auth, fullPhone, _recaptchaVerifier);

    document.getElementById('otp-sent-to').textContent = '+91 ' + phone.replace(/(\d{5})(\d{5})/, '$1 $2');
    document.getElementById('modal-step-phone').style.display = 'none';
    document.getElementById('modal-step-otp').style.display = 'block';
    const hi = document.getElementById('otp-hidden-input');
    hi.value = ''; syncOTPBoxes('');
    startResendTimer(30);
    setTimeout(() => hi.focus(), 80);
    toast('OTP sent to your mobile!', 'success');

  } catch (err) {
    console.error('[sendOTP Firebase]', err);
    let msg = 'Failed to send OTP. Try again.';
    if (err.code === 'auth/invalid-phone-number') msg = 'Invalid phone number.';
    if (err.code === 'auth/too-many-requests')    msg = 'Too many attempts. Please wait a few minutes.';
    if (err.code === 'auth/quota-exceeded')        msg = 'SMS quota exceeded. Try again later.';
    errSpan.textContent = msg;
    errEl.style.display = 'flex';
    if (_recaptchaVerifier) { try { _recaptchaVerifier.clear(); } catch(e){} _recaptchaVerifier = null; }
  } finally {
    if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = 'Send OTP'; }
  }
}

window.syncOTPBoxes = function(val) {
  const digits = val.replace(/\D/g, '').slice(0, 6);
  document.getElementById('otp-hidden-input').value = digits;
  for (let i = 0; i < 6; i++) {
    const box = document.getElementById('vbox-' + i);
    box.classList.remove('filled', 'active', 'error', 'dot');
    if (digits[i]) {
      box.textContent = digits[i];
      box.classList.add('filled');
    } else {
      box.textContent = '·';
      box.classList.add('dot');
      if (i === digits.length) box.classList.add('active');
    }
  }
  document.getElementById('otp-verify-error').style.display = 'none';
}

window.otpKeyDown = function(e) {
  if (e.key === 'Enter') verifyOTP();
}

window.verifyOTP = async function() {
  const entered  = document.getElementById('otp-hidden-input').value;
  const phoneRaw = document.getElementById('otp-phone-input').value.trim();
  const errEl    = document.getElementById('otp-verify-error');
  const errSpan  = errEl.querySelector('span');

  const shake = () => {
    const wrap = document.getElementById('otp-boxes-wrap');
    wrap.style.animation = 'otpShake .4s ease';
    setTimeout(() => wrap.style.animation = '', 450);
  };
  const markBoxesError = () => {
    for (let i = 0; i < 6; i++) {
      const box = document.getElementById('vbox-' + i);
      box.classList.remove('filled', 'active', 'dot');
      box.classList.add('error');
    }
  };

  if (entered.length < 6) {
    errSpan.textContent = 'Please enter all 6 digits.';
    errEl.style.display = 'flex';
    shake();
    return;
  }

  const verifyBtn = document.querySelector('#modal-step-otp .btn-primary');
  if (verifyBtn) { verifyBtn.disabled = true; verifyBtn.textContent = 'Verifying…'; }

  try {
    if (!_confirmationResult) { errSpan.textContent = 'Session expired. Please resend OTP.'; errEl.style.display = 'flex'; shake(); return; }
    await _confirmationResult.confirm(entered);

    // ✅ Verified
    errEl.style.display = 'none';
    document.getElementById('otp-verified-number').textContent = '+91 ' + phoneRaw.replace(/(\d{5})(\d{5})/, '$1 $2');
    document.getElementById('modal-step-otp').style.display = 'none';
    document.getElementById('modal-step-success').style.display = 'block';
    document.getElementById('phone-verified-wrap').style.display = 'flex';
    document.getElementById('btn-open-phone-verify').style.display = 'none';

    if (_resendInterval) clearInterval(_resendInterval);
    toast('Phone number verified! ✅', 'success');

    // Phone OTP only proves the hospital controls this number. It does NOT verify the hospital —
    // that needs the document review by an admin.
    try {
      if (CU) {
        await updateDoc(doc(db, 'users', CU.uid), { phoneVerified: true, phoneVerifiedAt: new Date().toISOString(), phoneVerifiedNumber: '+91' + phoneRaw });
        UD = { ...UD, phoneVerified: true, phoneVerifiedNumber: '+91' + phoneRaw };
        renderVerificationStatus();
      }
    } catch (verifyErr) {
      console.error('[OTP] Failed to save phone status:', verifyErr);
      toast('Phone verified but could not save the status. Please refresh.', 'error');
    }

  } catch (err) {
    console.error('[verifyOTP Firebase]', err);
    let msg = 'Incorrect OTP. Please try again.';
    if (err.code === 'auth/invalid-verification-code') msg = 'Incorrect OTP. Please try again.';
    if (err.code === 'auth/code-expired') msg = 'OTP expired. Please resend.';
    errSpan.textContent = msg;
    errEl.style.display = 'flex';
    markBoxesError(); shake();
    setTimeout(() => { document.getElementById('otp-hidden-input').value = ''; syncOTPBoxes(''); document.getElementById('otp-hidden-input').focus(); }, 700);
  } finally {
    if (verifyBtn) { verifyBtn.disabled = false; verifyBtn.textContent = 'Verify OTP'; }
  }
}

window.resendOTP = async function() {
  const phone  = document.getElementById('otp-phone-input').value.trim();
  const errEl  = document.getElementById('otp-verify-error');
  const errSpan = errEl.querySelector('span');
  errEl.style.display = 'none';
  const resendBtn = document.getElementById('btn-resend-otp');
  if (resendBtn) resendBtn.disabled = true;

  try {
    if (_recaptchaVerifier) { try { _recaptchaVerifier.clear(); } catch(e){} _recaptchaVerifier = null; }
    initRecaptcha();
    _confirmationResult = await window._signInWithPhoneNumber(window._auth, '+91' + phone, _recaptchaVerifier);
    document.getElementById('otp-hidden-input').value = '';
    syncOTPBoxes('');
    document.getElementById('otp-hidden-input').focus();
    startResendTimer(30);
    toast('OTP resent to your mobile!', 'success');
  } catch (err) {
    console.error('[resendOTP]', err);
    errSpan.textContent = 'Failed to resend OTP. Please try again.';
    errEl.style.display = 'flex';
    if (resendBtn) resendBtn.disabled = false;
  }
}

window.resetOTPFlow = function() {
  if (_resendInterval) clearInterval(_resendInterval);
  document.getElementById('modal-step-phone').style.display = 'block';
  document.getElementById('modal-step-otp').style.display = 'none';
  document.getElementById('modal-step-success').style.display = 'none';
  document.getElementById('otp-send-error').style.display = 'none';
  document.getElementById('otp-phone-input').value = '';
  setTimeout(() => document.getElementById('otp-phone-input').focus(), 80);
}

function startResendTimer(seconds) {
  const btn = document.getElementById('btn-resend-otp');
  const timerEl = document.getElementById('resend-timer');
  btn.disabled = true;
  if (_resendInterval) clearInterval(_resendInterval);
  let remaining = seconds;
  timerEl.textContent = `(${remaining}s)`;
  _resendInterval = setInterval(() => {
    remaining--;
    if (remaining <= 0) {
      clearInterval(_resendInterval);
      timerEl.textContent = '';
      btn.disabled = false;
    } else {
      timerEl.textContent = `(${remaining}s)`;
    }
  }, 1000);
}

document.getElementById('otp-boxes-wrap').addEventListener('click', () => {
  document.getElementById('otp-hidden-input').focus();
});

/* ══════════════════════════════════════════
   SOS FULL PAGE FEATURE
══════════════════════════════════════════ */
function getDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2-lat1)*Math.PI/180, dLon = (lon2-lon1)*Math.PI/180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

const HOSP_COORDS = {
  'mock_1':  { lat:28.5355, lng:77.3910 },
  'mock_2':  { lat:28.4595, lng:77.0266 },
  'mock_3':  { lat:28.5672, lng:77.2100 },
  'mock_4':  { lat:28.5274, lng:77.2167 },
  'mock_5':  { lat:28.4486, lng:77.0454 },
  'mock_7':  { lat:18.5195, lng:73.8553 },
  'mock_8':  { lat:18.5074, lng:73.8077 },
  'mock_9':  { lat:18.5195, lng:73.8613 },
  'mock_10': { lat:18.5089, lng:73.8259 },
};

window.activateSOS = function() {
  const btn = document.getElementById('sos-main-btn');
  const panel = document.getElementById('sos-active-panel');
  const statusMsg = document.getElementById('sos-status-msg');

  // Update button appearance
  btn.style.background = '#ef4444';
  btn.innerHTML = '<i class="fas fa-spinner fa-spin" style="font-size:2rem;color:#fff"></i><span style="font-size:1rem;font-weight:900;color:#fff;letter-spacing:2px">SOS</span><span style="font-size:.65rem;color:rgba(255,255,255,.8)">ACTIVE</span>';

  panel.style.display = 'block';
  document.getElementById('sos-hosp-card').style.display = 'none';
  document.getElementById('sos-call-done').style.display = 'none';
  statusMsg.textContent = '📍 Detecting your location...';
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });

  if (!navigator.geolocation) {
    statusMsg.textContent = '❌ Location not supported. Please call 102 directly.';
    return;
  }

  navigator.geolocation.getCurrentPosition(async (pos) => {
    const userLat = pos.coords.latitude, userLng = pos.coords.longitude;

    statusMsg.textContent = '🔍 Finding nearest hospitals...';

    // Rank all hospitals by distance
    const ranked = allHospitals
      .map(h => {
        const coords = HOSP_COORDS[h.id];
        if (!coords) return null;
        const dist = getDistanceKm(userLat, userLng, coords.lat, coords.lng);
        return { ...h, dist };
      })
      .filter(Boolean)
      .sort((a, b) => a.dist - b.dist);

    // Fallback if no coords matched
    if (!ranked.length && allHospitals.length) {
      allHospitals.forEach((h, i) => ranked.push({ ...h, dist: i + 1 }));
    }

    const nearest = ranked[0];
    if (!nearest) { statusMsg.textContent = '❌ No hospitals found.'; return; }

    const eta = Math.max(5, Math.round(nearest.dist / 40 * 60));
    const distLabel = nearest.dist < 1 ? Math.round(nearest.dist * 1000) + 'm' : nearest.dist.toFixed(1) + ' km';
    const phone = (nearest.contact || '').replace(/[^\d+]/g, '');

    // Save SOS alert to Firestore
    try {
      if (window._CU && window._db) {
        await window._addDoc(window._collection(window._db, 'sos_alerts'), {
          patientId: window._CU.uid, patientName: UD?.name || 'Patient',
          patientPhone: UD?.phone || '', hospitalId: nearest.id,
          hospitalName: nearest.hospitalName || nearest.name,
          lat: userLat, lng: userLng, status: 'active',
          createdAt: new Date().toISOString()
        });
      }
    } catch(e) { console.error('SOS Firestore error', e); }

    // Show nearest hospital card
    statusMsg.textContent = '✅ Nearest hospital found! Ambulance being dispatched...';
    document.getElementById('sos-hosp-name').textContent = nearest.hospitalName || nearest.name;
    document.getElementById('sos-hosp-addr').textContent = nearest.address || 'Address not available';
    document.getElementById('sos-distance').textContent = distLabel;
    document.getElementById('sos-eta').textContent = '~' + eta + ' min';
    document.getElementById('sos-call-btn').href = phone ? 'tel:' + phone : 'tel:102';
    document.getElementById('sos-hosp-card').style.display = 'block';

    // Live bed availability for the nearest hospital
    document.getElementById('sos-hosp-beds').innerHTML = bedBadgesHtml(getBedEntryForHospital(nearest.id, nearest.hospitalName || nearest.name));

    // Auto-show "Call Done" message after 2s to simulate auto-call
    setTimeout(() => {
      document.getElementById('sos-call-done').style.display = 'block';
      document.getElementById('sos-call-btn').innerHTML = '<i class="fas fa-phone-alt"></i> Call Again';
      startAmbulanceTracking(eta);
    }, 2000);

    // Render all hospitals list
    renderSOSHospList(ranked, userLat, userLng);

    // Update button to "ACTIVE"
    btn.innerHTML = '<i class="fas fa-ambulance" style="font-size:1.8rem;color:#ef4444"></i><span style="font-size:1.4rem;font-weight:900;color:#ef4444;letter-spacing:2px">SOS</span><span style="font-size:.65rem;color:#ef4444;font-weight:700">ACTIVE</span>';
    btn.style.background = '#fff';

  }, (err) => {
    const msgs = { 1: '❌ Location denied. Please enable GPS.', 2: '❌ Location unavailable.', 3: '❌ Location timed out.' };
    statusMsg.textContent = msgs[err.code] || '❌ Could not detect location.';
    // Still show hospitals list without distance
    renderSOSHospList(allHospitals.map((h,i) => ({...h, dist: null})), null, null);
    document.getElementById('sos-hosp-card').style.display = 'block';
    document.getElementById('sos-hosp-name').textContent = allHospitals[0]?.hospitalName || 'Nearest Hospital';
    document.getElementById('sos-hosp-addr').textContent = allHospitals[0]?.address || '';
    document.getElementById('sos-distance').textContent = 'Unknown';
    document.getElementById('sos-eta').textContent = 'Unknown';
    document.getElementById('sos-call-btn').href = 'tel:102';
    if (allHospitals[0]) document.getElementById('sos-hosp-beds').innerHTML = bedBadgesHtml(getBedEntryForHospital(allHospitals[0].id, allHospitals[0].hospitalName));
    setTimeout(() => { document.getElementById('sos-call-done').style.display = 'block'; startAmbulanceTracking(10); }, 1500);
  }, { timeout: 10000, enableHighAccuracy: true });
};

function renderSOSHospList(hospitals, userLat, userLng) {
  const el = document.getElementById('sos-hosp-list');
  if (!el) return;
  el.innerHTML = '';
  const list = hospitals.slice(0, 6);
  list.forEach((h, i) => {
    const distLabel = h.dist != null ? (h.dist < 1 ? Math.round(h.dist*1000)+'m' : h.dist.toFixed(1)+' km') : 'Nearby';
    const eta = h.dist ? Math.max(5, Math.round(h.dist / 40 * 60)) + ' min' : '--';
    const phone = (h.contact || '').replace(/[^\d+]/g, '');
    const bedEntry = getBedEntryForHospital(h.id, h.hospitalName || h.name);
    const bedMeta = BED_STATUS_META[bedEntry.emergency] || BED_STATUS_META.available;
    const card = document.createElement('div');
    card.style.cssText = 'background:#fff;border-radius:14px;padding:16px;margin-bottom:12px;box-shadow:0 2px 8px rgba(0,0,0,.06);border-left:4px solid ' + (i===0 ? '#ef4444' : '#e2e8f0');
    card.innerHTML = `
      <div style="display:flex;align-items:center;gap:14px">
        <div style="width:44px;height:44px;background:${i===0?'#ef4444':'#f1f5f9'};color:${i===0?'#fff':'#64748b'};border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:1.1rem;flex-shrink:0"><i class="fas fa-hospital"></i></div>
        <div style="flex:1;min-width:0">
          <div style="font-weight:700;font-size:.9rem;color:#1e293b">${h.hospitalName || h.name}${i===0?' <span style="background:#fef2f2;color:#ef4444;font-size:.7rem;padding:2px 6px;border-radius:6px;font-weight:700">NEAREST</span>':''}</div>
          <div style="font-size:.78rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${h.address || ''}</div>
          <div style="font-size:.78rem;color:#94a3b8;margin-top:2px">📏 ${distLabel} · ⏱ ${eta}</div>
        </div>
        <a href="${phone ? 'tel:'+phone : 'tel:102'}" style="background:#fef2f2;border:none;color:#ef4444;width:38px;height:38px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:.95rem;flex-shrink:0;text-decoration:none"><i class="fas fa-phone"></i></a>
      </div>
      <div style="display:flex;align-items:center;gap:10px;margin-top:10px;padding-top:10px;border-top:1px solid #f1f5f9;flex-wrap:wrap">
        <span style="font-size:.76rem;color:#0369a1;font-weight:700"><i class="fas fa-procedures"></i> ICU: ${bedEntry.icu}</span>
        <span style="font-size:.76rem;color:#0369a1;font-weight:700"><i class="fas fa-bed"></i> General: ${bedEntry.general}</span>
        <span style="font-size:.76rem;color:#0369a1;font-weight:700"><i class="fas fa-lungs"></i> Vent: ${bedEntry.ventilator}</span>
        <span style="margin-left:auto;background:${bedMeta.bg};color:${bedMeta.color};border:1px solid ${bedMeta.border};padding:2px 8px;border-radius:20px;font-size:.7rem;font-weight:700"><i class="fas ${bedMeta.icon}"></i> ${bedMeta.label}</span>
      </div>`;
    el.appendChild(card);
  });
}

// ══════════ LIVE AMBULANCE TRACKING (real map, Uber/Ola style) ══════════
let ambulanceTrackInterval = null;
let ambMap = null, ambVehicleMarker = null, ambRouteLine = null, ambRouteLineDone = null, ambUserMarker = null, ambHospMarker = null, ambRoutePoints = null;
const AMBULANCE_DRIVERS = [
  { name: 'Ramesh Kumar', vehicle: 'DL 1AB 4521' },
  { name: 'Suresh Yadav', vehicle: 'DL 3CX 7788' },
  { name: 'Mahesh Singh', vehicle: 'MH 12 GT 3390' },
  { name: 'Anil Verma',   vehicle: 'DL 8CAF 2210' },
  { name: 'Dinesh Rathi', vehicle: 'HR 26 BQ 5567' },
];

// Build a road-like multi-segment path (not a straight line) between two points,
// so the marker appears to follow streets like a real dispatch map.
function buildAmbRoute(start, end) {
  const mid1 = { lat: start.lat + (end.lat - start.lat) * 0.35, lng: start.lng };
  const mid2 = { lat: mid1.lat,                                  lng: start.lng + (end.lng - start.lng) * 0.55 };
  const mid3 = { lat: start.lat + (end.lat - start.lat) * 0.72,  lng: mid2.lng };
  return [start, mid1, mid2, mid3, end].map(p => [p.lat, p.lng]);
}

// Get a point along a multi-segment polyline at fraction t (0..1), plus bearing in degrees.
function pointAlongRoute(points, t) {
  const segLens = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const d = Math.hypot(points[i+1][0]-points[i][0], points[i+1][1]-points[i][1]);
    segLens.push(d);
    total += d;
  }
  let target = total * Math.max(0, Math.min(1, t));
  for (let i = 0; i < segLens.length; i++) {
    if (target <= segLens[i] || i === segLens.length - 1) {
      const f = segLens[i] === 0 ? 0 : target / segLens[i];
      const a = points[i], b = points[i+1];
      const lat = a[0] + (b[0]-a[0]) * f;
      const lng = a[1] + (b[1]-a[1]) * f;
      const bearing = Math.atan2(b[1]-a[1], b[0]-a[0]) * 180 / Math.PI;
      return { lat, lng, bearing };
    }
    target -= segLens[i];
  }
  const last = points[points.length-1];
  return { lat: last[0], lng: last[1], bearing: 0 };
}

function ambVehicleDivIcon(bearing) {
  return L.divIcon({
    className: 'amb-vehicle-icon',
    html: `<div style="width:34px;height:34px;background:#ef4444;border:3px solid #fff;border-radius:50%;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,.35);transform:rotate(${bearing}deg)"><i class="fas fa-ambulance" style="color:#fff;font-size:.85rem;transform:rotate(${-bearing}deg)"></i></div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17]
  });
}

window.recenterAmbulanceMap = function() {
  if (ambMap && ambVehicleMarker) ambMap.setView(ambVehicleMarker.getLatLng(), ambMap.getZoom() || 15, { animate: true });
};

function initAmbMap(hospitalPos, userPos) {
  const mapEl = document.getElementById('amb-map');
  if (!mapEl || typeof L === 'undefined') return false;
  if (ambMap) { ambMap.remove(); ambMap = null; }

  ambMap = L.map('amb-map', { zoomControl: false, attributionControl: false }).setView([hospitalPos.lat, hospitalPos.lng], 14);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(ambMap);
  L.control.zoom({ position: 'bottomleft' }).addTo(ambMap);

  ambRoutePoints = buildAmbRoute(hospitalPos, userPos);

  ambRouteLine = L.polyline(ambRoutePoints, { color: '#94a3b8', weight: 5, opacity: .7, dashArray: '1,10', lineCap: 'round' }).addTo(ambMap);
  ambRouteLineDone = L.polyline([ambRoutePoints[0]], { color: '#ef4444', weight: 5, opacity: .9, lineCap: 'round' }).addTo(ambMap);

  ambHospMarker = L.marker([hospitalPos.lat, hospitalPos.lng], {
    icon: L.divIcon({ className: '', html: '<div style="background:#2563eb;color:#fff;width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.3);border:2px solid #fff"><i class="fas fa-hospital" style="transform:rotate(45deg);font-size:.7rem"></i></div>', iconSize: [30,30], iconAnchor: [15,29] })
  }).addTo(ambMap).bindTooltip('Hospital', { permanent: false });

  ambUserMarker = L.marker([userPos.lat, userPos.lng], {
    icon: L.divIcon({ className: '', html: '<div style="width:18px;height:18px;background:#8b5cf6;border:3px solid #fff;border-radius:50%;box-shadow:0 0 0 6px rgba(139,92,246,.25)"></div>', iconSize: [18,18], iconAnchor: [9,9] })
  }).addTo(ambMap).bindTooltip('You', { permanent: false });

  ambVehicleMarker = L.marker([hospitalPos.lat, hospitalPos.lng], { icon: ambVehicleDivIcon(0) }).addTo(ambMap);

  ambMap.fitBounds(ambRouteLine.getBounds(), { padding: [30, 30] });
  return true;
}

window.startAmbulanceTracking = function(etaMinutes) {
  const tracker = document.getElementById('sos-ambulance-tracker');
  if (!tracker) return;
  if (ambulanceTrackInterval) { clearInterval(ambulanceTrackInterval); ambulanceTrackInterval = null; }

  etaMinutes = Math.max(1, Number(etaMinutes) || 10);
  tracker.style.display = 'block';

  // Assign a driver/vehicle for this trip
  const driver = AMBULANCE_DRIVERS[Math.floor(Math.random() * AMBULANCE_DRIVERS.length)];
  document.getElementById('amb-driver-name').textContent = driver.name + ' · Ambulance Driver';
  document.getElementById('amb-vehicle-no').textContent = driver.vehicle + ' · Ambulance';
  document.getElementById('amb-driver-initial').textContent = driver.name.charAt(0);

  const label = document.getElementById('amb-status-label');
  const etaEl = document.getElementById('amb-eta-countdown');
  const etaPill = document.getElementById('amb-map-eta-pill');
  const bar = document.getElementById('amb-progress-bar');
  label.innerHTML = '🚨 Ambulance Dispatched';
  etaEl.textContent = etaMinutes + ' min away';
  if (etaPill) etaPill.textContent = etaMinutes + ' min away';
  if (bar) bar.style.width = '0%';

  // Default "hospital" and "patient" coordinates. Try to use the patient's
  // real location if geolocation is available/permitted; otherwise fall back
  // to a sensible default and offset the hospital nearby.
  const fallbackUser = { lat: 28.6139, lng: 77.2090 };
  const placeAndAnimate = (userPos) => {
    const hospitalPos = { lat: userPos.lat + 0.018, lng: userPos.lng - 0.014 };
    const ok = initAmbMap(hospitalPos, userPos);
    if (!ok) return; // Leaflet failed to load — status text below still updates

    const simDurationSec = 45;
    let elapsed = 0;

    ambulanceTrackInterval = setInterval(() => {
      elapsed += 1;
      const pct = Math.min(100, (elapsed / simDurationSec) * 100);
      const t = pct / 100;

      if (bar) bar.style.width = pct + '%';
      const { lat, lng, bearing } = pointAlongRoute(ambRoutePoints, t);
      ambVehicleMarker.setLatLng([lat, lng]);
      ambVehicleMarker.setIcon(ambVehicleDivIcon(bearing));
      ambRouteLineDone.setLatLngs(ambRoutePoints.filter((_, i) => (i / (ambRoutePoints.length - 1)) <= t).concat([[lat, lng]]));
      if (!ambMap._userPanned) ambMap.panTo([lat, lng], { animate: true, duration: .9 });

      const remainingMin = Math.max(0, Math.ceil(etaMinutes * (1 - t)));
      const etaText = pct >= 100 ? 'Arrived' : (remainingMin < 1 ? 'Less than 1 min' : remainingMin + ' min away');
      etaEl.textContent = etaText;
      if (etaPill) etaPill.textContent = etaText;

      if (pct < 25) {
        label.innerHTML = '🚨 Ambulance Dispatched';
      } else if (pct < 70) {
        label.innerHTML = '🚑 On the way to you';
      } else if (pct < 100) {
        label.innerHTML = '📍 Approaching your location';
      } else {
        label.innerHTML = '✅ Ambulance Arrived';
        clearInterval(ambulanceTrackInterval);
        ambulanceTrackInterval = null;
        ambMap.panTo(ambUserMarker.getLatLng(), { animate: true });
        toast('🚑 Ambulance has arrived at your location', 'success');
      }
    }, 1000);

    // Track manual map interaction so we stop auto-following if the user drags the map.
    ambMap._userPanned = false;
    ambMap.on('dragstart', () => { ambMap._userPanned = true; });
  };

  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (pos) => placeAndAnimate({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => placeAndAnimate(fallbackUser),
      { timeout: 3000 }
    );
  } else {
    placeAndAnimate(fallbackUser);
  }
};

window.stopAmbulanceTracking = function() {
  if (ambulanceTrackInterval) { clearInterval(ambulanceTrackInterval); ambulanceTrackInterval = null; }
  const tracker = document.getElementById('sos-ambulance-tracker');
  if (tracker) tracker.style.display = 'none';
  if (ambMap) { ambMap.remove(); ambMap = null; }
  ambVehicleMarker = null; ambRouteLine = null; ambRouteLineDone = null; ambUserMarker = null; ambHospMarker = null; ambRoutePoints = null;
};

window.cancelSOS = function() {
  const btn = document.getElementById('sos-main-btn');
  btn.style.background = '#fff';
  btn.innerHTML = '<i class="fas fa-ambulance" style="font-size:2.4rem;color:#ef4444"></i><span style="font-size:1.6rem;font-weight:900;color:#ef4444;letter-spacing:2px">SOS</span><span style="font-size:.72rem;color:#64748b;font-weight:600">TAP TO ACTIVATE</span>';
  document.getElementById('sos-active-panel').style.display = 'none';
  stopAmbulanceTracking();
  toast('SOS cancelled', 'info');
};

// Keep closeSOS as alias for backward compat
window.closeSOS = window.cancelSOS;

// ══════════ PER-HOSPITAL DOCTOR POOLS ══════════
// Each mock hospital has its own doctors relevant to their specialties.
// Real (Firebase) hospitals fall back to DEFAULT_DOCTORS (the logged-in hospital's own list).
const HOSPITAL_DOCTORS = {
  'mock_1': [ // Apollo Hospitals – Cardiology, Neurology, Oncology
    { name: 'Dr. Vikram Nair', spec: 'Cardiologist', qual: 'MBBS, DM (Cardiology)', exp: '20', days: ['Mon','Tue','Wed','Thu','Fri'], timeStart: '09:00', timeEnd: '13:00', fee: '1500' },
    { name: 'Dr. Ananya Bose', spec: 'Neurologist', qual: 'MBBS, MD, DM (Neurology)', exp: '15', days: ['Mon','Wed','Fri'], timeStart: '10:00', timeEnd: '14:00', fee: '1400' },
    { name: 'Dr. Suresh Iyer', spec: 'Oncologist', qual: 'MBBS, MD (Oncology)', exp: '18', days: ['Tue','Thu','Sat'], timeStart: '11:00', timeEnd: '16:00', fee: '1800' },
    { name: 'Dr. Preethi Menon', spec: 'Interventional Cardiologist', qual: 'MBBS, DM, FSCAI', exp: '12', days: ['Mon','Tue','Thu','Fri'], timeStart: '08:00', timeEnd: '12:00', fee: '2000' },
  ],
  'mock_2': [ // Fortis Memorial – Orthopedics, Transplant, Robotic Surgery
    { name: 'Dr. Rajeev Khanna', spec: 'Orthopedic Surgeon', qual: 'MBBS, MS (Ortho), FRCS', exp: '22', days: ['Mon','Tue','Wed','Thu','Fri'], timeStart: '08:00', timeEnd: '12:00', fee: '1600' },
    { name: 'Dr. Meeta Srivastava', spec: 'Transplant Surgeon', qual: 'MBBS, MCh (Transplant)', exp: '17', days: ['Mon','Wed','Fri','Sat'], timeStart: '10:00', timeEnd: '15:00', fee: '2200' },
    { name: 'Dr. Anil Chaudhary', spec: 'Robotic Surgeon', qual: 'MBBS, MS (Gen Surgery), Fellowship Robotic', exp: '14', days: ['Tue','Thu','Sat'], timeStart: '09:00', timeEnd: '13:00', fee: '2500' },
    { name: 'Dr. Shilpa Desai', spec: 'Joint Replacement Specialist', qual: 'MBBS, MS (Ortho), DNB', exp: '10', days: ['Mon','Wed','Thu','Sat'], timeStart: '11:00', timeEnd: '15:00', fee: '1400' },
  ],
  'mock_3': [ // AIIMS New Delhi – All Specialties
    { name: 'Dr. R. K. Sharma', spec: 'General Medicine', qual: 'MBBS, MD (Medicine)', exp: '25', days: ['Mon','Tue','Wed','Thu','Sat'], timeStart: '08:00', timeEnd: '12:00', fee: '500' },
    { name: 'Dr. Kavita Joshi', spec: 'Endocrinologist', qual: 'MBBS, MD, DM (Endocrinology)', exp: '16', days: ['Mon','Wed','Fri'], timeStart: '09:00', timeEnd: '13:00', fee: '600' },
    { name: 'Dr. Pankaj Gupta', spec: 'Pulmonologist', qual: 'MBBS, MD (Chest & TB)', exp: '20', days: ['Tue','Thu','Sat'], timeStart: '10:00', timeEnd: '14:00', fee: '500' },
    { name: 'Dr. Suman Lal', spec: 'Nephrologist', qual: 'MBBS, MD, DM (Nephrology)', exp: '18', days: ['Mon','Tue','Thu','Fri'], timeStart: '11:00', timeEnd: '15:00', fee: '700' },
    { name: 'Dr. Aisha Mirza', spec: 'Dermatologist', qual: 'MBBS, DVD, MD (Dermatology)', exp: '12', days: ['Wed','Fri','Sat'], timeStart: '09:00', timeEnd: '13:00', fee: '450' },
  ],
  'mock_4': [ // Max Super Speciality – Cardiac Sciences, Cancer Care, Pediatrics
    { name: 'Dr. Deepak Talwar', spec: 'Cardiac Surgeon', qual: 'MBBS, MCh (CTVS)', exp: '24', days: ['Mon','Tue','Wed','Thu','Fri'], timeStart: '07:00', timeEnd: '12:00', fee: '2500' },
    { name: 'Dr. Nidhi Rastogi', spec: 'Pediatric Oncologist', qual: 'MBBS, MD (Paeds), Fellowship Oncology', exp: '14', days: ['Mon','Wed','Fri','Sat'], timeStart: '10:00', timeEnd: '14:00', fee: '1600' },
    { name: 'Dr. Ashish Verma', spec: 'Pediatric Surgeon', qual: 'MBBS, MS, MCh (Paediatric Surgery)', exp: '16', days: ['Tue','Thu','Sat'], timeStart: '09:00', timeEnd: '13:00', fee: '1800' },
    { name: 'Dr. Ritu Arora', spec: 'Haematologist', qual: 'MBBS, MD (Haematology)', exp: '11', days: ['Mon','Tue','Thu','Fri'], timeStart: '11:00', timeEnd: '16:00', fee: '1400' },
  ],
  'mock_5': [ // Medanta – Heart Institute, Liver Transplant, Orthopedics
    { name: 'Dr. Naresh Trehan', spec: 'Cardiothoracic Surgeon', qual: 'MBBS, FRCS (Cardiothoracic)', exp: '40', days: ['Mon','Wed','Fri'], timeStart: '09:00', timeEnd: '13:00', fee: '3000' },
    { name: 'Dr. A. S. Soin', spec: 'Liver Transplant Surgeon', qual: 'MBBS, FRCS, MCh (HPB)', exp: '28', days: ['Tue','Thu','Sat'], timeStart: '10:00', timeEnd: '14:00', fee: '3500' },
    { name: 'Dr. Bhavuk Garg', spec: 'Orthopedic Surgeon', qual: 'MBBS, MS (Ortho), FICS', exp: '18', days: ['Mon','Tue','Thu','Fri'], timeStart: '08:00', timeEnd: '13:00', fee: '1800' },
    { name: 'Dr. Manisha Ghei', spec: 'Neurologist', qual: 'MBBS, MD, DM (Neurology)', exp: '16', days: ['Mon','Wed','Fri','Sat'], timeStart: '11:00', timeEnd: '15:00', fee: '1500' },
  ],
  'mock_7': [ // Ruby Hall Clinic – Cardiology, Nephrology, Oncology
    { name: 'Dr. Bhushan Kulkarni', spec: 'Cardiologist', qual: 'MBBS, DM (Cardiology), FACC', exp: '20', days: ['Mon','Tue','Wed','Thu','Fri'], timeStart: '09:00', timeEnd: '13:00', fee: '1400' },
    { name: 'Dr. Rekha Kher', spec: 'Nephrologist', qual: 'MBBS, MD, DM (Nephrology)', exp: '17', days: ['Mon','Wed','Fri'], timeStart: '10:00', timeEnd: '14:00', fee: '1300' },
    { name: 'Dr. Chetan Desai', spec: 'Medical Oncologist', qual: 'MBBS, MD (Oncology)', exp: '14', days: ['Tue','Thu','Sat'], timeStart: '11:00', timeEnd: '16:00', fee: '1600' },
    { name: 'Dr. Priya Walke', spec: 'Cardiac Electrophysiologist', qual: 'MBBS, DM, Fellowship EP', exp: '10', days: ['Mon','Tue','Thu','Fri'], timeStart: '08:00', timeEnd: '12:00', fee: '1700' },
  ],
  'mock_8': [ // Sahyadri – Bone Marrow Transplant, Cancer Care, Neurology
    { name: 'Dr. Shashank Joshi', spec: 'Haematologist & BMT', qual: 'MBBS, MD, DM (Haematology)', exp: '18', days: ['Mon','Tue','Wed','Thu','Fri'], timeStart: '09:00', timeEnd: '14:00', fee: '1500' },
    { name: 'Dr. Tanvir Patel', spec: 'Neuro-oncologist', qual: 'MBBS, MD, DNB (Neurology)', exp: '14', days: ['Mon','Wed','Fri','Sat'], timeStart: '10:00', timeEnd: '15:00', fee: '1400' },
    { name: 'Dr. Ashwini Bapat', spec: 'Radiation Oncologist', qual: 'MBBS, MD (Radiation Oncology)', exp: '12', days: ['Tue','Thu','Sat'], timeStart: '11:00', timeEnd: '16:00', fee: '1600' },
    { name: 'Dr. Nilesh Mundhe', spec: 'Neurologist', qual: 'MBBS, MD (Neurology)', exp: '10', days: ['Mon','Tue','Thu','Fri'], timeStart: '08:00', timeEnd: '12:00', fee: '1200' },
  ],
  'mock_9': [ // Jehangir Hospital – General Surgery, Orthopedics, Gynecology
    { name: 'Dr. Girish Paranjpe', spec: 'General & Laparoscopic Surgeon', qual: 'MBBS, MS (Gen Surgery)', exp: '22', days: ['Mon','Tue','Wed','Thu','Fri'], timeStart: '09:00', timeEnd: '13:00', fee: '1000' },
    { name: 'Dr. Shalaka Kadam', spec: 'Gynecologist & Obstetrician', qual: 'MBBS, MS (Obs & Gynae)', exp: '15', days: ['Mon','Wed','Fri','Sat'], timeStart: '10:00', timeEnd: '14:00', fee: '900' },
    { name: 'Dr. Prakash Naik', spec: 'Orthopedic Surgeon', qual: 'MBBS, MS (Ortho)', exp: '18', days: ['Tue','Thu','Sat'], timeStart: '08:00', timeEnd: '12:00', fee: '1100' },
    { name: 'Dr. Seema Rane', spec: 'Diabetologist', qual: 'MBBS, MD (Medicine)', exp: '12', days: ['Mon','Tue','Thu','Fri'], timeStart: '11:00', timeEnd: '15:00', fee: '800' },
  ],
  'mock_10': [ // Deenanath Mangeshkar – Cardiothoracic, Liver Transplant, Pediatrics
    { name: 'Dr. Charulata Dharap', spec: 'Cardiothoracic Surgeon', qual: 'MBBS, MCh (CTVS)', exp: '24', days: ['Mon','Tue','Wed','Thu','Fri'], timeStart: '07:30', timeEnd: '12:00', fee: '2000' },
    { name: 'Dr. Bipin Vibhute', spec: 'HPB & Liver Transplant Surgeon', qual: 'MBBS, MS, MCh (HPB)', exp: '20', days: ['Mon','Wed','Fri'], timeStart: '10:00', timeEnd: '14:00', fee: '2500' },
    { name: 'Dr. Leena Joshi', spec: 'Pediatrician', qual: 'MBBS, MD (Pediatrics), DCH', exp: '16', days: ['Tue','Thu','Sat'], timeStart: '11:00', timeEnd: '15:00', fee: '800' },
    { name: 'Dr. Abhijit Deshpande', spec: 'Cardiac Anesthesiologist', qual: 'MBBS, MD (Anaesthesia)', exp: '18', days: ['Mon','Tue','Thu','Fri'], timeStart: '08:00', timeEnd: '13:00', fee: '1600' },
  ],
};

// Ganga Ram uses its own pool (matched by name, not ID)
const GANGA_RAM_DOCTORS = [
  { name: 'Dr. D. S. Rana', spec: 'Cardiologist & Chairman', qual: 'MBBS, DM (Cardiology), FACC, FESC', exp: '35', days: ['Mon','Tue','Wed','Thu','Fri'], timeStart: '09:00', timeEnd: '13:00', fee: '2000' },
  { name: 'Dr. Sanjiv Saini', spec: 'Gastroenterologist', qual: 'MBBS, MD, DM (Gastroenterology)', exp: '22', days: ['Mon','Wed','Fri','Sat'], timeStart: '10:00', timeEnd: '14:00', fee: '1600' },
  { name: 'Dr. Ajay Sharma', spec: 'Neurosurgeon', qual: 'MBBS, MS, MCh (Neurosurgery)', exp: '20', days: ['Tue','Thu','Sat'], timeStart: '08:00', timeEnd: '12:00', fee: '2200' },
  { name: 'Dr. Meenakshi Wadhwa', spec: 'Rheumatologist', qual: 'MBBS, MD (Medicine), DM (Rheumatology)', exp: '16', days: ['Mon','Tue','Thu','Fri'], timeStart: '11:00', timeEnd: '15:00', fee: '1400' },
];

/**
 * Get doctor list for a hospital card shown to patients (sync fallback only).
 * Priority: live localStorage (always wins) -> per-hospital mock pool -> DEFAULT_DOCTORS.
 * NOTE: patient side uses async Firestore fetch first; this is only the sync fallback.
 */
function getDoctorsForHospital(hid, hname) {
  // Always check per-hospital localStorage key first
  if (hid) {
    try { const d = JSON.parse(localStorage.getItem('hDoctors_' + hid) || '[]'); if (d.length) return d; } catch(e) {}
  }
  // Mock pools as fallback (no phone numbers, limited doctors)
  if (isGangaRam(hname)) return GANGA_RAM_DOCTORS;
  if (HOSPITAL_DOCTORS[hid]) return HOSPITAL_DOCTORS[hid];
  return DEFAULT_DOCTORS;
}

// ══════════ DOCTORS MANAGEMENT (Hospital Side) ══════════
const DEFAULT_DOCTORS = [
  {
    name: 'Dr. Priya Sharma',
    spec: 'Cardiologist',
    qual: 'MBBS, MD (Cardiology), DM',
    phone: '+91-98765-43210',
    email: 'priya.sharma@hospital.com',
    exp: '14',
    days: ['Mon','Tue','Wed','Thu','Fri'],
    timeStart: '09:00',
    timeEnd: '13:00',
    fee: '1200'
  },
  {
    name: 'Dr. Arjun Mehta',
    spec: 'Neurologist',
    qual: 'MBBS, MD (Neurology)',
    phone: '+91-98123-45678',
    email: 'arjun.mehta@hospital.com',
    exp: '10',
    days: ['Mon','Wed','Fri','Sat'],
    timeStart: '10:00',
    timeEnd: '14:00',
    fee: '1000'
  },
  {
    name: 'Dr. Neha Kapoor',
    spec: 'Pediatrician',
    qual: 'MBBS, MD (Pediatrics)',
    phone: '+91-97654-32109',
    email: 'neha.kapoor@hospital.com',
    exp: '8',
    days: ['Tue','Thu','Sat'],
    timeStart: '11:00',
    timeEnd: '15:00',
    fee: '700'
  },
  {
    name: 'Dr. Rajesh Patel',
    spec: 'Orthopedic Surgeon',
    qual: 'MBBS, MS (Ortho), DNB',
    phone: '+91-96543-21098',
    email: 'rajesh.patel@hospital.com',
    exp: '18',
    days: ['Mon','Tue','Wed','Thu','Fri','Sat'],
    timeStart: '08:00',
    timeEnd: '12:00',
    fee: '1500'
  },
  {
    name: 'Dr. Sunita Rao',
    spec: 'Gynecologist & Obstetrician',
    qual: 'MBBS, MS (Obs & Gynae)',
    phone: '+91-95432-10987',
    email: 'sunita.rao@hospital.com',
    exp: '12',
    days: ['Mon','Wed','Thu','Sat'],
    timeStart: '14:00',
    timeEnd: '18:00',
    fee: '900'
  }
];

// hospitalDoctors is populated after login by syncHospitalDoctorsToMockPool() using the per-hospital key hDoctors_<uid>
let hospitalDoctors = [...DEFAULT_DOCTORS];

/**
 * Called after login — if the hospital is Ganga Ram (or any other hospital with a
 * dedicated mock doctor pool), sync hDoctors so the hospital side shows the right list.
 */
function syncHospitalDoctorsToMockPool() {
  if (!CU || !UD) return;

  const lsKey = 'hDoctors_' + CU.uid;

  // Always push the current live localStorage list to Firestore on login
  // so patients always see the latest doctor list (including custom-added doctors + phone numbers)
  const liveDoctors = (() => { try { return JSON.parse(localStorage.getItem(lsKey) || '[]'); } catch(e) { return []; } })();
  if (liveDoctors.length && db) {
    setDoc(doc(db, 'hospital_doctors', CU.uid), { doctors: liveDoctors, updatedAt: serverTimestamp() })
      .catch(e => console.warn('Firestore live doctor push failed:', e));
  }

  // Only seed from mock pool once — if hospital has already customised their list, don't overwrite
  const alreadySynced = localStorage.getItem('hDoctors_synced_uid');
  if (alreadySynced === CU.uid) {
    // Still load the saved list into memory
    if (liveDoctors.length) hospitalDoctors = liveDoctors;
    renderDoctorCards && renderDoctorCards();
    return;
  }

  const hname = UD.hospitalName || UD.name || '';
  let pool = null;
  if (isGangaRam(hname)) {
    pool = GANGA_RAM_DOCTORS;
  } else {
    if (HOSPITAL_DOCTORS[CU.uid]) pool = HOSPITAL_DOCTORS[CU.uid];
  }
  if (!pool) {
    // No dedicated mock pool — use whatever is stored (or DEFAULT_DOCTORS)
    if (liveDoctors.length) hospitalDoctors = liveDoctors;
    return;
  }

  hospitalDoctors = [...pool];
  localStorage.setItem(lsKey, JSON.stringify(hospitalDoctors));
  localStorage.setItem('hDoctors_synced_uid', CU.uid); // mark as synced for this account
  // Push to Firestore so patients on any device see the correct doctor list
  if (db) {
    setDoc(doc(db, 'hospital_doctors', CU.uid), { doctors: hospitalDoctors, updatedAt: serverTimestamp() })
      .catch(e => console.warn('Firestore doctor sync failed:', e));
  }
  renderDoctorCards();
}

function saveDoctorsToStorage() {
  if (CU) localStorage.setItem('hDoctors_' + CU.uid, JSON.stringify(hospitalDoctors));
  // Also persist to Firestore so patients on any device can see the live list
  if (CU && db) {
    setDoc(doc(db, 'hospital_doctors', CU.uid), { doctors: hospitalDoctors, updatedAt: serverTimestamp() })
      .catch(e => console.warn('Firestore doctor sync failed:', e));
  }
}

function openDoctorModal(idx = -1) {
  document.getElementById('doctor-edit-idx').value = idx;
  // Clear form
  ['dr-name','dr-spec','dr-qual','dr-phone','dr-email','dr-exp','dr-time-start','dr-time-end','dr-fee'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  document.querySelectorAll('#dr-days-wrap input[type=checkbox]').forEach(cb => cb.checked = false);
  // Reset photo
  document.getElementById('dr-photo-data').value = '';
  document.getElementById('dr-photo-input').value = '';
  document.getElementById('dr-photo-preview').innerHTML = '<i class="fas fa-user-md"></i>';
  document.getElementById('dr-photo-preview').style.background = 'linear-gradient(135deg,var(--primary),var(--secondary))';
  document.getElementById('dr-photo-clear').style.display = 'none';
  // Reset the "generate ID" widget — it should never pre-fill from a previous doctor
  document.getElementById('doctor-edit-doctorid').value = '';
  document.getElementById('doctor-edit-password').value = '';
  document.getElementById('dr-gen-creds-box').classList.add('hidden');

  if (idx >= 0) {
    const dr = hospitalDoctors[idx];
    document.getElementById('doctor-modal-title').textContent = 'Edit Doctor';
    document.getElementById('dr-name').value = dr.name || '';
    document.getElementById('dr-spec').value = dr.spec || '';
    document.getElementById('dr-qual').value = dr.qual || '';
    document.getElementById('dr-phone').value = dr.phone || '';
    document.getElementById('dr-email').value = dr.email || '';
    document.getElementById('dr-exp').value = dr.exp || '';
    document.getElementById('dr-time-start').value = dr.timeStart || '';
    document.getElementById('dr-time-end').value = dr.timeEnd || '';
    document.getElementById('dr-fee').value = dr.fee || '';
    if (dr.days) {
      document.querySelectorAll('#dr-days-wrap input[type=checkbox]').forEach(cb => {
        cb.checked = dr.days.includes(cb.value);
      });
    }
    // Load existing photo
    if (dr.photo) {
      document.getElementById('dr-photo-data').value = dr.photo;
      const prev = document.getElementById('dr-photo-preview');
      prev.innerHTML = '';
      prev.style.background = 'none';
      const img = document.createElement('img');
      img.src = dr.photo;
      img.style.cssText = 'width:100%;height:100%;object-fit:cover';
      prev.appendChild(img);
      document.getElementById('dr-photo-clear').style.display = 'inline-flex';
    }
  } else {
    document.getElementById('doctor-modal-title').textContent = 'Add Doctor';
  }
  const modal = document.getElementById('doctor-modal');
  modal.style.display = 'flex';
}

/* ── Doctor "View Details" (hospital portal) ── */
function openDoctorViewModal(idx) {
  const dr = hospitalDoctors[idx];
  if (!dr) return;
  const nm = dr.name || 'Doctor';
  document.getElementById('dv-name').textContent = nm;
  document.getElementById('dv-spec').textContent = [dr.spec, dr.qual].filter(Boolean).join(' · ');
  document.getElementById('dv-avatar').innerHTML = dr.photo
    ? `<div style="width:64px;height:64px;border-radius:16px;overflow:hidden;border:2px solid rgba(255,255,255,.6)"><img src="${_esc(dr.photo)}" style="width:100%;height:100%;object-fit:cover" alt="${_esc(nm)}"></div>`
    : `<div style="width:64px;height:64px;background:rgba(255,255,255,.2);border-radius:16px;display:flex;align-items:center;justify-content:center;font-size:1.6rem;font-weight:700">${_esc(nm.replace(/^dr\.?\s*/i, '').charAt(0).toUpperCase() || 'D')}</div>`;
  const timeStr = dr.timeStart && dr.timeEnd ? `${dr.timeStart} – ${dr.timeEnd}` : (dr.timeStart || dr.timeEnd || '');
  const rows = [
    ['fa-stethoscope', 'Specialization', dr.spec],
    ['fa-graduation-cap', 'Qualification', dr.qual],
    ['fa-briefcase', 'Experience', dr.exp ? dr.exp + ' years' : ''],
    ['fa-phone', 'Phone', dr.phone],
    ['fa-envelope', 'Email', dr.email],
    ['fa-rupee-sign', 'Consultation fee', dr.fee ? '₹' + dr.fee : ''],
    ['fa-calendar-alt', 'Available days', dr.days && dr.days.length ? dr.days.join(', ') : ''],
    ['fa-clock', 'Timings', timeStr],
  ];
  document.getElementById('dv-body').innerHTML = rows.map(([ic, label, val]) => `
    <div style="display:flex;gap:12px;align-items:flex-start;padding:11px 0;border-bottom:1px solid #edf1f6">
      <span style="width:34px;height:34px;border-radius:10px;background:#eff6ff;color:var(--primary);display:flex;align-items:center;justify-content:center;flex-shrink:0"><i class="fas ${ic}"></i></span>
      <div style="min-width:0"><div style="font-size:.72rem;color:var(--gray);font-weight:600;text-transform:uppercase;letter-spacing:.4px">${label}</div>
      <div style="font-weight:600;color:#1e293b;word-break:break-word">${val ? _esc(val) : '<span style="color:var(--gray);font-weight:400">Not added</span>'}</div></div>
    </div>`).join('');
  document.getElementById('dv-edit-btn').onclick = () => { closeDoctorViewModal(); openDoctorModal(idx); };
  document.getElementById('doctor-view-modal').style.display = 'flex';
}
function closeDoctorViewModal() {
  document.getElementById('doctor-view-modal').style.display = 'none';
}
window.openDoctorViewModal = openDoctorViewModal;
window.closeDoctorViewModal = closeDoctorViewModal;

function closeDoctorModal() {
  document.getElementById('doctor-modal').style.display = 'none';
}

// Generates the login credentials a hospital hands its doctor for the Doctor portal.
function generateDoctorId(name) {
  const clean = (name || 'DOC').replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 3) || 'DOC';
  return `DR-${clean}-${Math.floor(1000 + Math.random() * 9000)}`;
}
function generateDoctorPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let p = '';
  for (let i = 0; i < 8; i++) p += chars[Math.floor(Math.random() * chars.length)];
  return p;
}

// Called from the "Generate ID for Doctor" button inside the Add/Edit modal.
// Creates a fresh Doctor ID + password and shows them right there (with a Share
// button) — these are NOT shown anywhere on the doctor's public card/details.
function generateDoctorIdInModal() {
  const name = document.getElementById('dr-name').value.trim();
  if (!name) { toast("Enter the doctor's name first", 'error'); return; }
  const id = generateDoctorId(name);
  const pass = generateDoctorPassword();
  document.getElementById('doctor-edit-doctorid').value = id;
  document.getElementById('doctor-edit-password').value = pass;
  document.getElementById('dr-gen-id-text').textContent = id;
  document.getElementById('dr-gen-pass-text').textContent = pass;
  document.getElementById('dr-gen-creds-box').classList.remove('hidden');
  toast('Login ID generated! Remember to save the doctor.', 'success');
}
window.generateDoctorIdInModal = generateDoctorIdInModal;

// Shares the just-generated Doctor ID + password with the doctor (native share
// sheet on mobile, WhatsApp/clipboard fallback on desktop).
function shareDoctorCredsFromModal() {
  const id = document.getElementById('doctor-edit-doctorid').value;
  const pass = document.getElementById('doctor-edit-password').value;
  const name = document.getElementById('dr-name').value.trim() || 'Doctor';
  if (!id || !pass) { toast('Generate the ID first', 'error'); return; }
  const msg = `Hello Dr. ${name}, here are your VeraCare Doctor Portal login details:\nDoctor ID: ${id}\nPassword: ${pass}\n\nLogin at VeraCare > Login > select "Doctor" as your role.`;
  if (navigator.share) {
    navigator.share({ title: 'VeraCare Doctor Login', text: msg }).catch(() => {});
  } else if (navigator.clipboard) {
    navigator.clipboard.writeText(msg)
      .then(() => toast('Login details copied! Paste & send to the doctor (WhatsApp, SMS, etc.)', 'success'))
      .catch(() => window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank'));
  } else {
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
  }
}
window.shareDoctorCredsFromModal = shareDoctorCredsFromModal;

function saveDoctor() {
  const name = document.getElementById('dr-name').value.trim();
  const spec = document.getElementById('dr-spec').value.trim();
  const phone = document.getElementById('dr-phone').value.trim();
  if (!name || !spec || !phone) {
    toast('Please fill in Name, Specialization and Phone', 'error');
    return;
  }
  const days = [...document.querySelectorAll('#dr-days-wrap input[type=checkbox]:checked')].map(cb => cb.value);
  const doctor = {
    name, spec,
    qual: document.getElementById('dr-qual').value.trim(),
    phone,
    email: document.getElementById('dr-email').value.trim(),
    exp: document.getElementById('dr-exp').value.trim(),
    days,
    timeStart: document.getElementById('dr-time-start').value,
    timeEnd: document.getElementById('dr-time-end').value,
    fee: document.getElementById('dr-fee').value.trim(),
    photo: document.getElementById('dr-photo-data').value || ''
  };
  // If "Generate ID for Doctor" was clicked in this modal session, use that ID/password.
  const genId = document.getElementById('doctor-edit-doctorid').value;
  const genPass = document.getElementById('doctor-edit-password').value;

  const idx = parseInt(document.getElementById('doctor-edit-idx').value);
  if (idx >= 0) {
    // Prefer a freshly generated ID/password; otherwise keep the doctor's existing ones.
    doctor.doctorId = genId || hospitalDoctors[idx].doctorId || generateDoctorId(name);
    doctor.password = genPass || hospitalDoctors[idx].password || generateDoctorPassword();
    hospitalDoctors[idx] = doctor;
    toast('Doctor updated!', 'success');
  } else {
    doctor.doctorId = genId || generateDoctorId(name);
    doctor.password = genPass || generateDoctorPassword();
    hospitalDoctors.push(doctor);
    toast(`Doctor added! Share Doctor ID "${doctor.doctorId}" and the password with the doctor so they can log in.`, 'success');
  }
  saveDoctorsToStorage();
  renderDoctorCards();
  closeDoctorModal();
}

function regenerateDoctorPassword(idx) {
  if (!hospitalDoctors[idx]) return;
  if (!confirm('Generate a new password for this doctor? Their old password will stop working.')) return;
  hospitalDoctors[idx].password = generateDoctorPassword();
  saveDoctorsToStorage();
  renderDoctorCards();
  toast('New password generated', 'success');
}
window.regenerateDoctorPassword = regenerateDoctorPassword;

function toggleDoctorCreds(idx) {
  const el = document.getElementById('dr-creds-' + idx);
  if (el) el.classList.toggle('hidden');
}
window.toggleDoctorCreds = toggleDoctorCreds;

function deleteDoctor(idx) {
  if (!confirm('Remove this doctor?')) return;
  hospitalDoctors.splice(idx, 1);
  saveDoctorsToStorage();
  renderDoctorCards();
  toast('Doctor removed', 'info');
}

// Photo preview helpers
function previewDoctorPhoto(input) {
  const file = input.files[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) { toast('Photo must be under 2 MB', 'error'); input.value = ''; return; }
  const reader = new FileReader();
  reader.onload = function(e) {
    const data = e.target.result;
    document.getElementById('dr-photo-data').value = data;
    const prev = document.getElementById('dr-photo-preview');
    prev.innerHTML = '';
    prev.style.background = 'none';
    const img = document.createElement('img');
    img.src = data;
    img.style.cssText = 'width:100%;height:100%;object-fit:cover';
    prev.appendChild(img);
    document.getElementById('dr-photo-clear').style.display = 'inline-flex';
  };
  reader.readAsDataURL(file);
}
function clearDoctorPhoto() {
  document.getElementById('dr-photo-data').value = '';
  document.getElementById('dr-photo-input').value = '';
  const prev = document.getElementById('dr-photo-preview');
  prev.innerHTML = '<i class="fas fa-user-md"></i>';
  prev.style.background = 'linear-gradient(135deg,var(--primary),var(--secondary))';
  document.getElementById('dr-photo-clear').style.display = 'none';
}
window.previewDoctorPhoto = previewDoctorPhoto;
window.clearDoctorPhoto   = clearDoctorPhoto;

// Expose doctor functions globally so onclick="" HTML attributes can reach them
// (they would otherwise be scoped inside <script type="module">)
window.openDoctorModal    = openDoctorModal;
window.closeDoctorModal   = closeDoctorModal;
window.saveDoctor         = saveDoctor;
window.deleteDoctor       = deleteDoctor;
window.openDrProfileModal = openDrProfileModal;
window.closeDrProfileModal= closeDrProfileModal;

function renderDoctorCards() {
  const grid = document.getElementById('h-doctors-grid');
  if (!grid) return;
  if (!hospitalDoctors.length) {
    grid.innerHTML = '<p style="color:var(--gray);text-align:center;padding:32px">No doctors added yet. Click <strong>Add Doctor</strong> to get started.</p>';
    return;
  }
  grid.innerHTML = '';
  hospitalDoctors.forEach((dr, idx) => {
    const card = document.createElement('div');
    card.style.cssText = 'background:#fff;border-radius:14px;padding:20px 24px;box-shadow:0 4px 12px rgba(0,0,0,.06);border-left:5px solid var(--secondary);display:flex;gap:18px;align-items:flex-start';
    const timeStr = dr.timeStart && dr.timeEnd ? `${dr.timeStart} – ${dr.timeEnd}` : (dr.timeStart || dr.timeEnd || 'N/A');
    const daysStr = dr.days && dr.days.length ? dr.days.join(', ') : 'N/A';
    const avatarHosp = dr.photo
      ? `<div style="width:52px;height:52px;border-radius:14px;overflow:hidden;flex-shrink:0;border:2px solid var(--gray-light)"><img src="${dr.photo}" style="width:100%;height:100%;object-fit:cover" alt="${dr.name}"></div>`
      : `<div style="width:52px;height:52px;background:linear-gradient(135deg,var(--primary),var(--secondary));color:#fff;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:1.3rem;font-weight:700;flex-shrink:0">${dr.name.charAt(0).toUpperCase()}</div>`;
    card.innerHTML = `
      ${avatarHosp}
      <div style="flex:1;min-width:0">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:6px;margin-bottom:8px">
          <div>
            <strong style="font-size:1rem">${dr.name}</strong>
            <span style="display:inline-block;margin-left:8px;background:#dbeafe;color:var(--primary);padding:2px 10px;border-radius:20px;font-size:.78rem;font-weight:600">${dr.spec}</span>
            ${dr.qual ? `<span style="display:inline-block;margin-left:6px;color:var(--gray);font-size:.8rem">${dr.qual}</span>` : ''}
          </div>
          <div style="display:flex;gap:8px">
            <button class="btn btn-outline btn-sm" onclick="openDoctorViewModal(${idx})"><i class="fas fa-eye"></i> View Details</button>
            <button class="btn btn-outline btn-sm" onclick="openDoctorModal(${idx})"><i class="fas fa-edit"></i> Edit</button>
            <button class="btn btn-danger btn-sm" onclick="deleteDoctor(${idx})"><i class="fas fa-trash"></i></button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px;font-size:.85rem;color:var(--gray)">
          ${dr.phone ? `<span><i class="fas fa-phone" style="color:var(--primary);width:14px"></i> ${dr.phone}</span>` : ''}
          ${dr.email ? `<span><i class="fas fa-envelope" style="color:var(--primary);width:14px"></i> ${dr.email}</span>` : ''}
          ${dr.exp ? `<span><i class="fas fa-briefcase" style="color:var(--primary);width:14px"></i> ${dr.exp} yrs exp</span>` : ''}
          ${dr.fee ? `<span><i class="fas fa-rupee-sign" style="color:var(--primary);width:14px"></i> ₹${dr.fee} consult</span>` : ''}
          <span><i class="fas fa-calendar-alt" style="color:var(--secondary);width:14px"></i> ${daysStr}</span>
          <span><i class="fas fa-clock" style="color:var(--secondary);width:14px"></i> ${timeStr}</span>
        </div>
      </div>`;
    grid.appendChild(card);
  });
}

// Render doctor cards on hospital tab switch
document.addEventListener('DOMContentLoaded', () => {
  renderDoctorCards();
});

// ══════════ HOSPITAL DETAIL PAGE (Patient Side) ══════════
// IDs that are demo/mock hospitals (not real Firebase registrations)
// These won't have Firestore doctor records — use mock pools instead.
const MOCK_HOSPITAL_IDS = new Set(['ganga_ram_mock', 'aiims_mock', 'fortis_mock', 'apollo_mock', 'max_mock', 'ruby_hall_mock', 'medanta_mock', 'kokilaben_mock', 'manipal_mock', 'narayana_mock']);

/**
 * Render the doctor list inside the patient hospital detail page.
 * Extracted into a named function so the async Firestore fetch can call it after loading.
 */
function renderPatientDoctorList(list, docs, h) {
  list.innerHTML = '';
  if (!docs || !docs.length) {
    list.innerHTML = `<div class="card" style="text-align:center;color:var(--gray);padding:32px">
      <i class="fas fa-user-md" style="font-size:2.5rem;opacity:.2;display:block;margin-bottom:12px"></i>
      <strong>No doctors listed yet</strong>
      <p style="font-size:.85rem;margin-top:6px">The hospital hasn't added doctors yet.</p>
    </div>`;
    return;
  }
  // Summary row
  const summary = document.createElement('div');
  summary.style.cssText = 'background:linear-gradient(135deg,#eff6ff,#dbeafe);border-radius:12px;padding:14px 18px;margin-bottom:18px;display:flex;align-items:center;gap:12px;border:1px solid #bfdbfe';
  summary.innerHTML = `
    <div style="width:42px;height:42px;background:var(--primary);color:#fff;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:1.2rem;flex-shrink:0"><i class="fas fa-user-md"></i></div>
    <div><strong style="color:var(--primary)">${docs.length} Doctor${docs.length>1?'s':''} Available</strong>
    <div style="font-size:.8rem;color:#3b5bdb;margin-top:2px">Book an appointment with your preferred specialist</div></div>`;
  list.appendChild(summary);

  docs.forEach((dr, idx) => {
    const timeStr = dr.timeStart && dr.timeEnd
      ? formatTime(dr.timeStart) + ' – ' + formatTime(dr.timeEnd)
      : (dr.timeStart ? formatTime(dr.timeStart) : 'N/A');
    const daysStr = dr.days && dr.days.length ? dr.days.join(', ') : 'All days';
    const colors = ['#7c3aed','#059669','#dc2626','#d97706','#2563eb'];
    const color = colors[idx % colors.length];
    const card = document.createElement('div');
    card.style.cssText = 'background:#fff;border-radius:16px;box-shadow:0 4px 16px rgba(0,0,0,.07);margin-bottom:16px;overflow:hidden;border:1px solid #e2e8f0';
    card.innerHTML = `
      <div style="background:linear-gradient(135deg,${color}18,${color}08);padding:18px 20px;border-bottom:1px solid ${color}22;display:flex;gap:16px;align-items:flex-start">
        ${dr.photo ? `<div style="width:56px;height:56px;border-radius:14px;overflow:hidden;flex-shrink:0;border:2px solid ${color}44"><img src="${dr.photo}" style="width:100%;height:100%;object-fit:cover" alt="${dr.name}"></div>` : `<div style="width:56px;height:56px;background:${color};color:#fff;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:1.4rem;font-weight:800;flex-shrink:0">${dr.name.charAt(0)}</div>`}
        <div style="flex:1;min-width:0">
          <div style="font-size:1.02rem;font-weight:700;color:#1e293b;margin-bottom:4px">${dr.name}</div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span style="background:${color};color:#fff;padding:3px 12px;border-radius:20px;font-size:.75rem;font-weight:700">${dr.spec}</span>
            ${dr.qual ? `<span style="color:var(--gray);font-size:.8rem">${dr.qual}</span>` : ''}
          </div>
        </div>
        ${dr.fee ? `<div style="text-align:right;flex-shrink:0"><div style="font-size:1.05rem;font-weight:800;color:${color}">₹${dr.fee}</div><div style="font-size:.7rem;color:var(--gray)">per consult</div></div>` : ''}
      </div>
      <div style="padding:16px 20px">
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;margin-bottom:14px">
          ${dr.exp ? `<div style="background:#f8fafc;border-radius:10px;padding:10px 12px">
            <div style="font-size:.7rem;color:var(--gray);font-weight:600;text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px"><i class="fas fa-award" style="color:${color}"></i> Experience</div>
            <div style="font-weight:700;color:#1e293b;font-size:.9rem">${dr.exp} Years</div>
          </div>` : ''}
          <div style="background:#f8fafc;border-radius:10px;padding:10px 12px">
            <div style="font-size:.7rem;color:var(--gray);font-weight:600;text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px"><i class="fas fa-calendar-alt" style="color:${color}"></i> Available Days</div>
            <div style="font-weight:700;color:#1e293b;font-size:.9rem">${daysStr}</div>
          </div>
          <div style="background:#f8fafc;border-radius:10px;padding:10px 12px">
            <div style="font-size:.7rem;color:var(--gray);font-weight:600;text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px"><i class="fas fa-clock" style="color:${color}"></i> Timing</div>
            <div style="font-weight:700;color:#1e293b;font-size:.9rem">${timeStr}</div>
          </div>
          ${dr.phone ? `<div style="background:#f8fafc;border-radius:10px;padding:10px 12px">
            <div style="font-size:.7rem;color:var(--gray);font-weight:600;text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px"><i class="fas fa-phone" style="color:${color}"></i> Contact</div>
            <div style="font-weight:700;color:#1e293b;font-size:.9rem">${dr.phone}</div>
          </div>` : ''}
          ${dr.email ? `<div style="background:#f8fafc;border-radius:10px;padding:10px 12px">
            <div style="font-size:.7rem;color:var(--gray);font-weight:600;text-transform:uppercase;letter-spacing:.4px;margin-bottom:3px"><i class="fas fa-envelope" style="color:${color}"></i> Email</div>
            <div style="font-weight:700;color:#1e293b;font-size:.9rem;word-break:break-all">${dr.email}</div>
          </div>` : ''}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button data-action="book" data-hospid="${h.id}" style="background:${color};color:#fff;border:none;border-radius:8px;padding:9px 16px;font-size:.84rem;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px"><i class="fas fa-calendar-check"></i> Book</button>
          <button data-action="profile" data-dridx="${idx}" style="background:#f1f5f9;color:var(--primary);border:1.5px solid var(--primary);border-radius:8px;padding:9px 15px;font-size:.84rem;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px"><i class="fas fa-id-card"></i> View Profile</button>
          <button data-action="rate" data-dridx="${idx}" style="background:#fff7ed;color:#d97706;border:1.5px solid #f59e0b55;border-radius:8px;padding:9px 15px;font-size:.84rem;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px"><i class="fas fa-star"></i> Rate & Review</button>
          ${dr.phone ? `<a href="tel:${dr.phone}" style="background:#f8fafc;color:#475569;border:1px solid #e2e8f0;border-radius:8px;padding:9px 13px;font-size:.84rem;font-weight:600;cursor:pointer;text-decoration:none;display:flex;align-items:center;gap:6px"><i class="fas fa-phone"></i> Call</a>` : ''}
        </div>
      </div>`;
    list.appendChild(card);
  });

  // Store for data-action delegation
  window._patDocs = docs;
  window._patHosp = h;

  // Event delegation on list
  list.addEventListener('click', function(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'book') {
      const hid = btn.dataset.hospid;
      closeHospitalDetail();
      document.getElementById('book-hosp').value = hid;
      switchTab('patient','p-booking');
    } else if (action === 'profile') {
      const di = parseInt(btn.dataset.dridx, 10);
      openDrProfileModal(window._patDocs[di], window._patHosp);
    } else if (action === 'rate') {
      const di = parseInt(btn.dataset.dridx, 10);
      openDrRateModal(window._patDocs[di], di);
    }
  });
}

let _currentHospDetailData = null;

function openHospitalDetail(h) {
  _currentHospDetailData = h;
  document.getElementById('hd-page-title').textContent = h.hospitalName || h.name || 'Hospital Details';
  document.getElementById('hd-avatar').textContent = (h.hospitalName || 'H').charAt(0);
  { const vt = document.getElementById('hd-valid-till'); if (vt) vt.textContent = h.verifiedAt ? ('Verified on ' + new Date(h.verifiedAt).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}) + (h.validUntil ? ' · valid till ' + new Date(h.validUntil).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}) : '')) : ''; }
  document.getElementById('hd-name-title').textContent = h.hospitalName || h.name || '';
  document.getElementById('hd-address').textContent = h.address || 'N/A';
  document.getElementById('hd-specialties').textContent = h.specialties || 'N/A';
  document.getElementById('hd-hours-info').textContent = h.hours || 'N/A';
  document.getElementById('hd-phone-info').textContent = h.contact || '';
  document.getElementById('hd-phone-row').style.display = h.contact ? 'flex' : 'none';
  document.getElementById('hd-email-info').textContent = h.email || '';
  document.getElementById('hd-email-row').style.display = h.email ? 'flex' : 'none';
  const descWrap = document.getElementById('hd-desc-wrap');
  if (h.description) { descWrap.style.display = 'block'; descWrap.textContent = h.description; } else { descWrap.style.display = 'none'; }

  try { window.renderHospDetailBedsBlood && window.renderHospDetailBedsBlood(h); } catch (e) { console.warn('beds/blood render failed', e); }

  document.getElementById('hd-btn-book').onclick = () => {
    closeHospitalDetail();
    document.getElementById('book-hosp').value = h.id;
    switchTab('patient', 'p-booking');
  };
  document.getElementById('hd-btn-query').onclick = () => {
    closeHospitalDetail();
    switchTab('patient', 'p-queries');
    setTimeout(() => openChat(h.id, h.hospitalName || h.name), 400);
  };
  const callBtn = document.getElementById('hd-btn-call');
  if (h.contact) { callBtn.style.display = 'inline-flex'; callBtn.setAttribute('href', 'tel:' + h.contact); } else { callBtn.style.display = 'none'; }

  // Load doctors — try Firestore first for real hospitals, fall back to mock pools
  const list = document.getElementById('hd-doctors-list');
  list.innerHTML = '<div style="text-align:center;padding:32px;color:var(--gray)"><i class="fas fa-spinner fa-spin" style="font-size:1.5rem"></i><p style="margin-top:8px">Loading doctors…</p></div>';

  async function loadAndRenderDoctors() {
    let docs = null;
    // Check Firestore first (works for any real registered hospital)
    if (db && h.id && !MOCK_HOSPITAL_IDS.has(h.id)) {
      try {
        const snap = await getDoc(doc(db, 'hospital_doctors', h.id));
        if (snap.exists() && snap.data().doctors && snap.data().doctors.length) {
          docs = snap.data().doctors;
        }
      } catch(e) { console.warn('Firestore doctor fetch failed:', e); }
    }
    // Fallback to mock pools / localStorage
    if (!docs) docs = getDoctorsForHospital(h.id, h.hospitalName || h.name || '');
    renderPatientDoctorList(list, docs, h);
  }
  loadAndRenderDoctors();

  document.getElementById('p-hospitals').style.display = 'none';
  // Hide all patient dash-content tabs, then show detail (without changing bnav active)
  document.querySelectorAll('#page-patient .dash-content').forEach(d => {
    d.classList.remove('active');
    d.style.display = 'none';
  });
  document.getElementById('p-hosp-detail').style.display = 'block';
  // Keep "Hospitals" highlighted in the nav
  document.querySelectorAll('#page-patient .bnav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === 'p-hospitals'));
  window.scrollTo(0, 0);
}

function formatTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 || 12;
  return `${hr}:${String(m).padStart(2,'0')} ${ampm}`;
}

function closeHospitalDetail() {
  document.getElementById('p-hosp-detail').style.display = 'none';
  // Properly restore p-hospitals as active tab
  document.querySelectorAll('#page-patient .dash-content').forEach(d => { d.classList.remove('active'); d.style.display = ''; });
  const hospTab = document.getElementById('p-hospitals');
  hospTab.classList.add('active');
  hospTab.style.display = '';
  document.querySelectorAll('#page-patient .bnav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === 'p-hospitals'));
  window.scrollTo(0, 0);
}
window.closeHospitalDetail = closeHospitalDetail;
window.openHospitalDetail = openHospitalDetail;
