import './style.css';

const STORAGE_KEY = 'parcelscan-v1';
const fields = [
  ['awb', 'Tracking no.'],
  ['order', 'Order no.'],
  ['name', 'Recipient name'],
  ['address', 'Delivery address'],
  ['pin', 'Pincode'],
  ['mobile', 'Mobile'],
  ['weight', 'Weight'],
];
const headers = fields.map((field) => field[1]);
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

let state;
try {
  state = JSON.parse(localStorage.getItem(STORAGE_KEY)) || { rows: [], sheetUrl: '', token: '' };
  if (!Array.isArray(state.rows)) throw new Error('Invalid saved data');
} catch (error) {
  console.error('Could not load saved scans', error);
  state = { rows: [], sheetUrl: '', token: '' };
}
let workerPromise;
let cameraStream;
let busy = false;
let clearArmed = false;

document.querySelector('#app').innerHTML = `
  <div class="shell">
    <header class="topbar">
      <a class="brand" href="#" aria-label="ParcelScan home"><span class="brand-icon">P</span><span>Parcel<span>Scan</span></span></a>
      <button class="icon-button" id="themeToggle" aria-label="Toggle color theme" title="Toggle theme">☼</button>
    </header>
    <main>
      <section class="hero">
        <div class="hero-copy">
          <div class="eyebrow"><span class="live-dot"></span> PRIVATE, ON-DEVICE SCANNING</div>
          <h1>Ship smarter.<br><span>Scan labels in seconds.</span></h1>
          <p>Capture or upload parcel labels. Review the extracted details, then send them to your sheet or download a CSV batch.</p>
        </div>
        <div class="hero-art" aria-hidden="true"><div class="art-label"><i></i><i></i><b></b><b></b><span></span><span></span><em>TRACKING</em></div><div class="art-spark">✳</div><div class="art-dot"></div></div>
      </section>

      <section class="scan-panel">
        <div class="panel-top">
          <div><p class="eyebrow">01 / CAPTURE</p><h2>Scan shipment labels</h2></div>
          <span class="privacy-pill"><span>●</span> Photos stay on this device</span>
        </div>
        <div class="scan-actions">
          <label class="action action-primary" for="cameraPhoto"><span class="action-icon">▣</span><span><b>Take a photo</b><small>Use your camera</small></span><input id="cameraPhoto" type="file" accept="image/*" capture="environment"></label>
          <button class="action" id="startCamera"><span class="action-icon">◉</span><span><b>Live camera</b><small>Scan a batch</small></span></button>
          <label class="action" for="galleryPhotos"><span class="action-icon">▧</span><span><b>Choose images</b><small>Select multiple labels</small><input id="galleryPhotos" type="file" accept="image/*" multiple></span></label>
        </div>
        <div class="camera-view" id="cameraView" hidden>
          <video id="cameraVideo" autoplay playsinline muted></video>
          <div class="camera-controls"><button class="action action-primary compact" id="captureFrame">Capture label</button><button class="action compact" id="stopCamera">Close camera</button></div>
        </div>
        <div class="scan-progress" id="progress" hidden><div class="progress-top"><span id="progressText">Preparing local OCR…</span><span id="progressPercent">0%</span></div><div class="progress-track"><span id="progressBar"></span></div></div>
        <p class="privacy-note">Images are read locally in your browser with OCR. Handwriting and low-quality photos can be missed; check each yellow field.</p>
      </section>

      <section class="entries-section">
        <div class="section-title">
          <div><p class="eyebrow">02 / REVIEW</p><h2>Your shipment entries</h2></div>
          <div class="stats"><span><b id="countAll">0</b> scanned</span><span class="needs-check"><b id="countCheck">0</b> to check</span><span class="sent-stat"><b id="countSent">0</b> sent</span></div>
        </div>
        <div id="entries"></div>
      </section>

      <section class="bottom-grid">
        <div class="sheet-panel">
          <p class="eyebrow">03 / SYNC</p><h2>Send to Google Sheets</h2>
          <p class="panel-description">Connect your own sheet with a Google Apps Script bridge. Setup takes a few minutes; the setup guide is in this app’s README.</p>
          <form id="sheetSettings" autocomplete="off">
            <label class="form-label">Apps Script web app URL<input id="scriptUrl" type="url" autocomplete="url" placeholder="https://script.google.com/macros/s/…/exec"></label>
            <label class="form-label">App token<input id="appToken" type="password" autocomplete="new-password" placeholder="Your script’s APP_TOKEN"></label>
            <label class="form-label">Google Sheet URL<input id="spreadsheetUrl" type="url" autocomplete="url" placeholder="https://docs.google.com/spreadsheets/d/…"></label>
          </form>
          <div class="sheet-buttons"><button class="action action-primary compact" id="connectSheet">Connect sheet</button><button class="action compact" id="sendAll">Send all ready entries</button></div>
          <p class="status" id="sheetStatus" role="status"></p>
        </div>
        <div class="export-panel">
          <p class="eyebrow">04 / EXPORT</p><h2>Keep a copy</h2>
          <p class="panel-description">Download a spreadsheet-friendly CSV anytime. Your scans are saved in this browser on this device.</p>
          <button class="action export-action" id="downloadCsv"><span class="action-icon">↓</span><span><b>Download CSV</b><small>Opens in Excel or Sheets</small></span><span class="arrow">↗</span></button>
          <button class="text-button delete-action" id="clearLocal">Delete all local entries</button>
          <button class="text-button delete-action" id="clearSheet">Clear entries from Google Sheet</button>
        </div>
      </section>
      <footer><span>ParcelScan</span><span>Built for careful shipping teams.</span><button class="text-button" id="privacyButton">Privacy notes</button></footer>
    </main>
  </div>
  <div class="toast" id="toast" role="status" aria-live="polite"></div>
`;

