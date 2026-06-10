from flask import Flask, render_template, request, jsonify, send_file
from faster_whisper import WhisperModel
from deep_translator import GoogleTranslator
import os
import uuid

app = Flask(__name__)

MODEL_SIZE = os.environ.get("WHISPER_MODEL", "tiny")

# Lazy-loaded so gunicorn workers start fast and routes register cleanly
_model = None

def get_model():
    global _model
    if _model is None:
        print(f"Loading Whisper model ({MODEL_SIZE})...")
        _model = WhisperModel(MODEL_SIZE, device="cpu", compute_type="int8")
        print("Whisper ready!")
    return _model

# Use /tmp in production so it works on read-only filesystems (Render, etc.)
UPLOAD_DIR = os.environ.get("UPLOAD_DIR", "/tmp/voice_uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

# Whisper returns ISO-639-1 codes (e.g. "en", "ru", "zh").
# Some differ from what Google Translate expects.
WHISPER_TO_GOOGLE = {
    "zh": "zh-CN",   # Whisper says "zh", Google wants "zh-CN"
    "jw": "jw",      # Javanese
}

# Human-readable names for display
LANG_NAMES = {
    "en": "English",    "ar": "Arabic",     "hi": "Hindi",
    "ru": "Russian",    "fr": "French",     "de": "German",
    "es": "Spanish",    "it": "Italian",    "pt": "Portuguese",
    "zh": "Chinese",    "ja": "Japanese",   "ko": "Korean",
    "nl": "Dutch",      "pl": "Polish",     "tr": "Turkish",
    "vi": "Vietnamese", "th": "Thai",       "id": "Indonesian",
    "ms": "Malay",      "sv": "Swedish",    "el": "Greek",
    "uk": "Ukrainian",  "cs": "Czech",      "ro": "Romanian",
    "hu": "Hungarian",  "iw": "Hebrew",     "sw": "Swahili",
    "af": "Afrikaans",  "bn": "Bengali",    "ne": "Nepali",
    "si": "Sinhala",    "ml": "Malayalam",  "ta": "Tamil",
    "te": "Telugu",     "kn": "Kannada",    "mr": "Marathi",
    "gu": "Gujarati",   "pa": "Punjabi",    "ur": "Urdu",
    "fa": "Persian",    "tl": "Tagalog",
}


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/health")
def health():
    return "ok", 200


@app.route("/listen", methods=["POST"])
def listen():
    """Receive an audio chunk, transcribe it, and translate to target language."""
    if "audio" not in request.files:
        return jsonify({"error": "No audio"}), 400

    target_lang = request.form.get("target_lang", "en")

    uid = str(uuid.uuid4())
    audio_path = os.path.join(UPLOAD_DIR, f"{uid}.webm")
    request.files["audio"].save(audio_path)

    try:
        segments, info = get_model().transcribe(audio_path, beam_size=5)
        original_text = " ".join(seg.text for seg in segments).strip()

        if not original_text:
            return jsonify({"empty": True})

        # Whisper gives ISO code e.g. "en", "ru", "zh"
        whisper_code  = info.language
        google_code   = WHISPER_TO_GOOGLE.get(whisper_code, whisper_code)
        lang_name     = LANG_NAMES.get(whisper_code, whisper_code.upper())

        if google_code != target_lang:
            translated_text = GoogleTranslator(
                source=google_code, target=target_lang
            ).translate(original_text)
        else:
            translated_text = original_text

        return jsonify({
            "detected_language":  lang_name,
            "detected_lang_code": google_code,
            "original_text":      original_text,
            "translated_text":    translated_text,
        })

    except Exception as e:
        return jsonify({"error": str(e)}), 500

    finally:
        if os.path.exists(audio_path):
            os.remove(audio_path)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5001))
    app.run(host="0.0.0.0", port=port, debug=False)
