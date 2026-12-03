"""Gemeinsame Vorkehrungen für alle Tests: Kein Test darf eine echte E-Mail senden oder Makrodaten aus dem Internet holen."""
import pytest

from screener import macro


@pytest.fixture(autouse=True)
def no_mail_secrets(monkeypatch):
    for name in ("SMTP_USER", "SMTP_PASSWORD", "SMTP_HOST", "SMTP_PORT", "MAIL_TO"):
        monkeypatch.delenv(name, raising=False)


@pytest.fixture(autouse=True)
def no_macro_downloads(monkeypatch):
    def blocked(*args, **kwargs):
        raise RuntimeError("Tests laufen ohne Internet")

    monkeypatch.setattr(macro, "_get", blocked)
    monkeypatch.setattr(macro, "_yahoo", blocked)
