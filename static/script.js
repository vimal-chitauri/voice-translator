const toggleBtn  = document.getElementById('toggleBtn');
const btnLabel   = document.getElementById('btnLabel');
const statusLine = document.getElementById('statusLine');
const transcript = document.getElementById('transcript');
const emptyState = document.getElementById('emptyState');
const clearBtn   = document.getElementById('clearBtn');
const targetLang = document.getElementById('targetLang');

const CHUNK_MS = 4000; // record 4-second chunks

let isListening     = false;
let micStream       = null;
let currentRecorder = null;

// Speaker tracking: detected_lang_code → speaker number + color index
const speakerMap   = {};
let speakerCount   = 0;
const COLORS = ['blue', 'green', 'orange', 'purple', 'pink', 'yellow'];

// ── Main toggle ────────────────────────────────────────────────────────────

toggleBtn.addEventListener('click', () => {
    if (isListening) stopListening();
    else             startListening();
});

async function startListening() {
    try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
        setStatus('Microphone blocked — please allow access in your browser.');
        return;
    }

    isListening = true;
    toggleBtn.classList.add('active');
    btnLabel.textContent = 'Tap to Stop';
    setActiveStatus();
    clearBtn.classList.remove('hidden');

    recordLoop();
}

function stopListening() {
    isListening = false;
    if (currentRecorder && currentRecorder.state === 'recording') {
        currentRecorder.stop();
    }
    if (micStream) {
        micStream.getTracks().forEach(t => t.stop());
        micStream = null;
    }
    toggleBtn.classList.remove('active');
    btnLabel.textContent = 'Tap to Start';
    setStatus('Stopped');
}

// ── Continuous recording loop ──────────────────────────────────────────────

async function recordLoop() {
    while (isListening) {
        const blob = await recordChunk(CHUNK_MS);
        if (!isListening) break;

        // Ignore near-silent chunks (< 3 KB is likely silence)
        if (blob.size > 3000) {
            sendChunk(blob); // fire-and-forget so next chunk starts immediately
        }
    }
}

function recordChunk(ms) {
    return new Promise(resolve => {
        const chunks = [];
        const rec = new MediaRecorder(micStream);
        currentRecorder = rec;

        rec.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
        rec.onstop = () => resolve(new Blob(chunks, { type: 'audio/webm' }));
        rec.start();

        setTimeout(() => {
            if (rec.state === 'recording') rec.stop();
        }, ms);
    });
}

// ── Send chunk to server ───────────────────────────────────────────────────

async function sendChunk(blob) {
    setStatus('Processing chunk...');

    const form = new FormData();
    form.append('audio',       blob, 'chunk.webm');
    form.append('target_lang', targetLang.value);

    try {
        const res  = await fetch('/listen', { method: 'POST', body: form });
        const data = await res.json();

        if (data.empty || data.error) return;

        appendEntry(data);

    } catch {
        // network blip — silently skip this chunk
    } finally {
        if (isListening) setActiveStatus();
    }
}

// ── Append transcript entry ────────────────────────────────────────────────

function appendEntry(data) {
    // Assign speaker by language
    const code = data.detected_lang_code;
    if (!(code in speakerMap)) {
        speakerMap[code] = {
            number: ++speakerCount,
            color:  COLORS[(speakerCount - 1) % COLORS.length],
        };
    }
    const speaker = speakerMap[code];

    // Hide empty state on first entry
    emptyState.style.display = 'none';

    const entry = document.createElement('div');
    entry.className = `entry color-${speaker.color}`;

    const sameAsTarget = code === targetLang.value;
    const originalLine = !sameAsTarget
        ? `<div class="entry-original">${escHtml(data.original_text)}</div>`
        : '';

    entry.innerHTML = `
        <div class="entry-meta">
            <span class="entry-speaker">Speaker ${speaker.number}</span>
            <span class="entry-lang">${escHtml(data.detected_language)}</span>
            <span class="entry-time">${timestamp()}</span>
        </div>
        <div class="entry-text">${escHtml(data.translated_text)}</div>
        ${originalLine}
    `;

    transcript.appendChild(entry);
    transcript.scrollTop = transcript.scrollHeight;
}

// ── Clear ──────────────────────────────────────────────────────────────────

clearBtn.addEventListener('click', () => {
    // Remove all entries but keep emptyState
    [...transcript.children].forEach(el => {
        if (el !== emptyState) el.remove();
    });
    emptyState.style.display = '';
    Object.keys(speakerMap).forEach(k => delete speakerMap[k]);
    speakerCount = 0;
});

// ── Helpers ────────────────────────────────────────────────────────────────

const LANG_NAMES = {
    en:"English", hi:"Hindi", ar:"Arabic", ru:"Russian", fr:"French",
    de:"German", es:"Spanish", it:"Italian", pt:"Portuguese", "zh-CN":"Chinese",
    ja:"Japanese", ko:"Korean", nl:"Dutch", pl:"Polish", tr:"Turkish",
    vi:"Vietnamese", th:"Thai", id:"Indonesian", ms:"Malay", sv:"Swedish",
    el:"Greek", uk:"Ukrainian", cs:"Czech", ro:"Romanian", hu:"Hungarian",
    iw:"Hebrew", sw:"Swahili", af:"Afrikaans", bn:"Bengali", ne:"Nepali",
    si:"Sinhala", ml:"Malayalam", ta:"Tamil", te:"Telugu", kn:"Kannada",
    mr:"Marathi", gu:"Gujarati", pa:"Punjabi", ur:"Urdu", fa:"Persian", tl:"Tagalog",
};

function setStatus(msg) { statusLine.textContent = msg; }

function setActiveStatus() {
    const name = LANG_NAMES[targetLang.value] || targetLang.value;
    statusLine.textContent = `Listening — captions in ${name}`;
}

// Update status live when user changes output language while listening
targetLang.addEventListener('change', () => { if (isListening) setActiveStatus(); });

function timestamp() {
    const d = new Date();
    return d.getHours().toString().padStart(2,'0') + ':' +
           d.getMinutes().toString().padStart(2,'0') + ':' +
           d.getSeconds().toString().padStart(2,'0');
}

function escHtml(str) {
    return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
