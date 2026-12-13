# -*- coding: utf-8 -*-
"""
Pipeline de génération des voix françaises pré-générées (TTS neuronal edge-tts).

- Scanne tous les fichiers corpus : src/content/corpus-common.json
  et src/games/*/corpus.json
- Génère public/audio/<id>.mp3 pour chaque entrée (id -> texte)
- Écrit public/audio/manifest.json : la liste des ids disponibles,
  consultée au runtime par le moteur audio (fallback Web Speech sinon),
  avec la durée de chaque clip et, s'il contient plusieurs phrases, la fin
  de la première (le moteur s'en sert pour say(…, { brief: true }))
- Cache : un clip n'est régénéré que si son texte/voix a changé
  (empreinte stockée dans scripts/.audio-cache/hashes.json)
- Rogne le silence de début et de fin de chaque clip généré (ffmpeg,
  coupe sans réencodage) : le TTS laisse ~0,2 s avant et ~1 s après la voix

Usage : python scripts/generate-audio.py [--only <prefixe-id>] [--force]
        python scripts/generate-audio.py --trim-all   (rogne les clips déjà
        générés et remesure tout le manifest, sans appeler le TTS ; sans
        effet sur un clip déjà rogné)
Voix   : denise (consignes, défaut) | eloise (mascotte) | henri
"""

import asyncio
import hashlib
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

# Console Windows : forcer UTF-8 (sinon les accents/symboles plantent en cp1252)
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")

try:
    import edge_tts
except ImportError:
    sys.exit("edge-tts manquant : pip install edge-tts")

ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT / "public" / "audio"
MANIFEST = AUDIO_DIR / "manifest.json"
CACHE_DIR = Path(__file__).resolve().parent / ".audio-cache"
HASH_FILE = CACHE_DIR / "hashes.json"

VOICES = {
    "denise": "fr-FR-DeniseNeural",
    "eloise": "fr-FR-EloiseNeural",
    "henri": "fr-FR-HenriNeural",
    "sonia": "en-GB-SoniaNeural",
}
DEFAULT_VOICE = "denise"
# Légèrement ralenti pour des enfants de 4-7 ans
DEFAULT_RATE = "-12%"

ID_RE = re.compile(r"^[a-z0-9][a-z0-9.\-]*$")

# Rognage des silences : seuil de silence, puis marges gardées autour de la voix.
# LEAD_PAD couvre les 4 premières trames mp3 (96 ms) : après une coupe sans
# réencodage, elles peuvent se décoder de travers (réservoir de bits) et ne
# doivent donc contenir que du silence.
FFMPEG = shutil.which("ffmpeg")
SILENCE_DB = -55
LEAD_PAD = 0.10
TAIL_PAD = 0.12
# En dessous de ce gain (secondes), le clip est laissé tel quel
MIN_TRIM = 0.06
# Pause entre deux phrases d'un même clip : ~1 s en sortie de TTS
# (une virgule : 0,2 à 0,4 s)
SENTENCE_PAUSE = 0.6
SILENCE_RE = re.compile(r"silence_(start|end): (-?[\d.]+)")
OUT_TIME_RE = re.compile(r"out_time_us=(\d+)")


def collect_corpus():
    """Rassemble toutes les entrées de corpus, détecte les doublons d'id."""
    files = [ROOT / "src" / "content" / "corpus-common.json"]
    files += sorted((ROOT / "src" / "games").glob("*/corpus.json"))
    entries = {}
    for f in files:
        if not f.exists():
            continue
        data = json.loads(f.read_text(encoding="utf-8"))
        for e in data.get("entries", []):
            eid, text = e["id"], e["text"].strip()
            if not ID_RE.match(eid):
                sys.exit(f"Id de clip invalide '{eid}' dans {f} (attendu: [a-z0-9.-])")
            if eid in entries and entries[eid]["text"] != text:
                sys.exit(f"Id de clip dupliqué avec textes différents : '{eid}'")
            entries[eid] = {
                "text": text,
                "voice": e.get("voice", data.get("voice-default", DEFAULT_VOICE)),
                "rate": e.get("rate", DEFAULT_RATE),
            }
    return entries


