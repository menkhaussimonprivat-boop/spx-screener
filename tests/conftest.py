"""Gemeinsame Vorkehrung für alle Tests: Kein Test darf eine echte E-Mail senden."""
import pytest


@pytest.fixture(autouse=True)
def no_mail_secrets(monkeypatch):
    for name in ("SMTP_USER", "SMTP_PASSWORD", "SMTP_HOST", "SMTP_PORT", "MAIL_TO"):
        monkeypatch.delenv(name, raising=False)
