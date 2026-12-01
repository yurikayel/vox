#!/usr/bin/env python3
"""Generate docs/release-metadata.json and sync README release table."""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SW_JS = ROOT / "client" / "sw.js"
README = ROOT / "README.md"
METADATA = ROOT / "docs" / "release-metadata.json"


def _run(cmd: list[str], *, cwd: Path = ROOT) -> str:
    out = subprocess.run(
        cmd,
        cwd=cwd,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return out.stdout.strip()


def git_short_sha() -> str:
    return _run(["git", "rev-parse", "--short", "HEAD"])


def git_branch() -> str:
    branch = _run(["git", "rev-parse", "--abbrev-ref", "HEAD"])
    return branch if branch != "HEAD" else "detached"


def parse_cache_name(sw_js: Path = SW_JS) -> str:
    text = sw_js.read_text(encoding="utf-8")
    m = re.search(r'const\s+CACHE_NAME\s*=\s*"([^"]+)"', text)
    if not m:
        raise SystemExit(f"CACHE_NAME not found in {sw_js}")
    return m.group(1)


def count_tests() -> tuple[int, int]:
    js_cmd = ["node", "--test", "tests/*.test.js"]
    py_cmd = [
        "python",
        "-m",
        "unittest",
        "discover",
        "-s",
        "relay",
        "-p",
        "test_*.py",
    ]
    run_kw = dict(
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        shell=sys.platform == "win32",
    )
    js_out = subprocess.run(js_cmd, **run_kw)
    py_out = subprocess.run(py_cmd, **run_kw)
    if js_out.returncode != 0:
        sys.stderr.write(js_out.stdout + js_out.stderr)
        raise SystemExit("test:client failed")
    if py_out.returncode != 0:
        sys.stderr.write(py_out.stdout + py_out.stderr)
        raise SystemExit("test:relay failed")
    js_m = re.search(r"ℹ tests (\d+)", js_out.stdout + js_out.stderr)
    py_m = re.search(r"Ran (\d+) tests", py_out.stdout + py_out.stderr)
    if not js_m or not py_m:
        raise SystemExit("Could not parse test counts from npm output")
    js_n = int(js_m.group(1))
    py_n = int(py_m.group(1))
    return js_n, py_n


def build_metadata(*, count: bool) -> dict:
    js_n, py_n = count_tests() if count else (None, None)
    if not count and METADATA.is_file():
        prev = json.loads(METADATA.read_text(encoding="utf-8"))
        js_n = int(prev["test_js"])
        py_n = int(prev["test_python"])
    elif js_n is None or py_n is None:
        raise SystemExit("test counts required")
    return {
        "git_sha": git_short_sha(),
        "branch": git_branch(),
        "test_js": js_n,
        "test_python": py_n,
        "test_total": js_n + py_n,
        "cache_name": parse_cache_name(),
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


def write_metadata(meta: dict) -> None:
    METADATA.parent.mkdir(parents=True, exist_ok=True)
    METADATA.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")


def patch_readme(meta: dict) -> bool:
    text = README.read_text(encoding="utf-8")
    sha = meta["git_sha"]
    js_n = meta["test_js"]
    py_n = meta["test_python"]
    total = meta["test_total"]
    cache = meta["cache_name"]
    sw_short = re.sub(r"^vox-pwa-", "", cache).replace("-", "--")

    replacements = [
        (
            re.compile(r"(\| \*\*(?:Commit )?SHA\*\* \| `)[^`]+(` \|)"),
            rf"\g<1>{sha}\2",
        ),
        (
            re.compile(
                r"(\| \*\*Su.{1,3}te de Testes\*\* \| )"
                r"\*\*\d+\*\* \(`\d+` JS \+ `\d+` Python\)( \|)"
            ),
            rf"\g<1>**{total}** (`{js_n}` JS + `{py_n}` Python)\2",
        ),
        (
            re.compile(r"(\| \*\*Service [Ww]orker\*\* \| `)[^`]+(` \|)"),
            rf"\g<1>{cache}\2",
        ),
        (
            re.compile(
                r"(Executa \*\*)\d+ testes unit.{1,3}rios e de integra.{1,4}o"
                r"(\*\* \()\d+( testes Node\.js nativos \+ )\d+( testes em Python stdlib\)\.)"
            ),
            rf"\g<1>{total} testes unitários e de integração\g<2>{js_n}\g<3>{py_n}\g<4>",
        ),
        (
            re.compile(
                r"(badge/tests-)\d+(%20passing-success\.svg)"
            ),
            rf"\g<1>{total}\2",
        ),
        (
            re.compile(r"(badge/SW-)[^-]+(?:--[^-]+)*(-informational\.svg)"),
            rf"\g<1>{sw_short}\2",
        ),
    ]
    new_text = text
    for pattern, repl in replacements:
        new_text = pattern.sub(repl, new_text, count=1)
    if new_text == text:
        print("README: no release-line patterns matched (table/footer unchanged)")
        return False
    README.write_text(new_text, encoding="utf-8")
    return True


def sync_shell_assets() -> None:
    """Fecha o SHELL_ASSETS do client/sw.js sobre o grafo do boot offline (F95), antes de medir o corte."""
    out = subprocess.run(
        ["node", "scripts/sync-shell-assets.mjs", "--write"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        shell=sys.platform == "win32",
    )
    sys.stdout.write(out.stdout)
    if out.returncode != 0:
        sys.stderr.write(out.stdout + out.stderr)
        raise SystemExit("sync-shell-assets failed")


FRAGMENT_DIR = "changelog.d"
ENTRY_RE = re.compile(r"^- ([^:\n]{2,80}): (\S.{0,1599})$")
UNRELEASED = "## [Não lançado]"


def list_fragments(root: Path) -> list[Path]:
    """Fragmentos `changelog.d/*.md`, sem o README da pasta."""
    folder = root / FRAGMENT_DIR
    if not folder.is_dir():
        return []
    return sorted(p for p in folder.glob("*.md") if p.name != "README.md")


def read_fragment(path: Path) -> tuple[list[str], list[str]]:
    """Entradas e erros (`arquivo:linha: motivo`) de um fragmento."""
    raw = path.read_bytes().decode("utf-8")
    entries: list[str] = []
    errors: list[str] = []
    if raw.startswith("﻿"):
        errors.append(f"{path.name}:1: o arquivo começa com BOM")
        raw = raw.lstrip("﻿")
    for n, line in enumerate(re.split(r"\r?\n", raw), 1):
        if line == "":
            continue
        if ENTRY_RE.match(line):
            entries.append(line)
        else:
            errors.append(f"{path.name}:{n}: fora do formato `- área: texto`")
    if not entries and not errors:
        errors.append(f"{path.name}:1: o fragmento não tem entrada")
    return entries, errors


def added_at(root: Path, path: Path, now: float) -> float:
    """Quando o fragmento entrou no git (`%ct` do commit que o adicionou); sem commit, agora."""
    try:
        out = _run(
            ["git", "log", "-1", "--diff-filter=A", "--format=%ct", "--", path.relative_to(root).as_posix()],
            cwd=root,
        )
    except (subprocess.CalledProcessError, OSError):
        return now
    return float(out) if out else now


def unreleased_bounds(lines: list[str]) -> tuple[int, int]:
    """Índice do cabeçalho *Não lançado* e do próximo `## `, ou o fim."""
    if UNRELEASED not in lines:
        raise SystemExit(f"CHANGELOG.md sem a seção `{UNRELEASED}`")
    start = lines.index(UNRELEASED)
    end = next((i for i in range(start + 1, len(lines)) if lines[i].startswith("## ")), len(lines))
    return start, end


def unreleased_items(lines: list[str], start: int, end: int) -> list[str]:
    """Itens `- ` já escritos em *Não lançado*; texto solto na seção é recusado para não se perder."""
    stray = [ln for ln in lines[start + 1 : end] if ln.strip() and not ln.startswith("- ")]
    if stray:
        raise SystemExit(f"Não lançado tem linha que não é item e não pode ser compilada: {stray[0][:80]}")
    return [ln for ln in lines[start + 1 : end] if ln.startswith("- ")]


def dedup(entries: list[str]) -> list[str]:
    """Tira repetição exata, mantendo a primeira ocorrência."""
    seen: set[str] = set()
    return [e for e in entries if not (e in seen or seen.add(e))]


def collect_fragments(root: Path) -> tuple[list[Path], list[str]]:
    """Lê todos os fragmentos; qualquer erro aborta com a lista, sem escrever nada. Ordem: do mais novo ao mais velho."""
    paths = list_fragments(root)
    errors: list[str] = []
    entries: dict[Path, list[str]] = {}
    for path in paths:
        got, errs = read_fragment(path)
        entries[path] = got
        errors.extend(errs)
    if errors:
        sys.stderr.write("\n".join(errors) + "\n")
        raise SystemExit(2)
    now = time.time()
    ordered = sorted(paths, key=lambda p: (-added_at(root, p, now), p.name))
    return ordered, [e for p in ordered for e in entries[p]]


def build_section(date: str, line: str, summary: str, entries: list[str]) -> list[str]:
    """Linhas da seção datada nova."""
    out = [f"## [{date}] — SW `{line}` (corte `develop → main`)", ""]
    if summary:
        out += [f"*{summary}*", ""]
    return out + entries


def compile_changelog(root: Path, date: str, cache_name: str, summary: str = "", dry_run: bool = False) -> bool:
    """Junta os fragmentos e os itens de *Não lançado* numa seção datada; devolve se escreveu algo."""
    changelog = root / "CHANGELOG.md"
    fragments, from_fragments = collect_fragments(root)
    lines = changelog.read_bytes().decode("utf-8").replace("\r\n", "\n").split("\n")
    start, end = unreleased_bounds(lines)
    entries = dedup(from_fragments + unreleased_items(lines, start, end))
    if not entries:
        print("nada a compilar")
        return False
    line = re.sub(r"^vox-pwa-", "", cache_name)
    if any(ln.startswith("## [") and f"SW `{line}`" in ln for ln in lines):
        sys.stderr.write(f"CHANGELOG.md já tem a seção do SW `{line}`; não se corta duas vezes\n")
        raise SystemExit(2)
    section = build_section(date, line, summary, entries)
    if dry_run:
        print("\n".join(section))
        print(f"(dry-run) consumiria {len(fragments)} fragmento(s): " + ", ".join(p.name for p in fragments))
        return False
    merged = lines[: start + 1] + [""] + section + [""] + lines[end:]
    changelog.write_bytes("\n".join(merged).encode("utf-8"))
    for path in fragments:
        path.unlink()
    print(f"CHANGELOG.md: seção {date} com {len(entries)} entrada(s); {len(fragments)} fragmento(s) consumido(s)")
    return True


def run_changelog(args: argparse.Namespace) -> None:
    """Fluxo `--changelog`: só compila; não roda testes nem mexe no README e no metadata."""
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    root = Path(args.root).resolve() if args.root else ROOT
    date = args.date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    compile_changelog(root, date, parse_cache_name(root / "client" / "sw.js"), args.summary, args.dry_run)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--metadata-only",
        action="store_true",
        help="Write docs/release-metadata.json only (no README)",
    )
    parser.add_argument(
        "--no-test-run",
        action="store_true",
        help="Reuse test counts from existing metadata if present",
    )
    parser.add_argument(
        "--no-sync-shell",
        action="store_true",
        help="Do not close SHELL_ASSETS in client/sw.js (the cut closes it by default)",
    )
    parser.add_argument(
        "--changelog",
        action="store_true",
        help="Compila changelog.d/*.md numa seção datada do CHANGELOG.md (só isso: sem testes, README nem metadata)",
    )
    parser.add_argument("--summary", default="", help="Linha-resumo em itálico da seção nova (com --changelog)")
    parser.add_argument("--dry-run", action="store_true", help="Com --changelog: mostra a seção e não escreve nada")
    parser.add_argument("--root", default=None, help="Raiz do repositório (com --changelog; para os testes)")
    parser.add_argument("--date", default=None, help="Data da seção, AAAA-MM-DD (com --changelog; padrão hoje, UTC)")
    args = parser.parse_args()
    if args.changelog:
        run_changelog(args)
        return
    if args.root or args.summary or args.dry_run or args.date:
        raise SystemExit("--root, --summary, --dry-run e --date só valem com --changelog")
    if not args.metadata_only and not args.no_sync_shell:
        sync_shell_assets()
    meta = build_metadata(count=not args.no_test_run)
    write_metadata(meta)
    print(json.dumps(meta, indent=2))
    if not args.metadata_only:
        if patch_readme(meta):
            print(f"Updated {README.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