const el = (selector) => document.querySelector(selector);
el('#scriptUrl').value = state.scriptUrl || '';
el('#appToken').value = state.token || '';
el('#spreadsheetUrl').value = state.spreadsheetUrl || '';

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.error('Could not save shipment entries', error);
    setStatus('Local storage is full. Download your CSV before continuing.');
  }
}
function setStatus(message) {
  el('#sheetStatus').textContent = message;
}
function toast(message) {
  const box = el('#toast');
  box.textContent = message;
  box.classList.add('visible');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove('visible'), 3200);
}
function validation(row, key) {
  const value = String(row[key] || '').trim();
  if (!value) return ['order', 'awb', 'weight'].includes(key) ? '' : 'Missing';
  if (key === 'pin' && !/^\d{6}$/.test(value)) return 'Needs 6 digits';
  if (key === 'mobile' && !/^(?:\+?91[\s-]?)?[6-9]\d{9}$/.test(value.replace(/\s+/g, ' '))) return 'Check mobile';
  if (key === 'awb' && state.rows.filter((item) => item.awb && item.awb === value).length > 1) return 'Duplicate';
  return '';
}
function needsCheck(row) {
  return fields.some(([key]) => validation(row, key)) || row.confidence < 48;
}
function refreshStats() {
  el('#countAll').textContent = state.rows.length;
  el('#countCheck').textContent = state.rows.filter((row) => !row.sent && needsCheck(row)).length;
  el('#countSent').textContent = state.rows.filter((row) => row.sent).length;
}
function render() {
  const host = el('#entries');
  if (!state.rows.length) {
    host.innerHTML = '<div class="empty-state"><div class="empty-icon">▧</div><b>No labels scanned yet</b><span>Take a photo or choose label images to get started.</span></div>';
    refreshStats();
    return;
  }
  host.innerHTML = [...state.rows].reverse().map((row, reverseIndex) => {
    const index = state.rows.length - reverseIndex;
    const check = needsCheck(row);
    return `<article class="entry-card" data-id="${escapeHtml(row.id)}">
      <div class="entry-header"><div class="entry-number"><span>${String(index).padStart(2, '0')}</span><div><b>${escapeHtml(row.name || row.awb || 'New shipment')}</b><small>${escapeHtml(row.order || 'Add order or tracking details')}</small></div></div><span class="entry-status ${row.sent ? 'status-sent' : check ? 'status-review' : 'status-ready'}">${row.sent ? 'Sent' : check ? 'Review fields' : 'Ready to send'}</span></div>
      <div class="entry-fields">${fields.map(([key, label]) => {
        const warning = validation(row, key) || (row.confidence < 48 && !row.sent ? 'Low OCR confidence' : '');
        const isAddress = key === 'address';
        return `<label class="field ${isAddress ? 'field-wide' : ''}"><span>${label}</span>${isAddress
          ? `<textarea data-field="${key}" class="${warning ? 'field-warning' : ''}" rows="2" aria-label="${label}">${escapeHtml(row[key] || '')}</textarea>`
          : `<input data-field="${key}" class="${warning ? 'field-warning' : ''}" aria-label="${label}" value="${escapeHtml(row[key] || '')}">`}${warning ? `<small class="field-note">${escapeHtml(warning)}</small>` : ''}</label>`;
      }).join('')}</div>
      <div class="entry-footer"><span>${row.confidence === undefined ? 'Manually entered' : `OCR confidence ${Math.round(row.confidence)}%`}</span><div><button class="text-button send-one" ${row.sent || row.sending ? 'disabled' : ''}>${row.sending ? 'Sending…' : row.sent ? 'Sent to sheet' : 'Send entry'}</button><button class="text-button delete-one">Delete</button></div></div>
    </article>`;
  }).join('');
  host.querySelectorAll('.entry-card').forEach((card) => {
    const row = state.rows.find((item) => item.id === card.dataset.id);
    card.querySelectorAll('[data-field]').forEach((input) => input.addEventListener('input', () => {
      row[input.dataset.field] = input.value.trim();
      persist();
      updateCard(card, row);
    }));
    card.querySelector('.delete-one').addEventListener('click', () => {
      state.rows = state.rows.filter((item) => item.id !== row.id);
      persist();
      render();
    });
    card.querySelector('.send-one').addEventListener('click', () => sendRows([row]));
  });
  refreshStats();
}
function updateCard(card, row) {
  card.querySelector('.entry-status').className = `entry-status ${row.sent ? 'status-sent' : needsCheck(row) ? 'status-review' : 'status-ready'}`;
  card.querySelector('.entry-status').textContent = row.sent ? 'Sent' : needsCheck(row) ? 'Review fields' : 'Ready to send';
  card.querySelectorAll('[data-field]').forEach((input) => {
    const note = validation(row, input.dataset.field) || (row.confidence < 48 && !row.sent ? 'Low OCR confidence' : '');
    input.classList.toggle('field-warning', !!note);
    const helper = input.parentElement.querySelector('.field-note');
    if (note && !helper) input.insertAdjacentHTML('afterend', `<small class="field-note">${escapeHtml(note)}</small>`);
    else if (!note) helper?.remove();
    else if (helper) helper.textContent = note;
  });
  refreshStats();
}

