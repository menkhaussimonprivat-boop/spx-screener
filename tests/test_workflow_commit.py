"""Der Speicherschritt des täglichen Laufs, so ausgeführt, wie GitHub ihn ausführt.

Am 30.11.2026 scheiterte genau dieser Schritt: Im Repository lag neu eine .gitignore mit docs/data/detail, und
"git add" mit einem Ausschluss für denselben Ordner bricht dann mit einem Fehler ab. Die Daten des Laufs gingen
dadurch nicht ins Repository und nicht ins Dashboard. Der Test führt die Zeilen aus der Workflow-Datei selbst aus.
"""
import os
import shutil
import subprocess

import pytest
import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORKFLOW = os.path.join(ROOT, ".github", "workflows", "screener.yml")
pytestmark = pytest.mark.skipif(shutil.which("git") is None or shutil.which("bash") is None, reason="braucht git und bash")


def step_script(name: str) -> str:
    with open(WORKFLOW, encoding="utf-8") as fh:
        wf = yaml.safe_load(fh)
    for step in wf["jobs"]["run"]["steps"]:
        if step.get("name") == name:
            return step["run"]
    raise AssertionError(f"Schritt fehlt: {name}")


def git(cwd, *args, env=None) -> str:
    return subprocess.run(["git", *args], cwd=cwd, env=env, check=True, capture_output=True, text=True).stdout


@pytest.fixture()
def repo(tmp_path):
    """Ein Repository mit Gegenstück zum Hochladen, in dem Zustand nach dem Rechnen: neue Daten, neue Zeitreihen."""
    env = {**os.environ, "GIT_CONFIG_GLOBAL": str(tmp_path / "gitconfig"), "GIT_CONFIG_NOSYSTEM": "1", "GITHUB_REF_NAME": "main",
           "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.com"}
    (tmp_path / "gitconfig").write_text("", encoding="utf-8")
    origin, work = tmp_path / "origin.git", tmp_path / "work"
    git(tmp_path, "init", "-q", "--bare", "-b", "main", str(origin), env=env)
    git(tmp_path, "init", "-q", "-b", "main", str(work), env=env)
    for rel, text in (("data/cache/sec.json", "{}"), ("docs/data/latest.json", '{"alt": 1}'), ("docs/index.html", "<html>")):
        path = work / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    git(work, "add", "-A", env=env)
    git(work, "commit", "-q", "-m", "Anfang", env=env)
    git(work, "remote", "add", "origin", str(origin), env=env)
    git(work, "push", "-q", "-u", "origin", "main", env=env)

    def after_run():
        (work / "docs/data/latest.json").write_text('{"neu": 2}', encoding="utf-8")
        (work / "docs/data/latest.csv").write_text("ticker\nAAPL\n", encoding="utf-8")
        (work / "docs/data/candidates.json").write_text('{"v": 1}', encoding="utf-8")
        (work / "docs/data/status.json").write_text('{"n_rows": 1}', encoding="utf-8")
        (work / "data/cache/sec.json").unlink()                         # die Sammeldatei wird beim Umstieg aufgelöst …
        (work / "data/cache/sec").mkdir(exist_ok=True)
        (work / "data/cache/sec/AAPL.json").write_text('{"x": 1}', encoding="utf-8")   # … in eine Datei je Aktie
        (work / "data/cache/sec/M_M.NS.json").write_text('{"x": 2}', encoding="utf-8")
        (work / "data/state").mkdir(exist_ok=True)
        (work / "data/state/signals.json").write_text('{"signals": {}}', encoding="utf-8")
        (work / "docs/data/detail").mkdir(exist_ok=True)
        (work / "docs/data/detail/AAPL.json").write_text("{}", encoding="utf-8")

    def commit_step():
        return subprocess.run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", step_script("Ergebnis im Repository speichern")],
                              cwd=work, env=env, capture_output=True, text=True)

    def stored():
        return set(git(origin, "ls-tree", "-r", "--name-only", "main", env=env).split())

    return work, env, after_run, commit_step, stored


