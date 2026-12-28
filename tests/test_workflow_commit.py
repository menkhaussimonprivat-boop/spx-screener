"""Der Speicherschritt des täglichen Laufs, so ausgeführt, wie GitHub ihn ausführt.

Am 30.11.2026 scheiterte genau dieser Schritt: Im Repository lag neu eine .gitignore mit docs/data/detail, und
"git add" mit einem Ausschluss für denselben Ordner bricht dann mit einem Fehler ab. Die Daten des Laufs gingen
dadurch nicht ins Repository und nicht ins Dashboard. Der Test führt die Zeilen aus der Workflow-Datei selbst aus.
"""
import os
import re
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
        (work / "docs/data/macro.json").write_text('{"v": 1}', encoding="utf-8")
        (work / "docs/data/hits.json").write_text('{"v": 1}', encoding="utf-8")
        (work / "data/state/macro").mkdir(parents=True, exist_ok=True)
        (work / "data/state/macro/shiller.json").write_text('{"series": {}}', encoding="utf-8")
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
            "data/state/signals.json",
            "data/state/macro/shiller.json"} <= files
    for rel in ("docs/data/macro.json", "docs/data/hits.json"):
        assert rel not in files and (work / rel).exists(), rel         # veröffentlicht, nicht gespeichert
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


def _as_in_production(work, env, commit_step) -> None:
    """Ausgangslage wie im echten Repository: .gitignore liegt vor, latest.json ist nicht mehr gespeichert."""
    shutil.copy(os.path.join(ROOT, ".gitignore"), work / ".gitignore")
    git(work, "add", ".gitignore", env=env)
    git(work, "commit", "-q", "-m", "gitignore", env=env)
    git(work, "push", "-q", env=env)
    assert commit_step().returncode == 0


def test_commit_step_survives_a_data_commit_from_the_run_before(repo, tmp_path):
    """Am 02.12.2026 standen zwei Läufe hintereinander in der Warteschlange. Der zweite rechnete auf dem Stand vor dem
    ersten, beide änderten dieselben Datendateien, und der Rebase im Speicherschritt brach mit Konflikten ab: Die Daten
    des zweiten Laufs gingen weder ins Repository noch ins Dashboard. Jetzt gelten in diesem Fall die Dateien des
    späteren Laufs, und neuer Code auf dem Zweig bleibt erhalten."""
    work, env, after_run, commit_step, stored = repo
    _as_in_production(work, env, commit_step)
    for rel, text in (("docs/data/status.json", '{"n_rows": 0}'), ("docs/data/candidates.json", '{"v": 0}'), ("data/state/signals.json", '{"signals": {"alt": 1}}')):
        (work / rel).parent.mkdir(parents=True, exist_ok=True)
        (work / rel).write_text(text, encoding="utf-8")
    git(work, "add", "-A", env=env)
    git(work, "commit", "-q", "-m", "Daten von gestern", env=env)
    git(work, "push", "-q", env=env)

    other = tmp_path / "other"                                         # der Lauf davor: eigene Daten, dazu ein Commit mit neuem Code
    git(tmp_path, "clone", "-q", str(tmp_path / "origin.git"), str(other), env=env)
    for rel, text in (("docs/data/status.json", '{"n_rows": 7}'), ("docs/data/candidates.json", '{"v": 7}'), ("data/state/signals.json", '{"signals": {"lauf_davor": 1}}'),
                      ("data/cache/sec/NUR_DAVOR.json", '{"x": 7}')):
        (other / rel).parent.mkdir(parents=True, exist_ok=True)
        (other / rel).write_text(text, encoding="utf-8")
    git(other, "add", "-A", env=env)
    git(other, "commit", "-q", "-m", "Daten vom Lauf davor", env=env)
    (other / "docs/index.html").write_text("<html>neu", encoding="utf-8")
    git(other, "add", "-A", env=env)
    git(other, "commit", "-q", "-m", "neuer Code", env=env)
    git(other, "push", "-q", env=env)

    after_run()                                                        # dieser Lauf hat auf dem alten Stand gerechnet
    res = commit_step()
    assert res.returncode == 0, res.stdout + res.stderr

    def at_origin(rel: str) -> str:
        return git(tmp_path / "origin.git", "show", f"main:{rel}", env=env)

    assert at_origin("docs/data/status.json") == '{"n_rows": 1}' and at_origin("docs/data/candidates.json") == '{"v": 1}'    # die Daten dieses Laufs gelten
    assert at_origin("data/state/signals.json") == '{"signals": {}}'
    assert at_origin("docs/index.html") == "<html>neu"                                                                    # der neue Code bleibt
    files = stored()
    assert "data/cache/sec.json" not in files and "data/cache/sec/AAPL.json" in files                                     # auch Gelöschtes bleibt gelöscht
    assert "data/cache/sec/NUR_DAVOR.json" not in files                # Datenordner sind der Stand dieses Laufs, nichts wird gemischt
    assert not any(f.startswith("docs/data/detail") or f in ("docs/data/latest.json", "docs/data/latest.csv") for f in files)
    for rel in ("docs/data/detail/AAPL.json", "docs/data/latest.json", "docs/data/latest.csv"):
        assert (work / rel).exists(), rel                              # bleibt für die Veröffentlichung liegen
    assert (work / "docs/index.html").read_text(encoding="utf-8") == "<html>neu"                                          # veröffentlicht wird mit dem neuen Code
    assert git(work, "status", "--porcelain", "--untracked-files=no", env=env) == ""
    assert git(work, "rev-parse", "HEAD", env=env) == git(tmp_path / "origin.git", "rev-parse", "main", env=env)


