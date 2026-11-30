  const STAFF_KEY  = "BCOT_STAFF_RECORDS_V2";
  const DUTIES_KEY = "BCOT_DUTIES_ALL_V1";

  // Fixed justification text for all BC OT rows
  const BC_JUSTIFICATION = "Catering Prescriptions for Business Center (Private Patients)";
  // Location options for BC OT
  const BC_LOCATIONS = ["Oncology", "NSTC", "ACC"];

  // Business Center areas that can be merged into one form: BCOT, BCOT1, BCOT2.
  // The rota page passes ?area= to pre-tick one; the user can tick several.
  const BC_AREAS = ['BCOT', 'BCOT1', 'BCOT2'];
  const BC_AREA_DEFAULT = (() => {
    const a = (new URLSearchParams(location.search).get('area') || '').trim().toUpperCase();
    return BC_AREAS.includes(a) ? a : 'BCOT';
  })();
  function selectedAreas() {
    const v = [...document.querySelectorAll('.area-chk:checked')].map(c => c.value);
    return v.length ? v : [BC_AREA_DEFAULT];
  }
  const areasLabel = () => selectedAreas().join(' + ');

  // Detect BC location(s) by scanning all assigned duty names.
  // Collects every matching location across all days, then joins with "/".
  // e.g. only Oncology duties → "Oncology"
  //      only NSTC duties    → "NSTC"
  //      both present        → "Oncology/NSTC"
  function detectLocation(daysData, duties) {
    const found = new Set();
    for (const val of Object.values(daysData || {})) {
      let code = (val || '').toUpperCase();
      if (code.endsWith('_O')) code = code.slice(0, -2);
      const dutyName = (duties[code]?.name || duties[code]?.label || '').toLowerCase();
      BC_LOCATIONS.forEach(l => { if (dutyName.includes(l.toLowerCase())) found.add(l); });
    }
    // Return in BC_LOCATIONS order, joined with "/"
    return BC_LOCATIONS.filter(l => found.has(l)).join('/');
  }

  // ── Status ────────────────────────────────────────────────────────────────
  function showStatus(msg, ok=true) {
    const el=document.getElementById("statusBox");
    el.textContent=msg; el.className="status-message "+(ok?"status-ok":"status-err");
    el.style.display="block"; setTimeout(()=>el.style.display="none",4000);
  }

  // ── Firestore refs ────────────────────────────────────────────────────────
  function monthRef(key,area,docId){ return window.FB.doc(window.FB.db,'bcot_overtime_secure',key,'areas',area,'months',docId); }
  function releaseIndexRef(key,area,docId){ return window.FB.doc(window.FB.db,'bcot_overtime_secure',key,'areas',area,'release_index',docId); }
  function releaseDocRef(key,area,releaseId){ return window.FB.doc(window.FB.db,'bcot_overtime_secure',key,'areas',area,'releases',releaseId); }
  function formDataRef(key,area,docId){ return window.FB.doc(window.FB.db,'bcot_overtime_secure',key,'areas',area,'ot_form_data',docId); }

  // ── Release picker ────────────────────────────────────────────────────────
  let _selectedReleaseId = null;
  let _selectedReleaseArea = null;

  async function pickRelease() {
    const key = (window.BCOT_APP_KEY||'').trim();
    if (!key) { showStatus("config.js not found.", false); return; }
    const month = Number(document.getElementById("monthSel").value);
    const year  = Number(document.getElementById("yearSel").value) || new Date().getFullYear();
    const sel = selectedAreas();
    if (sel.length !== 1) { showStatus("Pick Release works with one area ticked. Untick the others first.", false); return; }
    const area  = sel[0];
    const docId = `${year}-${String(month).padStart(2,'0')}`;

    showStatus("Fetching releases…");
    let releases = [];
    try {
      const snap = await window.FB.getDoc(releaseIndexRef(key, area, docId));
      releases = snap.exists() ? (snap.data().releases || []) : [];
    } catch(e) { showStatus("Failed to load releases: "+(e?.message||e), false); return; }

    document.getElementById('relPickerBackdrop')?.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'relPickerBackdrop';
    backdrop.className = 'rel-modal-backdrop';
    backdrop.addEventListener('click', e => { if (e.target === backdrop) backdrop.remove(); });

    const monthName = new Date(year, month-1, 1).toLocaleString('default', {month:'long'});
    let bodyHtml = '';
    if (!releases.length) {
      bodyHtml = `<div class="rel-empty">No releases saved for ${area} — ${monthName} ${year}.<br>Save a release from the Rota page first.</div>`;
    } else {
      [...releases].reverse().forEach(r => {
        const date = r.savedAt ? new Date(r.savedAt).toLocaleString() : '—';
        const note = r.note ? `<span style="color:#374151;"> — ${r.note}</span>` : '';
        bodyHtml += `<div class="rel-item" onclick="applyRelease('${r.id}')">
          <div>
            <div class="rel-item-name">Release #${r.releaseNum} — ${area}-${monthName.slice(0,3)}</div>
            <div class="rel-item-meta">${date}${note} &nbsp;·&nbsp; ${r.staffCount||'?'} staff</div>
          </div>
          <button class="rel-item-btn">Load</button>
        </div>`;
      });
    }

    backdrop.innerHTML = `<div class="rel-modal">
      <div class="rel-modal-head">
        <span>Pick Release — ${area} / ${monthName} ${year}</span>
        <button class="rel-modal-close" onclick="document.getElementById('relPickerBackdrop').remove()">✕</button>
      </div>
      <div class="rel-modal-body">${bodyHtml}</div>
    </div>`;
    document.body.appendChild(backdrop);

    if (releases.length) showStatus('');
    else showStatus(`No releases found for ${area} ${monthName} ${year}.`, false);
  }

  async function applyRelease(releaseId) {
    document.getElementById('relPickerBackdrop')?.remove();
    _selectedReleaseId = releaseId;
    _selectedReleaseArea = selectedAreas()[0];
    await loadAndBuild();
  }

  // ── HTML helpers ──────────────────────────────────────────────────────────
  function esc(s){ return String(s||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function stripBadge(name){ return String(name||'').replace(/\s*\(\d+\)\s*$/, '').trim(); }

  function locationInputHtml(detected='') {
    // Datalist gives quick-pick suggestions; text input allows combined values like "Oncology/NSTC"
    const opts = BC_LOCATIONS.map(l => `<option value="${esc(l)}"/>`).join('');
    return `<input type="text" value="${esc(detected)}" list="bcLocList" placeholder="—"
              style="width:100%;border:none;background:transparent;font-size:11px;
                     font-family:Arial,sans-serif;outline:none;padding:0;"/>
            <datalist id="bcLocList">${opts}</datalist>`;
  }

  function tableHeaderHtml() {
    return `<table class="ot-table">
      <thead><tr>
        <th style="width:5%;">SN</th>
        <th style="width:10%;">Badge no.</th>
        <th style="width:30%;">Name</th>
        <th style="width:10%;">No. of<br>Hours</th>
        <th style="width:14%;">Location</th>
        <th style="width:31%;">Justification</th>
      </tr></thead><tbody>`;
  }

  function sigHtml(meta) {
    return `<div class="sig-wrapper">
      <div class="sig-row1">
        <div class="sig-block">
          <div class="sig-label">Requested by:</div>
          <div class="sig-line"></div>
          <div class="sig-field"><span class="sf-key">Name:</span>  <input type="text" value="${esc(meta.reqName)}"/></div>
          <div class="sig-field"><span class="sf-key">Title :</span><input type="text" value="${esc(meta.reqTitle)}"/></div>
        </div>
        <div class="sig-block">
          <div class="sig-label">Reviewed by:</div>
          <div class="sig-line"></div>
          <div class="sig-field"><span class="sf-key">Name:</span>  <input type="text" value="${esc(meta.revName)}"/></div>
          <div class="sig-field"><span class="sf-key">Title :</span><input type="text" value="${esc(meta.revTitle)}"/></div>
        </div>
      </div>
      <div class="sig-row2">
        <div class="sig-block">
          <div class="sig-label" style="text-align:center;">Approved by:</div>
          <div class="sig-line"></div>
          <div class="sig-field"><span class="sf-key">Name:</span>  <input type="text" value="${esc(meta.appName)}"/></div>
          <div class="sig-field"><span class="sf-key">Title :</span><input type="text" value="${esc(meta.appTitle)}"/></div>
        </div>
      </div>
    </div>`;
  }

  function formFooterHtml() {
    return `<div class="form-footer">
      <span class="ff-center" style="flex:1;text-align:center;">Pharmacy automated version — Business Center OT</span>
    </div>`;
  }

  // ── Summary page (last page — grand totals across all regular pages) ─────
  function summaryPageHtml(groups, meta) {
    const pages = groups.map((g, gi) => ({
      pageNum: gi + 1,
      count:   g.length,
      hours:   g.reduce((s,r) => s + r.hours, 0),
    }));
    const grandCount = pages.reduce((s,p) => s + p.count, 0);
    const grandHours = pages.reduce((s,p) => s + p.hours, 0);

    let pageRows = '';
    pages.forEach(p => {
      pageRows += `<tr>
        <td class="num" style="font-weight:600;">Page ${p.pageNum}</td>
        <td class="num">${p.count}</td>
        <td class="num">${p.hours}</td>
      </tr>`;
    });

    return `<div class="print-page">
      <div class="form-title">
        <div class="main-title" style="color:#0f766e;">Monthly Overtime Pre-Approval — Grand Summary — ${esc(meta.roleLabel||'')}</div>
        <div class="sub-title">
          King Abdulaziz Medical City<br>National Guard Health Affairs<br>Western Region
        </div>
      </div>
      <div class="meta-section">
        <div class="meta-row">
          <div class="meta-cell"><b>Department Name:</b>
            <input type="text" class="meta-val" value="${esc(meta.dept)}" readonly/>
          </div>
          <div class="meta-cell"><span>Period covered:</span>
            <input type="text" class="meta-val" value="${esc(meta.period)}" style="max-width:160px;" readonly/>
          </div>
        </div>
        <div class="meta-row">
          <div class="meta-cell"><b>Cost Center:</b>
            <input type="text" class="meta-val" value="${esc(meta.cost)}" style="max-width:180px;" readonly/>
          </div>
          <div class="meta-cell"><span>Total pages:</span>
            <span class="meta-val" style="border:none;font-weight:700;">${groups.length}</span>
          </div>
        </div>
      </div>
      <table class="ot-table" style="margin-top:10px;">
        <thead><tr>
          <th style="width:30%;">Page</th>
          <th style="width:30%;">Staff Count</th>
          <th style="width:40%;">Total Hours</th>
        </tr></thead>
        <tbody>
          ${pageRows}
          <tr class="total-row" style="background:#fef9c3;">
            <td style="text-align:center;font-weight:900;">Grand Total</td>
            <td class="num" style="font-weight:900;">${grandCount}</td>
            <td class="num" style="font-weight:900;">${grandHours}</td>
          </tr>
        </tbody>
      </table>
      ${sigHtml(meta)}
    </div>`;
  }

  // ── Per-page renderer — title/meta block + staff table (N rows) + signatures ──
  function pageHtml(group, meta, pageNum, totalPages, seqStart) {
    const pgBadge = totalPages > 1
      ? `<div style="position:absolute;top:0;right:0;font-size:9px;color:#888;font-style:italic;">Page ${pageNum} / ${totalPages}</div>`
      : '';

    let html = `<div class="print-page page-break-after">
      <div class="form-title" style="position:relative;">
        ${pgBadge}
        <div class="main-title">Monthly Overtime Pre-Approval Form — ${esc(meta.roleLabel||'')}</div>
        <div class="sub-title">
          King Abdulaziz Medical City<br>
          National Guard Health Affairs<br>
          Western Region
        </div>
      </div>
      <div class="meta-section">
        <div class="meta-row">
          <div class="meta-cell"><b>Department Name:</b>
            <input type="text" class="meta-val" ${pageNum===1?'id="deptName"':''} value="${esc(meta.dept)}"/>
          </div>
          <div class="meta-cell"><span>Period covered:</span>
            <input type="text" class="meta-val" ${pageNum===1?'id="periodCovered"':''} value="${esc(meta.period)}" style="max-width:160px;"/>
          </div>
        </div>
        <div class="meta-row">
          <div class="meta-cell"><b>Cost Center:</b>
            <input type="text" class="meta-val" ${pageNum===1?'id="costCenter"':''} value="${esc(meta.cost)}" style="max-width:180px;"/>
          </div>
          <div class="meta-cell"><span>Incharge Contact no:</span>
            <input type="text" class="meta-val" ${pageNum===1?'id="inchargeTel"':''} value="${esc(meta.tel)}" style="max-width:160px;"/>
          </div>
        </div>
      </div>`;

    html += tableHeaderHtml();

    const _PT = 'cursor:pointer;caret-color:transparent;width:100%;border:none;background:transparent;font-size:11px;font-family:Arial,sans-serif;outline:none;padding:0;';
    let seq = seqStart;
    group.forEach(r => {
      html += `<tr>
        <td class="num">${seq++}</td>
        <td class="num">${esc(r.badge)}</td>
        <td>${esc(stripBadge(r.name))}</td>
        <td class="num">${r.hours}</td>
        <td class="loc"><input type="text" class="picker-trigger" value="${esc(r.loc||'')}" placeholder="📍 Click to select…" readonly style="${_PT}"/></td>
        <td class="just"><input type="text" class="picker-trigger" value="${esc(r.just||'')}" placeholder="📋 Click to select…" readonly style="${_PT}"/></td>
      </tr>`;
    });

    // Per-page subtotal (hours only — no cost)
    const pageHours = group.reduce((s,r) => s + r.hours, 0);
    html += `<tr class="total-row">
      <td colspan="3" style="text-align:center;font-weight:700;">Total Overtime Hours/ Cost</td>
      <td class="num">${pageHours}</td>
      <td colspan="2"></td>
    </tr>`;

    html += `</tbody></table>`;
    html += sigHtml(meta);
    html += `</div>`;  // end .print-page
    return html;
  }

  // ── Main form builder with pagination ────────────────────────────────────
  function buildForm(rows, meta) {
    const wrapper = document.getElementById('formWrapper');
    const rp1 = Math.max(5, parseInt(document.getElementById('rowsPage1').value,10)||18);
    const rpN = Math.max(5, parseInt(document.getElementById('rowsPageN').value,10)||22);

    const groups = [];
    if (rows.length <= rp1) {
      groups.push(rows);
    } else {
      groups.push(rows.slice(0, rp1));
      let rem = rows.slice(rp1);
      while (rem.length) { groups.push(rem.slice(0, rpN)); rem = rem.slice(rpN); }
    }

    const totalPages = groups.length;
    let seq = 1, html = '';
    groups.forEach((group, gi) => {
      html += pageHtml(group, meta, gi+1, totalPages, seq);
      seq += group.length;
    });

    html += summaryPageHtml(groups, meta);
    html += formFooterHtml();
    wrapper.innerHTML = html;
  }

  // ── Individual sheets — one full page per staff member, same outline/signatures, no Grand Summary page ──
  function buildIndividualSheetsHtml(rows, meta) {
    let html = '';
    rows.forEach((r, i) => { html += pageHtml([r], meta, i+1, rows.length, i+1); });
    html += formFooterHtml();
    return html;
  }

  let _cachedRows = null, _cachedMeta = null;

  function printIndividualSheets() {
    if (!_cachedRows || !_cachedRows.length) {
      showStatus('Load & Build the form first.', false);
      return;
    }
    const wrapper = document.getElementById('formWrapper');
    const prevHtml = wrapper.innerHTML;
    wrapper.innerHTML = buildIndividualSheetsHtml(_cachedRows, _cachedMeta);
    window.print();
    wrapper.innerHTML = prevHtml;
  }

  // ── Form data: save/load loc+just per badge to Firestore ─────────────────
  function _snapRowSelections() {
    if (!_cachedRows) return;
    document.querySelectorAll('#formWrapper .ot-table tbody tr').forEach(tr => {
      if (tr.classList.contains('total-row')) return;
      const idx = parseInt(tr.cells[0]?.textContent || '0') - 1;
      if (!Number.isFinite(idx) || idx < 0 || idx >= _cachedRows.length) return;
      _cachedRows[idx].loc  = tr.querySelector('td.loc  .picker-trigger')?.value || '';
      _cachedRows[idx].just = tr.querySelector('td.just .picker-trigger')?.value || '';
    });
  }

  // Merge saved loc/just from every selected area (first non-empty value wins)
  async function _loadFormData(key, areas, month, year) {
    const out = {};
    const docId = `${year}-${String(month).padStart(2,'0')}`;
    for (const area of areas) {
      try {
        const snap = await window.FB.getDoc(formDataRef(key, area, docId));
        const rows = snap.exists() ? (snap.data().rows || {}) : {};
        Object.entries(rows).forEach(([badge, v]) => {
          const cur = out[badge] || { loc:'', just:'' };
          out[badge] = { loc: cur.loc || v.loc || '', just: cur.just || v.just || '' };
        });
      } catch(e) { console.warn('[BCOT] loadFormData:', e); }
    }
    return out;
  }

  function _mergeFormData(rows, savedRows) {
    if (!savedRows) return rows;
    return rows.map(r => {
      const saved = savedRows[r.badge];
      if (!saved) return r;
      return { ...r, loc: saved.loc || '', just: saved.just || '' };
    });
  }

  async function saveFormData() {
    if (!_cachedRows) { showStatus('Build the form first.', false); return; }
    const key = (window.BCOT_APP_KEY||'').trim();
    if (!key) { showStatus('config.js not found.', false); return; }
    _snapRowSelections();
    const month = Number(document.getElementById('monthSel').value);
    const year  = Number(document.getElementById('yearSel').value) || new Date().getFullYear();
    const docId = `${year}-${String(month).padStart(2,'0')}`;
    // Each row is saved under every area it belongs to
    const byArea = {};
    _cachedRows.forEach(r => {
      if (!r.badge || r.badge === '—') return;
      (r.areas || []).forEach(a => {
        (byArea[a] = byArea[a] || {})[r.badge] = { loc: r.loc || '', just: r.just || '' };
      });
    });
    try {
      showStatus('Saving to cloud…');
      // merge:true — a save only covers the currently-loaded role group's badges;
      // a plain (non-merge) setDoc would wipe out the other group's saved picks.
      for (const [a, rowsData] of Object.entries(byArea)) {
        await window.FB.setDoc(formDataRef(key, a, docId), { rows: rowsData }, { merge:true });
      }
      showStatus('Saved ✅ — other users will see this on next load.');
    } catch(e) { showStatus('Save failed: '+(e?.message||e), false); }
  }

  // ── Fetch approved extensions from Extension.html's Firestore data ───────
  async function fetchGrantedExtensions(month, year, area) {
    try {
      const key  = (window.BCOT_APP_KEY||'').trim(); if(!key) return {};
      const col  = window.FB.collection(window.FB.db,'bcot_overtime_secure',key,'ext_requests');
      const snap = await window.FB.getDocs(col);
      const map  = {};
      snap.forEach(d => {
        const r = d.data();
        if (r.status !== 'granted') return;
        if (r.month !== month || r.year !== year) return;
        if (area && area !== 'ALL' && (r.area||'').toUpperCase() !== area.toUpperCase()) return;
        (r.staffList||[]).forEach(name => { map[name] = (map[name]||0) + (r.hours||0); });
      });
      return map;
    } catch(e) { console.warn('Extension fetch failed:',e); return {}; }
  }

  // ── Load & Build ──────────────────────────────────────────────────────────
  async function loadAndBuild() {
    const key = (window.BCOT_APP_KEY||'').trim();
    if (!key) { showStatus("config.js not found.", false); return; }
    const month = Number(document.getElementById("monthSel").value);
    const year  = Number(document.getElementById("yearSel").value) || new Date().getFullYear();
    const roleFilter = document.getElementById('roleFilterSel')?.value || 'Pharmacist';
    const roleLabel   = roleFilter === 'Technician' ? 'Technicians' : 'Pharmacists';

    // Snapshot current meta/sig field values before rebuilding
    const meta = {
      dept:     document.getElementById('deptName')?.value    || 'PHARMACEUTICAL CARE SERVICES',
      period:   document.getElementById('periodCovered')?.value || '',
      cost:     document.getElementById('costCenter')?.value   || '7330',
      tel:      document.getElementById('inchargeTel')?.value  || '62998-62903',
      reqName:  document.getElementById('reqName')?.value      || 'Dr. Mohammed Aseeri',
      reqTitle: document.getElementById('reqTitle')?.value     || 'Director, Pharmaceutical Care Services',
      revName:  document.getElementById('revName')?.value      || 'Mr. Abdulaziz Alotaiby',
      revTitle: document.getElementById('revTitle')?.value     || 'Claim Section (IP.OP.ER), Business Center WR',
      appName:  document.getElementById('appName')?.value      || 'Mr. Saeed Al Muosa',
      appTitle: document.getElementById('appTitle')?.value     || 'Director, Operations, Business Center WR',
      roleLabel,
    };

    showStatus("Loading from cloud…");
    const areas = selectedAreas();
    const payloads = {};   // area -> payload
    try {
      const docId = `${year}-${String(month).padStart(2,'0')}`;
      for (const area of areas) {
        if (_selectedReleaseId && area === _selectedReleaseArea) {
          const snap = await window.FB.getDoc(releaseDocRef(key, area, _selectedReleaseId));
          if (!snap.exists()) { showStatus('Release not found in cloud.', false); _selectedReleaseId=null; return; }
          payloads[area] = snap.data();
        } else {
          const snap = await window.FB.getDoc(monthRef(key, area, docId));
          if (!snap.exists()) {
            if (areas.length === 1) { showStatus(`No monthly rota for ${area} ${year}/${String(month).padStart(2,'0')}.`, false); return; }
            showStatus(`No monthly rota for ${area} — skipped.`, false);
            continue;
          }
          payloads[area] = snap.data();
        }
      }
      _selectedReleaseId = null; _selectedReleaseArea = null;
    } catch(e) { console.error(e); showStatus("Load failed: "+(e?.message||e), false); return; }
    if (!Object.keys(payloads).length) return;

    // Update period label
    const monthName = new Date(year, month-1, 1).toLocaleString('default', {month:'long'});
    meta.period = `${monthName}-${String(year).slice(-2)}`;

    // Load staff for badge lookup + duties for location detection
    const staffRecs = (() => { try{ return JSON.parse(localStorage.getItem(STAFF_KEY)||"[]")||[]; }catch{ return []; } })();
    const duties    = (() => { try{ return JSON.parse(localStorage.getItem(DUTIES_KEY)||"{}"); }catch{ return {}; } })();

    // Build rows per area, then merge staff who appear in more than one area
    const merged = new Map();   // name -> row
    for (const [area, payload] of Object.entries(payloads)) {
    // Fetch approved extensions (Firebase-approved takes priority over manual entry)
    const extMap = await fetchGrantedExtensions(month, year, area);

    // Filter to BC schedule rows only — for BC, all hours = overtime
    const records = Array.isArray(payload.records) ? payload.records : [];
    records.forEach(rec => {
      if ((rec.schedType||'') !== 'BC') return;  // only BC rows
      const name = (rec.staffName||'').trim(); if (!name) return;
      const staffRec = staffRecs.find(s => s.name.trim() === name);
      const role     = staffRec?.role || 'Pharmacist';
      if (role !== roleFilter) return;
      const badge    = staffRec?.badge || '—';
      const location = detectLocation(rec.daysData, duties);

      let combined;
      // Manual OT override = user's final word — use it directly, no extension added
      const overrideRaw = rec.otOverride != null
        ? parseFloat(String(rec.otOverride).replace('+', '')) : NaN;
      if (Number.isFinite(overrideRaw) && overrideRaw >= 0) {
        combined = overrideRaw;
      } else {
        // Firebase-approved extensions take priority; fall back to manually entered value
        const hours = Number(rec.hours) || 0;
        if (hours <= 0) return;
        const firebaseExt = extMap[name] || 0;
        const ext         = firebaseExt > 0 ? firebaseExt : (Number(rec.extension)||0);
        combined = ext > 0 ? Math.ceil(hours + ext) : hours;
      }

      if (combined <= 0) return;
      const prev = merged.get(name);
      if (prev) {
        prev.hours += combined;
        prev.areas.push(area);
        prev.loc = [...new Set([...prev.loc.split('/'), ...location.split('/')].filter(Boolean))]
                     .sort((a,b) => BC_LOCATIONS.indexOf(a) - BC_LOCATIONS.indexOf(b)).join('/');
      } else {
        merged.set(name, { name, badge, hours: combined, loc: location, just: BC_JUSTIFICATION, areas: [area] });
      }
    });
    }
    const rows = [...merged.values()].sort((a,b) => a.name.localeCompare(b.name));

    if (!rows.length) {
      showStatus(`No BC ${roleLabel} with hours found in ${areasLabel()}. Make sure rows in the rota have schedule type set to BC.`, false);
      return;
    }

    const _saved    = await _loadFormData(key, Object.keys(payloads), month, year);
    const finalRows = _mergeFormData(rows, _saved);

    buildForm(finalRows, meta);
    _cachedRows = finalRows; _cachedMeta = meta;
    showStatus(`BC OT form built (${Object.keys(payloads).join(' + ')}) — ${finalRows.length} ${roleLabel} | ${Math.ceil(finalRows.length / (parseInt(document.getElementById('rowsPage1').value,10)||18)) || 1} page(s) ✅`);
  }

  // Init
  (function init(){
    document.querySelectorAll('.area-chk').forEach(c => { c.checked = (c.value === BC_AREA_DEFAULT); });
    document.getElementById("monthSel").value = String(new Date().getMonth()+1);
    document.getElementById("yearSel").value  = String(new Date().getFullYear());

    document.getElementById('formWrapper').addEventListener('click', function(e) {
      const inp = e.target.closest('.picker-trigger');
      if (!inp || typeof PreApprovalPicker === 'undefined') return;
      const row = inp.closest('tr'); if (!row) return;
      const locInp  = row.querySelector('td.loc  .picker-trigger');
      const justInp = row.querySelector('td.just .picker-trigger');
      PreApprovalPicker.open({
        currentLoc:  locInp?.value  || '',
        currentJust: justInp?.value || '',
        onConfirm: (loc, just, applyAll) => {
          if (applyAll) {
            document.querySelectorAll('#formWrapper td.loc  .picker-trigger').forEach(i => { i.value = loc;  });
            document.querySelectorAll('#formWrapper td.just .picker-trigger').forEach(i => { i.value = just; });
          } else {
            if (locInp)  locInp.value  = loc;
            if (justInp) justInp.value = just;
          }
        }
      });
    });
  })();