function extractFields(text, confidence) {
  const lines = text.split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const joined = lines.join('\n');
  const getLabeled = (labels, source = joined) => {
    const match = source.match(new RegExp(`(?:${labels})\\s*[:#-]?\\s*([A-Z0-9][A-Z0-9 /-]{2,})`, 'i'));
    return match?.[1]?.trim().replace(/\s{2,}/g, ' ') || '';
  };
  const mobile = joined.match(/(?:\+?91[\s-]?)?[6-9]\d{9}\b/)?.[0]?.replace(/\D/g, '').slice(-10) || '';
  const pin = joined.match(/\b\d{6}\b/)?.[0] || '';
  const awb = getLabeled('(?:AWB|WAYBILL|TRACKING\\s*(?:NO|NUMBER)?|CONSIGNMENT\\s*(?:NO|NUMBER)?)');
  const order = getLabeled('(?:ORDER\\s*(?:NO|NUMBER|ID)|ORDER)');
  let name = getLabeled('(?:SHIP\\s*TO|RECIPIENT|DELIVER\\s*TO|CUSTOMER\\s*NAME)');
  if (!name) {
    const candidate = lines.find((line) => /^[A-Z][A-Z '.-]{2,35}$/i.test(line) && !/\b(?:ORDER|INVOICE|SHIP|DELIVER|TRACK|PHONE|MOBILE|PIN|WEIGHT|COD|PREPAID)\b/i.test(line) && !/\d/.test(line));
    name = candidate || '';
  }
  const addressMatch = joined.match(/(?:DELIVERY\s*ADDRESS|ADDRESS)[ \t]*[:#-]?[ \t]*([^\n]+)/i);
  let address = addressMatch?.[1]?.replace(/\n/g, ', ').trim() || '';
  if (!address && name) {
    const nameIndex = lines.indexOf(name);
    address = lines.slice(nameIndex + 1).filter((line) => !/\b\d{6}\b/.test(line) && !/\b[6-9]\d{9}\b/.test(line) && !/^(?:awb|waybill|tracking|order|mobile|phone|pin(?:code)?|weight|cod|invoice)\b/i.test(line)).slice(0, 4).join(', ');
  }
  return { awb, order, name, address, pin, mobile, weight: '', confidence: Number(confidence) || 0, sent: false, id: crypto.randomUUID() };
}
async function getOcrWorker() {
  if (!workerPromise) {
    const base = new URL(import.meta.env.BASE_URL, window.location.href);
    workerPromise = import('tesseract.js').then(({ createWorker }) => createWorker('eng', 1, {
      workerPath: new URL('ocr/worker.min.js', base).href,
      corePath: new URL('ocr/tesseract-core-lstm.wasm.js', base).href,
      langPath: new URL('ocr/', base).href,
      logger: (event) => {
        if (event.status === 'recognizing text') {
          const progress = Math.round(event.progress * 100);
          el('#progressPercent').textContent = `${progress}%`;
          el('#progressBar').style.width = `${progress}%`;
        } else if (event.status) el('#progressText').textContent = event.status;
      },
    }));
  }
  return workerPromise;
}
async function scanFiles(files) {
  if (busy || !files.length) return;
  busy = true;
  el('#progress').hidden = false;
  try {
    const worker = await getOcrWorker();
    for (let index = 0; index < files.length; index += 1) {
      el('#progressText').textContent = `Reading label ${index + 1} of ${files.length}`;
      el('#progressPercent').textContent = '0%';
      el('#progressBar').style.width = '0%';
      const { data } = await worker.recognize(files[index]);
      state.rows.push(extractFields(data.text, data.confidence));
      persist();
      render();
    }
    toast(`Finished reading ${files.length} image${files.length === 1 ? '' : 's'}. Review highlighted fields.`);
  } catch (error) {
    console.error('Local label OCR failed', error);
    toast('Could not read the image. Try a clearer, well-lit photo.');
  } finally {
    busy = false;
    el('#progress').hidden = true;
    el('#progressBar').style.width = '0%';
  }
}
function stopCamera() {
  cameraStream?.getTracks().forEach((track) => track.stop());
  cameraStream = null;
  el('#cameraVideo').srcObject = null;
  el('#cameraView').hidden = true;
  el('#startCamera').disabled = false;
}

function spreadsheetId() {
  return el('#spreadsheetUrl').value.match(/\/spreadsheets\/d\/([\w-]+)/)?.[1] || '';
}
async function sheetCall(operation, args = {}) {
  const endpoint = el('#scriptUrl').value.trim();
  const token = el('#appToken').value.trim();
  const id = spreadsheetId();
  if (!endpoint || !token || !id) throw new Error('Enter the Apps Script URL, token, and Google Sheet URL.');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ operation, token, args: { spreadsheetId: id, ...args } }),
  });
  if (!response.ok) throw new Error(`Apps Script returned HTTP ${response.status}.`);
  const result = await response.json();
  if (result.error) throw new Error(result.error);
  return result;
}
async function connectSheet() {
  el('#connectSheet').disabled = true;
  setStatus('Checking your sheet…');
  try {
    const result = await sheetCall('get_values', { range: 'A1:G1' });
    const firstRow = result.values?.[0] || [];
    if (!firstRow.some((cell) => String(cell).trim())) {
      await sheetCall('append_values', { range: 'A1', values: [headers] });
      setStatus('Connected. Added the shipment column headings.');
    } else if (headers.every((header, index) => String(firstRow[index] || '').trim() === header)) {
      setStatus('Connected. Your shipment headings are ready.');
    } else {
      setStatus('Connected, but row 1 does not match the ParcelScan headings. Check the sheet before sending.');
    }
    state.scriptUrl = el('#scriptUrl').value.trim();
    state.token = el('#appToken').value.trim();
    state.spreadsheetUrl = el('#spreadsheetUrl').value.trim();
    persist();
  } catch (error) {
    setStatus(`Could not connect: ${error.message}. Check the deployed script URL, token, and sheet access.`);
  } finally {
    el('#connectSheet').disabled = false;
  }
}
async function sendRows(selectedRows) {
  const list = selectedRows.filter((row) => !row.sent && !row.sending);
  if (!list.length) return;
  const flagged = list.filter(needsCheck).length;
  if (flagged && !confirm(`${flagged} entry${flagged === 1 ? ' has' : 'ies have'} fields to review. Send anyway?`)) return;
  list.forEach((row) => { row.sending = true; });
  render();
  try {
    const safeCell = (value) => {
      const text = String(value || '');
      return /^[=+\-@]/.test(text) ? `'${text}` : text;
    };
    await sheetCall('append_values', { range: 'A1', values: list.map((row) => fields.map(([key]) => safeCell(row[key]))) });
    list.forEach((row) => { row.sent = true; delete row.sending; });
    setStatus(`${list.length} entr${list.length === 1 ? 'y' : 'ies'} sent to your Google Sheet.`);
  } catch (error) {
    list.forEach((row) => { delete row.sending; });
    setStatus(`Not sent: ${error.message}. Check the sheet before trying again.`);
  }
  persist();
  render();
}
async function clearSheet() {
  if (!spreadsheetId()) return setStatus('Connect a Google Sheet first.');
  if (!clearArmed) {
    clearArmed = true;
    el('#clearSheet').textContent = 'Confirm clear sheet';
    setTimeout(() => { clearArmed = false; el('#clearSheet').textContent = 'Clear entries from Google Sheet'; }, 8000);
    return setStatus('Press again within 8 seconds to clear rows below the header.');
  }
  clearArmed = false;
  el('#clearSheet').textContent = 'Clear entries from Google Sheet';
  try {
    const firstRow = await sheetCall('get_values', { range: 'A1:G1' });
    if (!headers.every((header, index) => String(firstRow.values?.[0]?.[index] || '').trim() === header)) {
      throw new Error('The sheet headings do not match ParcelScan. Nothing was cleared.');
    }
    await sheetCall('batch_clear_values', { ranges: ['A2:G'] });
    setStatus('Sheet rows cleared. Your local entries were not deleted.');
  } catch (error) {
    setStatus(`Could not clear sheet: ${error.message}`);
  }
}
function downloadCsv() {
  if (!state.rows.length) return toast('There are no entries to download yet.');
  const csvCell = (value) => {
    let text = String(value || '');
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const contents = '\ufeff' + [
    headers,
    ...state.rows.map((row) => fields.map(([key]) => row[key] || '')),
  ].map((line) => line.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'shipments.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

el('#cameraPhoto').addEventListener('change', (event) => scanFiles([...event.target.files]).finally(() => { event.target.value = ''; }));
el('#galleryPhotos').addEventListener('change', (event) => scanFiles([...event.target.files]).finally(() => { event.target.value = ''; }));
el('#startCamera').addEventListener('click', async () => {
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    el('#cameraVideo').srcObject = cameraStream;
    el('#cameraView').hidden = false;
    el('#startCamera').disabled = true;
  } catch (error) {
    console.error('Could not start camera', error);
    toast('Camera unavailable. Allow camera access or choose photos instead.');
  }
});
el('#stopCamera').addEventListener('click', stopCamera);
el('#captureFrame').addEventListener('click', () => {
  const video = el('#cameraVideo');
  if (!video.videoWidth) return toast('Camera is still starting. Try again in a moment.');
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video, 0, 0);
  canvas.toBlob((blob) => {
    if (blob) scanFiles([new File([blob], `label-${Date.now()}.jpg`, { type: 'image/jpeg' })]);
  }, 'image/jpeg', 0.92);
});
el('#connectSheet').addEventListener('click', connectSheet);
el('#sendAll').addEventListener('click', () => sendRows(state.rows));
el('#clearSheet').addEventListener('click', clearSheet);
el('#downloadCsv').addEventListener('click', downloadCsv);
el('#clearLocal').addEventListener('click', () => {
  if (!state.rows.length || !confirm('Delete all scanned entries saved in this browser?')) return;
  state.rows = [];
  persist();
  render();
});
for (const id of ['#scriptUrl', '#appToken', '#spreadsheetUrl']) {
  el(id).addEventListener('change', () => {
    state.scriptUrl = el('#scriptUrl').value.trim();
    state.token = el('#appToken').value.trim();
    state.spreadsheetUrl = el('#spreadsheetUrl').value.trim();
    persist();
  });
}
el('#themeToggle').addEventListener('click', () => {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
});
el('#privacyButton').addEventListener('click', () => alert('Label images are processed in your browser. The app saves extracted text and sheet settings in local storage on this device. The Google Apps Script connection sends only the spreadsheet rows you choose to submit.'));
el('.brand').addEventListener('click', (event) => event.preventDefault());
window.addEventListener('pagehide', stopCamera);
render();