@pytest.mark.parametrize("with_gitignore", [True, False])
def test_commit_step_stores_data_but_not_the_detail_files(repo, with_gitignore):
    work, env, after_run, commit_step, stored = repo
    if with_gitignore:
        shutil.copy(os.path.join(ROOT, ".gitignore"), work / ".gitignore")
        git(work, "add", ".gitignore", env=env)
        git(work, "commit", "-q", "-m", "gitignore", env=env)
        git(work, "push", "-q", env=env)
    after_run()
    res = commit_step()
    assert res.returncode == 0, res.stderr
    files = stored()
    assert {"docs/data/candidates.json", "docs/data/status.json", "data/cache/sec/AAPL.json", "data/cache/sec/M_M.NS.json",
            "data/state/signals.json"} <= files
    assert "data/cache/sec.json" not in files                          # die alte Sammeldatei ist auch im Repository weg
    # Große Ergebnisdatei und Zeitreihen: veröffentlicht, aber nicht gespeichert (auch die früher gespeicherte Fassung verschwindet)
    assert not any(f.startswith("docs/data/detail") or f in ("docs/data/latest.json", "docs/data/latest.csv") for f in files)
    for rel in ("docs/data/detail/AAPL.json", "docs/data/latest.json", "docs/data/latest.csv"):
        assert (work / rel).exists(), rel                              # bleibt für die Veröffentlichung liegen


def test_commit_step_without_changes_is_not_an_error(repo):
    work, env, _after_run, commit_step, stored = repo
    assert commit_step().returncode == 0                               # Umstieg: nimmt die früher gespeicherte latest.json aus dem Repository
    assert "docs/data/latest.json" not in stored() and (work / "docs/data/latest.json").exists()
    before = git(work, "rev-parse", "HEAD", env=env)
    res = commit_step()
    assert res.returncode == 0 and "Keine Änderungen" in res.stdout
    assert git(work, "rev-parse", "HEAD", env=env) == before


def test_repository_ignores_what_the_run_must_not_store():
    """Die Regel in .gitignore und der Speicherschritt müssen dasselbe meinen."""
    with open(os.path.join(ROOT, ".gitignore"), encoding="utf-8") as fh:
        ignored = fh.read().split()
    script = step_script("Ergebnis im Repository speichern")
    assert ":(exclude)" not in script
    for rel in ("docs/data/detail", "docs/data/latest.json", "docs/data/latest.csv"):
        assert rel in ignored or rel + "/" in ignored, rel
        assert rel in script.split("--ignore-unmatch --")[1], rel


def test_request_file_can_ask_for_more_yahoo_lookups(tmp_path):
    """Die Zeilen, mit denen der Lauf die Obergrenze aus der Anforderungsdatei liest, so ausgeführt wie auf GitHub."""
    script = step_script("Screener ausführen")
    head = script.split("python -m screener.run")[0] + 'echo "max=${REFRESH_MAX:-} min=${REFRESH_MINUTES:-} args=$*"\n'
    work = tmp_path / "w"
    (work / ".github").mkdir(parents=True)
    (work / ".github" / "screener.request").write_text("Anforderung 7\nrefresh_max=1500\nrefresh_minutes=90\n", encoding="utf-8")

    def run_head(event, extra=None):
        env = {"PATH": os.environ["PATH"], "GITHUB_EVENT_NAME": event, "TICKERS": "", "LIMIT": "0", "REFRESH_MAX": "", "RUNNER_TEMP": str(tmp_path), **(extra or {})}
        return subprocess.run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", head], cwd=work, env=env, capture_output=True, text=True)

    res = run_head("push")
    assert res.returncode == 0 and "max=1500 min=90 args=" in res.stdout, res.stdout + res.stderr
    res = run_head("schedule")                                         # der nächtliche Lauf bleibt beim Standard
    assert "max= min= args=" in res.stdout
    res = run_head("workflow_dispatch", {"REFRESH_MAX": "800", "LIMIT": "5"})
    assert "max=800 min= args=--limit 5 --out" in res.stdout


def test_request_file_starts_a_full_run():
    with open(WORKFLOW, encoding="utf-8") as fh:
        wf = yaml.safe_load(fh)
    on = wf.get("on") or wf.get(True)                                   # YAML liest das Wort "on" als Wahrheitswert
    assert on["push"]["paths"] == [".github/screener.request"] and on["push"]["branches"] == ["main"]
    assert os.path.exists(os.path.join(ROOT, ".github", "screener.request"))