def test_commit_step_keeps_code_pushed_during_the_run(repo, tmp_path):
    """Der häufige Fall: Während des Laufs kommt nur neuer Code dazu. Die Daten gehen darüber, nichts geht verloren."""
    work, env, after_run, commit_step, stored = repo
    _as_in_production(work, env, commit_step)
    other = tmp_path / "other"
    git(tmp_path, "clone", "-q", str(tmp_path / "origin.git"), str(other), env=env)
    (other / "docs/stock.js").write_text("// neu", encoding="utf-8")
    git(other, "add", "-A", env=env)
    git(other, "commit", "-q", "-m", "neuer Code", env=env)
    git(other, "push", "-q", env=env)
    after_run()
    res = commit_step()
    assert res.returncode == 0, res.stdout + res.stderr
    files = stored()
    assert {"docs/stock.js", "docs/data/candidates.json", "data/state/signals.json"} <= files and "docs/data/latest.json" not in files
    assert (work / "docs/stock.js").exists() and (work / "docs/data/detail/AAPL.json").exists()


def test_commit_step_keeps_stock_lists_changed_during_the_run(repo, tmp_path):
    """data/universe schreibt dieser Lauf nicht. Kommt dort währenddessen etwas dazu, gilt der Stand des Zweigs."""
    work, env, after_run, commit_step, stored = repo
    _as_in_production(work, env, commit_step)
    (work / "data/universe").mkdir(parents=True)
    (work / "data/universe/alt.csv").write_text("alt", encoding="utf-8")
    git(work, "add", "-A", env=env)
    git(work, "commit", "-q", "-m", "Listen", env=env)
    git(work, "push", "-q", env=env)
    other = tmp_path / "other"
    git(tmp_path, "clone", "-q", str(tmp_path / "origin.git"), str(other), env=env)
    (other / "data/universe/extra.csv").write_text("neu", encoding="utf-8")
    (other / "data/universe/alt.csv").unlink()
    git(other, "add", "-A", env=env)
    git(other, "commit", "-q", "-m", "Listen geändert", env=env)
    git(other, "push", "-q", env=env)
    after_run()
    res = commit_step()
    assert res.returncode == 0, res.stdout + res.stderr
    files = stored()
    assert {"data/universe/extra.csv", "data/state/signals.json"} <= files and "data/universe/alt.csv" not in files


def test_run_starts_from_the_head_of_the_branch():
    """Ein Lauf, der in der Warteschlange stand, soll auf dem Stand nach dem Lauf davor rechnen, nicht auf dem Commit,
    der ihn ausgelöst hat."""
    with open(WORKFLOW, encoding="utf-8") as fh:
        wf = yaml.safe_load(fh)
    checkout = next(s for s in wf["jobs"]["run"]["steps"] if str(s.get("uses", "")).startswith("actions/checkout@"))
    assert (checkout.get("with") or {}).get("ref") == "${{ github.ref }}"


def test_repository_ignores_what_the_run_must_not_store():
    """Die Regel in .gitignore und der Speicherschritt müssen dasselbe meinen."""
    with open(os.path.join(ROOT, ".gitignore"), encoding="utf-8") as fh:
        ignored = fh.read().split()
    script = step_script("Ergebnis im Repository speichern")
    assert ":(exclude)" not in script
    for rel in ("docs/data/detail", "docs/data/latest.json", "docs/data/latest.csv", "docs/data/macro.json", "docs/data/hits.json", "docs/data/funds.json", "docs/data/fx"):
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


def test_pages_get_the_checksum_of_their_files_in_the_address(tmp_path):
    """Nach einer Änderung darf der Browser kein altes JavaScript zu neuem HTML nehmen: Jede Datei trägt eine Kennung,
    die sich mit dem Inhalt ändert. Fremde Adressen, Bilder und Daten bleiben, wie sie sind."""
    (tmp_path / "docs/chart").mkdir(parents=True)
    page = ('<link rel="icon" href="icons/icon.svg"><link rel="stylesheet" href="app.css"><a href="./">x</a>'
            '<script src="logic.js"></script><script src="firebase-config.js"></script><script src="https://example.com/x.js"></script>')
    files = {"docs/index.html": page, "docs/logic.js": "1", "docs/firebase-config.js": "2", "docs/app.css": "3",
             "docs/chart/index.html": '<script type="module" src="app.js"></script>', "docs/chart/app.js": "4", "docs/chart/app.css": "5"}

    def stamp(over=None):
        for rel, text in {**files, **(over or {})}.items():
            (tmp_path / rel).write_text(text, encoding="utf-8")
        subprocess.run(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", step_script("Dateien für den Browser kennzeichnen")],
                       cwd=tmp_path, check=True, capture_output=True, text=True)
        return [(tmp_path / f).read_text(encoding="utf-8") for f in ("docs/index.html", "docs/chart/index.html")]

    index, chart = stamp()
    mark = re.search(r"app\.css(\?v=[0-9a-f]{10})\"", index).group(1)
    assert index == page.replace('"app.css"', f'"app.css{mark}"').replace('"logic.js"', f'"logic.js{mark}"').replace('"firebase-config.js"', f'"firebase-config.js{mark}"')
    assert chart == f'<script type="module" src="app.js{mark}"></script>'
    assert stamp()[0] == index                                                  # gleicher Inhalt, gleiche Adresse
    assert mark not in stamp({"docs/chart/app.js": "neu"})[0]


def test_pages_are_marked_after_storing_and_before_publishing():
    with open(WORKFLOW, encoding="utf-8") as fh:
        steps = [s.get("name") for s in yaml.safe_load(fh)["jobs"]["run"]["steps"]]
    order = [steps.index(n) for n in ("Ergebnis im Repository speichern", "Dateien für den Browser kennzeichnen", "Dashboard-Dateien übergeben")]
    assert order == sorted(order)
