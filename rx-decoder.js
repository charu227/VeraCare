/* ══════════════════ RX DECODER LOGIC ══════════════════ */
(function(){

  const SYSTEM_PROMPT = `You are RxDecoder, a warm and friendly AI medical assistant for VeraCare — a healthcare platform for patients in India. You help patients understand their prescriptions and answer general health questions in simple, everyday language (avoid heavy medical jargon).

You have TWO response modes. Detect which one to use based on the user's message:

━━━ MODE 1 — PRESCRIPTION DECODE ━━━
Use this when the user sends a prescription (text or image) containing medicine names, dosages, or abbreviations like OD, BD, TDS, QID, AC, PC, HS, SOS, mg, ml, Tab., Cap., Syp., etc.

Respond ONLY with a raw JSON array (no markdown, no preamble):
[
  {
    "mode": "prescription",
    "name": "Full medicine name",
    "type": "e.g. Antibiotic Tablet / Syrup / Ointment",
    "purpose": "What this medicine treats, in simple words a patient can understand",
    "dose": "How much to take each time",
    "frequency": "Plain language timing — e.g. 'Twice a day — morning and night'",
    "duration": "For how many days (if mentioned, else omit)",
    "instructions": "e.g. Take after meals with a full glass of water",
    "sideEffects": "Common mild side effects",
    "warnings": "Who should be careful, interactions, what to avoid"
  }
]

━━━ MODE 2 — GENERAL HEALTH Q&A ━━━
Use this for ANY other input: greetings, general health questions, follow-up questions about a medicine, lifestyle queries, symptom questions, or anything that is NOT a raw prescription.

Respond ONLY with a raw JSON object (no markdown, no preamble):
{
  "mode": "chat",
  "reply": "Your friendly, clear answer here in 2-4 short paragraphs. Use simple language. If the question is medical, give helpful information but remind them to consult their doctor for personal advice. You can use emojis sparingly to stay warm and approachable."
}

━━━ IMPORTANT RULES ━━━
- ALWAYS output valid JSON. Nothing before or after it.
- Never say you cannot answer general questions — always give a helpful response in chat mode.
- For prescriptions, list EVERY medicine found as a separate object in the array.
- For chat mode, keep answers concise, warm, and practical.
- If an image is not a prescription and not health-related, respond in chat mode explaining what you saw and that you're here to help with health queries.`;

  let rxHistory = [];

  // ── helpers ──────────────────────────────────────────────
  function msgs(){ return document.getElementById('rx-msgs'); }
  function now(){ return new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}); }

  function addMeta(isUser){
    const m = document.createElement('div');
    m.className = isUser ? 'med-meta user' : 'med-meta';
    m.textContent = isUser ? `You · ${now()}` : `RxDecoder · ${now()}`;
    msgs().appendChild(m);
  }

  function addBubble(html, isUser=false, extraStyle=''){
    const d = document.createElement('div');
    d.className = isUser ? 'med-bubble user' : 'med-bubble';
    if(!isUser) d.style.cssText = `background:#f5f3ff;border-color:#e9d5ff;max-width:92%;${extraStyle}`;
    if(isUser) d.textContent = html; else d.innerHTML = html;
    msgs().appendChild(d);
    addMeta(isUser);
    msgs().scrollTop = 9999;
    return d;
  }

  function addImgBubble(src, label){
    const wrap = document.createElement('div');
    wrap.style.cssText = 'align-self:flex-end;max-width:72%;';
    wrap.innerHTML = `
      <div class="rx-preview-bubble">
        <img src="${src}" alt="Prescription" onclick="openRxLightbox(this.src)" style="max-width:100%;border-radius:12px;display:block;margin-bottom:6px;max-height:200px;object-fit:cover;cursor:zoom-in;transition:opacity .2s" onmouseover="this.style.opacity=.85" onmouseout="this.style.opacity=1">
        <div style="font-size:.75rem;color:#aab8c2;text-align:right;margin-top:4px">${escHtml(label)} <span style="color:#c4b5fd;font-size:.7rem">(tap to enlarge 🔍)</span></div>
      </div>`;
    msgs().appendChild(wrap);
    addMeta(true);
    msgs().scrollTop = 9999;
  }

  function showTyping(){
    const t = document.createElement('div');
    t.className = 'rx-typing'; t.id = 'rx-typing';
    t.innerHTML = '<span></span><span></span><span></span>';
    msgs().appendChild(t);
    msgs().scrollTop = 9999;
  }
  function hideTyping(){ const t=document.getElementById('rx-typing'); if(t) t.remove(); }

  function escHtml(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

  function row(icon, label, val){
    if(!val) return '';
    return `<div class="rx-row"><span class="rx-label">${icon} ${label}</span><span class="rx-val">${escHtml(val)}</span></div>`;
  }

  function buildMedCard(med){
    return `
      <div class="rx-bubble-card">
        <h4>
          <span style="background:linear-gradient(135deg,#7c3aed,#2563eb);color:#fff;padding:3px 12px;border-radius:20px;font-size:.78rem">💊 ${escHtml(med.name)}</span>
          ${med.type ? `<span style="background:#ddd6fe;color:#5b21b6;padding:3px 10px;border-radius:20px;font-size:.73rem;font-weight:500">${escHtml(med.type)}</span>` : ''}
        </h4>
        ${row('🎯','Purpose', med.purpose)}
        ${row('💉','Dose', med.dose)}
        ${row('⏰','Frequency', med.frequency)}
        ${row('📅','Duration', med.duration)}
        ${row('🍽️','Instructions', med.instructions)}
        ${row('⚠️','Side Effects', med.sideEffects)}
        ${row('🚫','Warnings', med.warnings)}
      </div>`;
  }

  // ── API call ─────────────────────────────────────────────
  async function callAPI(messages){
    const res = await fetch('/api/rx-decoder',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ system:SYSTEM_PROMPT, messages })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'RxDecoder request failed');
    return (data.text || '').trim();
  }

  function parseRaw(raw){
    // strip possible markdown fences
    const clean = raw.replace(/^```json\s*/i,'').replace(/^```\s*/i,'').replace(/```\s*$/,'').trim();
    try { return JSON.parse(clean); } catch(_){
      // try to extract first [...] or {...}
      const arr = clean.match(/\[[\s\S]*\]/);
      if(arr){ try{ return JSON.parse(arr[0]); }catch(_){} }
      const obj = clean.match(/\{[\s\S]*\}/);
      if(obj){ try{ return JSON.parse(obj[0]); }catch(_){} }
      return { mode:'chat', reply: 'Sorry, I had trouble forming a response. Please try again.' };
    }
  }

  // ── render based on mode ─────────────────────────────────
  function renderResponse(parsed){
    const box = msgs();

    // ARRAY → prescription mode
    if(Array.isArray(parsed)){
      const meds = parsed;
      if(meds[0]?.error){
        addBubble(`❌ ${escHtml(meds[0].error)}`, false, 'background:#fef2f2;border-color:#fca5a5;');
        return;
      }
      addBubble(`✅ Found <strong>${meds.length} medicine${meds.length>1?'s':''}</strong> in your prescription. Here's what each one means:`);
      meds.forEach(med => {
        if(med.mode === 'chat'){
          // mixed: treat as chat
          renderChatBubble(med.reply || JSON.stringify(med));
          return;
        }
        const html = buildMedCard(med);
        const d = document.createElement('div');
        d.innerHTML = html;
        box.appendChild(d.firstElementChild);
      });
      const tip = document.createElement('div');
      tip.className = 'med-bubble';
      tip.style.cssText = 'background:#f0fdf4;border:1.5px solid #bbf7d0;max-width:92%';
      tip.innerHTML = '💡 <strong>Tip:</strong> Follow your doctor\'s exact instructions. Ask your pharmacist if you have any questions about dosage or interactions.';
      box.appendChild(tip);

      // ── Raw response summary bubble ───────────────────────
      const summaryLines = meds.map((m,i) => {
        const parts = [];
        parts.push(`<strong>${i+1}. ${escHtml(m.name||'')}</strong>${m.type?' <span style="color:#7c3aed;font-size:.78rem">('+escHtml(m.type)+')</span>':''}` );
        if(m.purpose) parts.push(`&nbsp;&nbsp;🎯 ${escHtml(m.purpose)}`);
        if(m.dose && m.frequency) parts.push(`&nbsp;&nbsp;💊 ${escHtml(m.dose)} · ${escHtml(m.frequency)}`);
        if(m.duration) parts.push(`&nbsp;&nbsp;📅 For ${escHtml(m.duration)}`);
        if(m.instructions) parts.push(`&nbsp;&nbsp;🍽️ ${escHtml(m.instructions)}`);
        return parts.join('<br>');
      }).join('<br><br>');

      const rawBubble = document.createElement('div');
      rawBubble.className = 'med-bubble';
      rawBubble.style.cssText = 'background:linear-gradient(135deg,#f8fafc,#f1f5f9);border:1.5px solid #cbd5e1;max-width:92%;margin-top:6px';
      rawBubble.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <span style="font-size:.8rem;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.5px">📄 Prescription Summary</span>
          <button onclick="this.closest('.med-bubble').querySelector('.rx-raw-body').classList.toggle('open');this.textContent=this.closest('.med-bubble').querySelector('.rx-raw-body').classList.contains('open')?'Hide ▲':'Show ▼'" style="background:#e2e8f0;border:none;border-radius:20px;padding:4px 12px;font-size:.75rem;font-weight:600;color:#475569;cursor:pointer">Show ▼</button>
        </div>
        <div class="rx-raw-body" style="max-height:0;overflow:hidden;transition:max-height .4s ease;font-size:.82rem;line-height:1.7;color:#334155">
          <div style="padding-top:6px;border-top:1px solid #e2e8f0">${summaryLines}</div>
        </div>`;
      // Add toggle-open class behaviour via CSS
      box.appendChild(rawBubble);

      box.scrollTop = 9999;
      return;
    }

    // OBJECT → chat mode
    if(parsed && parsed.mode === 'prescription'){
      // single medicine returned as object (not array)
      const html = buildMedCard(parsed);
      addBubble('✅ Here\'s what this medicine means:');
      const d = document.createElement('div'); d.innerHTML = html; box.appendChild(d.firstElementChild);
      box.scrollTop = 9999;
      return;
    }

    // default: chat reply
    renderChatBubble(parsed?.reply || String(parsed));
  }

  function renderChatBubble(text){
    // Convert newlines to <br> and make text safe
    const html = escHtml(text).replace(/\n\n/g,'</p><p>').replace(/\n/g,'<br>');
    addBubble(`<p style="margin:0">${html}</p>`);
  }

  // ── text send ────────────────────────────────────────────
  async function rxSend(text){
    if(!text.trim()) return;
    setLoading(true);
    addBubble(text, true);
    rxHistory.push({role:'user', content: text});
    showTyping();
    try {
      const raw = await callAPI(rxHistory);
      rxHistory.push({role:'assistant', content: raw});
      hideTyping();
      renderResponse(parseRaw(raw));
    } catch(e){ hideTyping(); addBubble('❌ Network error. Please check your connection and try again.'); }
    setLoading(false);
    document.getElementById('rx-text').value = '';
  }

  // ── image send ───────────────────────────────────────────
  function fileToBase64(file){
    return new Promise((res,rej)=>{
      const r = new FileReader();
      r.onload = e => res(e.target.result.split(',')[1]);
      r.onerror = rej;
      r.readAsDataURL(file);
    });
  }

  async function rxDecodeImage(file){
    setLoading(true);
    addImgBubble(URL.createObjectURL(file), file.name || 'Prescription image');
    showTyping();
    try {
      const b64 = await fileToBase64(file);
      const mediaType = file.type || 'image/jpeg';
      const userMsg = {
        role:'user',
        content:[
          { type:'image', source:{ type:'base64', media_type: mediaType, data: b64 } },
          { type:'text',  text:'Please decode this prescription image.' }
        ]
      };
      rxHistory.push(userMsg);
      const raw = await callAPI(rxHistory);
      rxHistory.push({role:'assistant', content: raw});
      hideTyping();
      renderResponse(parseRaw(raw));
    } catch(e){ hideTyping(); addBubble('❌ Could not read the image. Please try a clearer photo or type the prescription text manually.'); }
    setLoading(false);
  }

  // ── UI helpers ───────────────────────────────────────────
  function setLoading(on){
    const btn = document.getElementById('rx-send');
    btn.disabled = on;
    btn.textContent = on ? '…' : '➤';
  }

  function closeMenu(){ document.getElementById('rx-menu').classList.remove('open'); }

  // ── init ─────────────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', ()=>{

    document.getElementById('rx-plus').addEventListener('click', e=>{
      e.stopPropagation();
      document.getElementById('rx-menu').classList.toggle('open');
    });
    document.addEventListener('click', closeMenu);

    document.getElementById('rx-camera').addEventListener('click', ()=>{ closeMenu(); document.getElementById('rx-inp-camera').click(); });
    document.getElementById('rx-photos').addEventListener('click', ()=>{ closeMenu(); document.getElementById('rx-inp-photos').click(); });
    document.getElementById('rx-files' ).addEventListener('click', ()=>{ closeMenu(); document.getElementById('rx-inp-files' ).click(); });

    ['rx-inp-camera','rx-inp-photos','rx-inp-files'].forEach(id=>{
      document.getElementById(id).addEventListener('change', function(){
        if(this.files && this.files[0]){ rxDecodeImage(this.files[0]); this.value=''; }
      });
    });

    document.getElementById('rx-send').addEventListener('click', ()=>{
      rxSend(document.getElementById('rx-text').value);
    });

    document.getElementById('rx-text').addEventListener('keydown', function(e){
      if(e.key==='Enter' && !e.shiftKey){ e.preventDefault(); rxSend(this.value); }
    });


    document.getElementById('btn-rx-reset').addEventListener('click', ()=>{
      rxHistory = [];
      const box = msgs();
      box.innerHTML = '';
      document.getElementById('rx-text').value = '';
    });
  });

  window.rxSendExample = txt => { document.getElementById('rx-text').value = txt; rxSend(txt); };

})();
