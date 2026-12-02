"""Zwischenspeicher mit einer Datei je Aktie.

Früher lag jeder Speicher als eine große Datei im Repository. Bei 500 Aktien ging das; bei mehreren tausend würde
jede Nacht die ganze Datei neu gespeichert, obwohl sich nur wenige Einträge ändern. Eine Datei je Aktie ändert
sich nur, wenn sich ihr Inhalt ändert. Das Abrufdatum steht deshalb nicht in der Datei, sondern gesammelt in
`_index.json`.
"""
from __future__ import annotations

import json
import os
from typing import Any

from .symbols import file_key

INDEX = "_index.json"


class Cache(dict):
    """Wörterbuch Kürzel → Datensatz (mit `fetched_at`), das sich merkt, welche Einträge geändert wurden."""

    def __init__(self, folder: str, legacy: str | None = None):
        super().__init__()
        self.folder = folder
        self.legacy = legacy                      # alte Sammeldatei, wird beim ersten Speichern aufgelöst
        self.dirty: set[str] = set()
        self._dropped: set[str] = set()

    def __setitem__(self, key: str, value: Any) -> None:
        super().__setitem__(key, value)
        self.dirty.add(key)

    def __delitem__(self, key: str) -> None:
        super().__delitem__(key)
        self.dirty.discard(key)
        self._dropped.add(key)

    def _path(self, key: str) -> str:
        return os.path.join(self.folder, file_key(key) + ".json")

    def load(self) -> "Cache":
        index: dict[str, str] = {}
        try:
            with open(os.path.join(self.folder, INDEX), encoding="utf-8") as fh:
                index = json.load(fh)
        except (OSError, json.JSONDecodeError):
            index = {}
        for key, fetched in index.items():
            try:
                with open(self._path(key), encoding="utf-8") as fh:
                    rec = json.load(fh)
            except (OSError, json.JSONDecodeError):
                continue
            if isinstance(rec, dict):
                rec["fetched_at"] = fetched
                dict.__setitem__(self, key, rec)
        if not index and self.legacy and os.path.exists(self.legacy):
            try:
                with open(self.legacy, encoding="utf-8") as fh:
                    old = json.load(fh)
            except (OSError, json.JSONDecodeError):
                old = {}
            for key, rec in (old or {}).items():
                if isinstance(rec, dict):
                    self[key] = rec               # als geändert vormerken: wird beim Speichern als Einzeldatei geschrieben
        return self

    def save(self, clean=None) -> int:
        """Schreibt geänderte Einträge. Gibt zurück, wie viele Dateien sich inhaltlich geändert haben."""
        os.makedirs(self.folder, exist_ok=True)
        written = 0
        for key in sorted(self.dirty):
            rec = {k: v for k, v in self[key].items() if k != "fetched_at"}
            if clean is not None:
                rec = clean(rec)
            text = json.dumps(rec, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
            path = self._path(key)
            try:
                with open(path, encoding="utf-8") as fh:
                    same = fh.read() == text
            except OSError:
                same = False
            if not same:
                with open(path + ".tmp", "w", encoding="utf-8") as fh:
                    fh.write(text)
                os.replace(path + ".tmp", path)
                written += 1
        for key in self._dropped:
            if key not in self:
                try:
                    os.remove(self._path(key))
                except OSError:
                    pass
        index = {k: str(v.get("fetched_at") or "") for k, v in sorted(self.items()) if isinstance(v, dict)}
        with open(os.path.join(self.folder, INDEX + ".tmp"), "w", encoding="utf-8") as fh:
            json.dump(index, fh, ensure_ascii=False, indent=0, sort_keys=True)
        os.replace(os.path.join(self.folder, INDEX + ".tmp"), os.path.join(self.folder, INDEX))
        if self.legacy and os.path.exists(self.legacy):
            os.remove(self.legacy)
        self.dirty.clear()
        self._dropped.clear()
        return written