def probe_silences(path):
    """Durée d'un clip et ses silences : (durée, [(début, fin), …]), en secondes."""
    probe = subprocess.run(
        [FFMPEG, "-hide_banner", "-nostats", "-i", str(path),
         "-af", f"silencedetect=noise={SILENCE_DB}dB:d=0.05",
         "-f", "null", "-", "-progress", "pipe:1"],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    times = OUT_TIME_RE.findall(probe.stdout)
    if probe.returncode != 0 or not times:
        raise RuntimeError(f"ffmpeg n'a pas pu lire {path.name}")
    duration = int(times[-1]) / 1_000_000
    marks = [(kind, float(t)) for kind, t in SILENCE_RE.findall(probe.stderr)]
    starts = [t for kind, t in marks if kind == "start"]
    ends = [t for kind, t in marks if kind == "end"]
    # Un silence encore ouvert en fin de fichier va jusqu'au bout
    ends += [duration] * (len(starts) - len(ends))
    return duration, list(zip(starts, ends))


def trim_silence(path):
    """
    Rogne le silence de début et de fin d'un clip, en gardant LEAD_PAD avant
    la voix et TAIL_PAD après. Coupe aux frontières de trames mp3, SANS
    réencoder : la voix reste identique au bit près. Renvoie les secondes
    gagnées (0 si rien à rogner).
    """
    duration, silences = probe_silences(path)

    # Silence initial : le premier silence détecté commence à 0
    voice_start = silences[0][1] if silences and silences[0][0] <= 0.01 else 0.0
    # Silence final : le dernier silence détecté va jusqu'au bout du fichier
    voice_end = (
        silences[-1][0] if silences and silences[-1][1] >= duration - 0.01 else duration
    )
    if voice_end <= voice_start:
        return 0.0  # clip entièrement silencieux : on n'y touche pas

    cut_start = max(0.0, voice_start - LEAD_PAD)
    cut_end = min(duration, voice_end + TAIL_PAD)
    gain = cut_start + (duration - cut_end)
    if gain < MIN_TRIM:
        return 0.0

    tmp = path.with_suffix(".trim.mp3")
    cut = subprocess.run(
        [FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
         "-ss", f"{cut_start:.3f}", "-t", f"{cut_end - cut_start:.3f}",
         "-i", str(path), "-c", "copy", "-map_metadata", "-1",
         "-write_xing", "0", "-id3v2_version", "0", str(tmp)],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    if cut.returncode != 0 or not tmp.exists() or tmp.stat().st_size == 0:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"ffmpeg n'a pas pu rogner {path.name} : {cut.stderr.strip()}")
    tmp.replace(path)
    return gain


def measure_clip(path):
    """
    Ce que le moteur doit savoir d'un clip avant de le charger : sa durée
    (ms) et, s'il contient plusieurs phrases, la fin de la première (ms),
    placée dans la pause qui la suit. Renvoie (durée, coupe ou None).
    """
    duration, silences = probe_silences(path)
    for start, end in silences:
        inside = start > 0.01 and end < duration - 0.01
        if inside and end - start >= SENTENCE_PAUSE:
            return round(duration * 1000), round((start + TAIL_PAD) * 1000)
    return round(duration * 1000), None


async def write_manifest(entries, changed):
    """
    Manifest = uniquement les clips réellement présents sur le disque, avec
    leurs mesures. `changed` : ids dont le fichier vient d'être réécrit
    (None = tous) ; les autres gardent les mesures du manifest précédent.
    """
    available = sorted(p.stem for p in AUDIO_DIR.glob("*.mp3") if p.stem in entries)
    known = {}
    if changed is not None and MANIFEST.exists():
        old = json.loads(MANIFEST.read_text(encoding="utf-8"))
        cuts = old.get("cut", {})
        known = {
            eid: (ms, cuts.get(eid))
            for eid, ms in old.get("ms", {}).items()
            if eid not in changed
        }
    todo = [eid for eid in available if eid not in known]
    if todo and FFMPEG:
        sem = asyncio.Semaphore(8)

        async def measure(eid):
            async with sem:
                path = AUDIO_DIR / f"{eid}.mp3"
                return await asyncio.to_thread(measure_clip, path)

        results = await asyncio.gather(*(measure(eid) for eid in todo))
        known.update(zip(todo, results))
    elif todo:
        print(f"  ! ffmpeg introuvable : {len(todo)} clips sans durée dans le manifest",
              file=sys.stderr)
    MANIFEST.write_text(
        json.dumps(
            {
                "ids": available,
                "ms": {eid: known[eid][0] for eid in available if eid in known},
                "cut": {
                    eid: known[eid][1]
                    for eid in available
                    if eid in known and known[eid][1] is not None
                },
            },
            ensure_ascii=False, indent=0,
        ),
        encoding="utf-8",
    )
    print(f"manifest.json : {len(available)} clips disponibles")


async def trim_clip(path, sem):
    async with sem:
        return await asyncio.to_thread(trim_silence, path)


async def trim_all():
    """Rogne tous les clips déjà générés (migration ou réglage des marges)."""
    if not FFMPEG:
        sys.exit("ffmpeg introuvable : installe-le pour rogner les clips")
    clips = sorted(AUDIO_DIR.glob("*.mp3"))
    before = sum(p.stat().st_size for p in clips)
    sem = asyncio.Semaphore(8)
    results = await asyncio.gather(
        *(trim_clip(p, sem) for p in clips), return_exceptions=True
    )
    failed = [p.name for p, r in zip(clips, results) if isinstance(r, Exception)]
    gains = [r for r in results if not isinstance(r, Exception)]
    after = sum(p.stat().st_size for p in clips)
    print(f"{sum(1 for g in gains if g > 0)} clips rognés sur {len(clips)}")
    print(f"{sum(gains):.0f} s de silence retirées")
    print(f"{before / 1e6:.1f} Mo → {after / 1e6:.1f} Mo")
    for name in failed:
        print(f"  ✗ ÉCHEC {name}", file=sys.stderr)
    await write_manifest(collect_corpus(), None)
    if failed:
        sys.exit(f"{len(failed)} clips en échec")


async def synth(eid, spec, sem):
    async with sem:
        voice = VOICES.get(spec["voice"], VOICES[DEFAULT_VOICE])
        out = AUDIO_DIR / f"{eid}.mp3"
        communicate = edge_tts.Communicate(spec["text"], voice, rate=spec["rate"])
        await communicate.save(str(out))
        if FFMPEG:
            await asyncio.to_thread(trim_silence, out)
        print(f"  ✓ {eid}  ({spec['voice']})  « {spec['text'][:60]} »")


async def main():
    if "--trim-all" in sys.argv:
        await trim_all()
        return

    only = None
    force = "--force" in sys.argv
    if "--only" in sys.argv:
        only = sys.argv[sys.argv.index("--only") + 1]

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    old_hashes = json.loads(HASH_FILE.read_text()) if HASH_FILE.exists() else {}

    entries = collect_corpus()
    print(f"{len(entries)} clips dans le corpus")

    todo = {}
    new_hashes = {}
    for eid, spec in entries.items():
        h = hashlib.sha1(
            f"{spec['text']}|{spec['voice']}|{spec['rate']}".encode()
        ).hexdigest()
        new_hashes[eid] = h
        out = AUDIO_DIR / f"{eid}.mp3"
        if only and not eid.startswith(only):
            continue
        if force or old_hashes.get(eid) != h or not out.exists():
            todo[eid] = spec

    print(f"{len(todo)} clips à générer (cache : {len(entries) - len(todo)} à jour)")
    if todo and not FFMPEG:
        print("  ! ffmpeg introuvable : les silences des clips ne seront pas rognés",
              file=sys.stderr)
    sem = asyncio.Semaphore(8)
    results = await asyncio.gather(
        *(synth(eid, spec, sem) for eid, spec in todo.items()),
        return_exceptions=True,
    )
    errors = {
        eid: r
        for eid, r in zip(todo.keys(), results)
        if isinstance(r, Exception)
    }
    failed = list(errors)
    for eid in failed:
        print(f"  ✗ ÉCHEC {eid} : {str(errors[eid])[:120]}", file=sys.stderr)
        new_hashes.pop(eid, None)
        (AUDIO_DIR / f"{eid}.mp3").unlink(missing_ok=True)

    await write_manifest(entries, set(todo))
    HASH_FILE.write_text(json.dumps(new_hashes, indent=0), encoding="utf-8")
    if failed:
        sys.exit(f"{len(failed)} clips en échec — relancer le script")


if __name__ == "__main__":
    asyncio.run(main())
