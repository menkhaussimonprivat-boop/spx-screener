"""Der Backtest-Workflow: Die Kombinationsstudie läuft mit den Reihen des Backtests und darf den Bericht nicht gefährden.

Der Speicherschritt wird so ausgeführt, wie GitHub ihn ausführt: einmal mit, einmal ohne Kurzfassung der Studie.
"""
import os
import shutil
import subprocess

import pytest
import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORKFLOW = os.path.join(ROOT, ".github", "workflows", "backtest.yml")
needs_git = pytest.mark.skipif(shutil.which("git") is None or shutil.which("bash") is None, reason="braucht git und bash")


def steps() -> list[dict]:
    with open(WORKFLOW, encoding="utf-8") as fh:
        return yaml.safe_load(fh)["jobs"]["backtest"]["steps"]


def step(name: str) -> dict:
    for s in steps():
        if s.get("name") == name:
            return s
    raise AssertionError(f"Schritt fehlt: {name}")


def test_combinations_run_after_the_backtest_and_before_saving():
    names = [s.get("name") for s in steps()]
    assert names.index("Strategien rechnen") < names.index("Kombinationen rechnen") < names.index("Bericht im Repository speichern")


def test_a_failing_study_does_not_stop_the_backtest_from_being_saved():
    assert step("Kombinationen rechnen").get("continue-on-error") is True
    assert "continue-on-error" not in step("Strategien rechnen") and "continue-on-error" not in step("Bericht im Repository speichern")


def test_both_steps_share_the_computed_series():
    """Ohne gemeinsamen Zwischenspeicher rechnete die Studie alle Reihen für rund 500 Aktien noch einmal."""
    bt, cb = step("Strategien rechnen")["run"], step("Kombinationen rechnen")["run"]
    assert '--features "$RUNNER_TEMP/features.npz"' in bt and '--features "$RUNNER_TEMP/features.npz"' in cb
    assert '--data "$RUNNER_TEMP/export"' in cb


def test_only_the_short_version_goes_into_the_repository():
    cb = step("Kombinationen rechnen")["run"]
    assert "--web docs/data/combos.json" in cb
    assert '--out "$RUNNER_TEMP/' in cb                                  # der volle Bericht (mehrere MB) bleibt im Lauf
    assert "docs/data/combos.json" in step("Bericht im Repository speichern")["run"]


@pytest.fixture()
def repo(tmp_path):
    env = {**os.environ, "GIT_CONFIG_GLOBAL": str(tmp_path / "gitconfig"), "GIT_CONFIG_NOSYSTEM": "1", "GITHUB_REF_NAME": "main",
           "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.com"}
    (tmp_path / "gitconfig").write_text("", encoding="utf-8")
    origin, work = tmp_path / "origin.git", tmp_path / "work"

    def git(cwd, *args):
        return subprocess.run(["git", *args], cwd=cwd, env=env, check=True, capture_output=True, text=True).stdout
    git(tmp_path, "init", "-q", "--bare", "-b", "main", str(origin))
    git(tmp_path, "init", "-q", "-b", "main", str(work))
    (work / "docs/data").mkdir(parents=True)
    (work / "docs/data/backtest.json").write_text('{"alt": 1}', encoding="utf-8")
    git(work, "add", "-A")
    git(work, "commit", "-q", "-m", "Anfang")
    git(work, "remote", "add", "origin", str(origin))
    git(work, "push", "-q", "-u", "origin", "main")

    def save():
        return subprocess.run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", step("Bericht im Repository speichern")["run"]],
                              cwd=work, env=env, capture_output=True, text=True)

    def stored():
        return set(git(origin, "ls-tree", "-r", "--name-only", "main").split())
    return work, save, stored


@needs_git
def test_saving_takes_both_reports(repo):
    work, save, stored = repo
    (work / "docs/data/backtest.json").write_text('{"neu": 2}', encoding="utf-8")
    (work / "docs/data/combos.json").write_text('{"rows": []}', encoding="utf-8")
    res = save()
    assert res.returncode == 0, res.stderr
    assert {"docs/data/backtest.json", "docs/data/combos.json"} <= stored()


@needs_git
def test_saving_works_when_the_study_wrote_nothing(repo):
    """Die Studie ist gescheitert und es gibt noch keine Kurzfassung: Der Backtest wird trotzdem gespeichert."""
    work, save, stored = repo
    (work / "docs/data/backtest.json").write_text('{"neu": 2}', encoding="utf-8")
    res = save()
    assert res.returncode == 0, res.stderr
    assert stored() == {"docs/data/backtest.json"}


@needs_git
def test_saving_without_changes_is_not_an_error(repo):
    work, save, _stored = repo
    res = save()
    assert res.returncode == 0 and "Keine Änderungen" in res.stdout
