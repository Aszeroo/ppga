#!/usr/bin/env python3
"""Content-integrity gate for the seeded (database) curriculum copy.

CI runs this on every PR from the `Typecheck` job, where there is no
Postgres. It therefore defaults to REPLAYING the migrations deterministically
into an in-memory table map and validating the EFFECTIVE state — the same
state `supabase db reset` produces locally. A plain file scan would be wrong:
the original seeds (20260926000600..001200) carry corrupted Thai that later
repair migrations UPDATE (notably 20261019000200_repair_thai_copy.sql), so
only the effective state converges.

The Thai rules are NOT duplicated here — `scripts/validate-thai.py` owns
them, and this script imports `check_marks` / `check_ascii_in_word` from it.
The placeholder rule follows test/seam/knowledge-content.test.ts: the bare
word "placeholder" is legitimate PowerPoint vocabulary in authored copy, so
only the seed-marker SHAPES are rejected (`placeholder-NN:` /
`placeholder question` / `option-a (placeholder…`).

The CAI assessment blueprint (#72/#77) rides the same two modes so replay and
live scan agree on the same seed set. Content tickets #78-#84 have landed, so
the checks are enforced in CI with `--strict`:

  * Chapter bank checks run for every chapter that HAS bank rows: pre and post
    banks both exist, equal item counts, the same `objective_key` set, exactly
    one correct option per item, no duplicate option keys, and valid
    phase/form values. A chapter with no bank rows is reported as pending.
  * Knowledge Mission checks run when a chapter has mission rows: one mission,
    5-7 questions, three options each, exactly one correct. A chapter with no
    mission rows is reported as `pending content #78+`.
  * Mini-check coverage runs for every chapter lesson that has steps: at least
    one check step with a bilingual explanation and an answer key naming one
    of 2-4 options. A lesson with no steps is pending.
  * The global Research Pre-Test and Final Test checks run only when a CAI
    instrument version exists: exactly 50 items, every chapter represented,
    the Final Test interleaved rather than grouped by chapter, and the same
    objective coverage in both. Absent instruments are pending #83/#84. The
    legacy `2026.09.1` one-item sample is out of scope; a version is CAI when
    its version differs from that sample, its item count differs, or an item
    carries a `chapter_key`.
  * Learning Arcade rows are scanned too: `ppg_games` (title_th,
    description_th), `ppg_game_items` (prompt_th, explanation_th) and the
    nested payload JSON strings. Game-shape checks verify the interactive
    templates: slide_clinic (slide lines capped at 20, two unique zones, 4-5
    unique tools, canonical `zN=<tool>|...` answer), chart_lab (story,
    non-empty preview labels title_th/axis_x_th/axis_y_th/legend_th, data
    labels/values arrays, chart + element option sets, canonical
    `type=<chart>|elements=<sorted + joined>` answer), stage_cue (scene,
    three slots whose object_key references scene.objects, 4-5 cues with valid
    effects, canonical `sN=<cue>|...` answer), story_order (scene title, 4-6
    unique sN slots, 4-6 unique cards with text_th, canonical
    `sN=<card>|...` answer using every card once), and hotspot (surface
    ribbon|smartart|table|delivery, headline, 1-3 groups with 4-8 unique
    hotspots total, canonical `pick=<hotspot>` answer naming a real hotspot).
    GAME-05 content also rejects Thai-char + single space + Thai-char (word-by-
    word Thai spacing; spaces around English/digits stay allowed) and answer-
    pattern leaks: story_order cards presentation order must differ from the
    decoded answer order and must not be a predictable sequential key order;
    answer keys must vary across a game's items; slide_clinic answers must
    vary; hotspot answers must not consistently be the first hotspot and their
    positions must vary across items. Every game has at least one item,
    payloads carry no answer-key/explanation fields, and no seed-marker shapes
    remain. The 9 arcade roster game keys with 54 items must exist; migration-
    only replay asserts they are seeded draft (D7 gate), while the local seed
    publishes them for live scans. `--self-test` runs synthetic checks for
    these game rules without a DB.
  * A static scan rejects learner-readable RPC projections that expose
    `is_correct`, `answer_key` or `check_answer_key` (the discipline
    `test/unit/chapterTestGuard.test.ts` pins for the chapter bank).

`--strict` turns every pending item into a failure. CI runs both the replay
gate (typecheck job) and the live scan (e2e job) with `--strict`; the current
seed set has no pending content items.

Usage:
  python3 scripts/validate-content.py                 # auto: live DB if up, else replay
  python3 scripts/validate-content.py --mode replay   # deterministic, no DB needed
  python3 scripts/validate-content.py --mode live     # scan the local Supabase DB
  python3 scripts/validate-content.py --migrations DIR # replay an alternate directory
  python3 scripts/validate-content.py --strict        # pending content fails the run

Findings name the exact chapter / phase / form / item / objective / column /
value (and table / primary key where the Thai-copy rules apply). Exit 1 when
there is at least one finding (or an unrecoverable replay error).
"""
from __future__ import annotations

import argparse
import importlib.util
import math
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_MIGRATIONS = ROOT / "supabase" / "migrations"
THAI_VALIDATOR = Path(__file__).resolve().parent / "validate-thai.py"

# table -> (primary-key columns, seeded Thai-bearing columns to scan).
# User-generated runtime columns (responses.*, submissions.review_notes_th,
# rubric_reviews.feedback_th) are deliberately excluded: they are not seeds.
CONTENT_TABLES = {
    "ppg_skill_domains": (["domain"], ["label_th"]),
    "ppg_courses": (["course_key"], ["title_th"]),
    "ppg_course_content": (["lesson_key"], ["title_th"]),
    "ppg_modules": (["module_key"], ["title_th", "summary_th"]),
    "ppg_lessons": (
        ["lesson_key"],
        ["title_th", "what_learn_th", "why_th", "body_th", "what_next_th"],
    ),
    "ppg_practical_missions": (
        ["module_key"],
        ["scenario_th", "requirements_th", "expected_out_th"],
    ),
    "ppg_rubric_criteria": (["criterion_key"], ["label_th"]),
    "ppg_rub_descriptors": (["criterion_key", "score_band"], ["descriptor_th"]),
    "ppg_badge_types": (["badge_key"], ["label_th", "award_rule_th"]),
    "ppg_knowledge_missions": (["module_key"], ["instructions_th"]),
    "ppg_knowledge_mission_questions": (
        ["module_key", "order_index", "option_key"],
        ["prompt_th", "option_th", "explanation_th", "review_th"],
    ),
    "ppg_self_check_questions": (
        ["lesson_key", "order_index", "option_key"],
        ["prompt_th", "option_th"],
    ),
    "ppg_chapter_test_questions": (
        ["chapter_key", "phase", "form", "order_index", "option_key"],
        ["prompt_th", "option_th"],
    ),
    "ppg_lesson_steps": (
        ["lesson_key", "order_index"],
        ["body_th", "check_prompt_th", "check_explanation_th"],
    ),
    "ppg_lesson_step_options": (
        ["lesson_key", "step_order_index", "option_key"],
        ["option_th"],
    ),
    "ppg_games": (["game_key"], ["title_th", "description_th"]),
    "ppg_game_items": (["game_key", "order_index"], ["prompt_th", "explanation_th"]),
}

# Content tables whose Thai copy also rides inside a jsonb column. Game item
# payloads carry the mock slide/options/cards shown to the learner.
JSON_CONTENT_TABLES = {
    "ppg_game_items": (["game_key", "order_index"], "payload"),
}

# Instrument tables: the Thai copy rides inside the `items` jsonb.
INSTRUMENT_TABLES = {
    "ppg_pretest_instruments": (["version"], "items"),
    "ppg_posttest_instruments": (["version"], "items"),
    "ppg_survey_instruments": (["version"], "items"),
}

# Learning Arcade game-shape checks (GAME-04 / D7 content review).
GAME_TEMPLATES = (
    "slide_clinic",
    "chart_lab",
    "stage_cue",
    "story_order",
    "hotspot",
    "scenario_branch",
)
SEEDED_GAME_TEMPLATES = (
    "slide_clinic",
    "chart_lab",
    "stage_cue",
    "story_order",
    "hotspot",
)
FORBIDDEN_PAYLOAD_KEY_RE = re.compile(
    r"check_answer_key|answer_key|explanation_th|is_correct|correct_answer",
    re.IGNORECASE,
)
GAME_ITEM_KEY_RE = re.compile(r"^[a-z0-9_]+$")
GAME_ZONE_KEY_RE = re.compile(r"^z[1-9][0-9]*$")
GAME_SLOT_KEY_RE = re.compile(r"^s[1-9][0-9]*$")
SLIDE_CLINIC_ANSWER_RE = re.compile(
    r"^z[1-9][0-9]*=[a-z0-9_]+(\|z[1-9][0-9]*=[a-z0-9_]+)*$"
)
CHART_LAB_ANSWER_RE = re.compile(
    r"^type=[a-z0-9_]+\|elements=([a-z0-9_]+(\+[a-z0-9_]+)*)?$"
)
STAGE_CUE_ANSWER_RE = re.compile(
    r"^s[1-9][0-9]*=[a-z0-9_]+(\|s[1-9][0-9]*=[a-z0-9_]+)*$"
)
STORY_ORDER_ANSWER_RE = re.compile(
    r"^s[1-9][0-9]*=[a-z0-9_]+(\|s[1-9][0-9]*=[a-z0-9_]+)*$"
)
HOTSPOT_ANSWER_RE = re.compile(r"^pick=[a-z0-9_]+$")
GAME_HOTSPOT_SURFACES = ("ribbon", "smartart", "table", "delivery")
CHART_LAB_CHART_KEYS = ("pie", "column", "line", "scatter")
CHART_LAB_ELEMENT_KEYS = ("title", "legend", "data_labels", "axis_titles")
GAME_STAGE_CUE_EFFECTS = ("fade", "slide", "zoom", "pop", "pulse", "exit")
GAME_MAX_SLIDE_LINES = 20
# Phase 3 arcade roster (GAME-04/GAME-05): key -> (chapter_key, template, items).
ARCADE_GAME_SHAPES = {
    "chapter-01-slide-storyline": ("chapter-01", "story_order", 6),
    "chapter-02-storyboard-builder": ("chapter-02", "story_order", 6),
    "chapter-03-ribbon-rush": ("chapter-03", "hotspot", 6),
    "chapter-04-text-doctor": ("chapter-04", "slide_clinic", 6),
    "chapter-05-object-fixer": ("chapter-05", "slide_clinic", 6),
    "chapter-06-chart-match": ("chapter-06", "chart_lab", 6),
    "chapter-07-diagram-detective": ("chapter-07", "hotspot", 6),
    "chapter-08-timing-director": ("chapter-08", "stage_cue", 6),
    "chapter-09-presentation-day": ("chapter-09", "hotspot", 6),
}
ARCADE_GAME_ITEM_COUNT = 54
# GAME-05 content (the six new chapter games) uses natural Thai without
# inserted spaces between Thai words. The three pre-GAME-05 MVP games keep
# their original reviewed clause spacing, so the spacing rule targets the
# GAME-05 roster; mixed spacing around English/digit tokens is always allowed
# because only a Thai char + single space + Thai char sequence is rejected.
GAME05_GAME_KEYS = (
    "chapter-01-slide-storyline",
    "chapter-02-storyboard-builder",
    "chapter-03-ribbon-rush",
    "chapter-05-object-fixer",
    "chapter-07-diagram-detective",
    "chapter-09-presentation-day",
)

# The seed-marker shapes (case-insensitive), matching the seam's POSIX
# classes: placeholder-02 / placeholder question / option-a (placeholder…
MARKER_RE = re.compile(
    r"placeholder\s*[-_]?\s*(?:question|\d+)|option-[abc]\s*\(\s*placeholder",
    re.IGNORECASE,
)

# CAI assessment blueprint (#72/#77).
CHAPTER_KEY_RE = re.compile(r"^chapter-\d{2}$")
# The #61 legacy sample instrument: one item, no chapter keys. It is not a CAI
# instrument; any other version (or this version once its shape changes) is.
LEGACY_INSTRUMENT_VERSION = "2026.09.1"
LEGACY_INSTRUMENT_SAMPLE_ITEMS = 1
FORBIDDEN_KEY_COLUMNS = ("is_correct", "answer_key", "check_answer_key")
INSTRUMENT_TICKETS = {"pretest": "#83", "posttest": "#84"}
INSTRUMENT_LABELS = {"pretest": "research-pretest", "posttest": "final-test"}


def load_thai_rules():
    # Importing the sibling validator must not leave a __pycache__ artifact
    # (the repo never commits one).
    sys.dont_write_bytecode = True
    spec = importlib.util.spec_from_file_location("ppga_validate_thai", THAI_VALIDATOR)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


THAI = load_thai_rules()


def thai_findings(value: str):
    """The structural Thai reasons for one string (same rules as locale JSON)."""
    return list(THAI.check_marks(value)) + list(THAI.check_ascii_in_word(value))


def marker_findings(value: str):
    return [
        f"seed-marker: '{m.group(0)}' is a placeholder seed shape"
        for m in MARKER_RE.finditer(value)
    ]


def thai_word_spacing_reason(value: str):
    """Reason when a Thai char + single space + Thai char appears in copy.

    Spaces around English tokens, digits, punctuation, or line starts are
    legitimate mixed spacing and do not trigger; only a literal space with a
    Thai character on both sides is rejected.
    """
    for index in range(1, len(value) - 1):
        if (
            value[index] == " "
            and THAI.is_thai(value[index - 1])
            and THAI.is_thai(value[index + 1])
        ):
            snippet = value[max(0, index - 12): index + 13]
            return (
                f"thai-word-spacing: single space between Thai characters at "
                f"index {index}: {snippet!r}"
            )
    return None


def walk_json_strings(node, path=()):
    """Yield (json.path, string) for every string leaf in an instrument item."""
    if isinstance(node, dict):
        for key, child in node.items():
            yield from walk_json_strings(child, path + (str(key),))
    elif isinstance(node, list):
        for index, child in enumerate(node):
            yield from walk_json_strings(child, path + (str(index),))
    elif isinstance(node, str):
        yield ".".join(path), node


def check_row(source, table, pk, row):
    """Findings for every scanned Thai column of one effective row."""
    findings = []
    key = ", ".join(str(row.get(k)) for k in pk)
    _, columns = CONTENT_TABLES[table]
    for column in columns:
        value = row.get(column)
        if not isinstance(value, str) or not value:
            continue
        for reason in thai_findings(value) + marker_findings(value):
            findings.append(
                f"FAILED {source}: table={table} pk=({key}) column={column}: "
                f"{reason}: {value!r}"
            )
    return findings


def check_json_column(source, table, pk, column, row):
    findings = []
    key = ", ".join(str(row.get(k)) for k in pk)
    value = row.get(column)
    if not isinstance(value, str) or not value:
        return findings
    try:
        document = json.loads(value)
    except json.JSONDecodeError as exc:
        findings.append(
            f"FAILED {source}: table={table} pk=({key}) column={column}: "
            f"invalid-json: {exc}"
        )
        return findings
    for path, text in walk_json_strings(document):
        for reason in thai_findings(text) + marker_findings(text):
            findings.append(
                f"FAILED {source}: table={table} pk=({key}) column={column}.{path}: "
                f"{reason}: {text!r}"
            )
    return findings


def check_instrument_row(source, table, row):
    pk = INSTRUMENT_TABLES[table][0]
    _, column = INSTRUMENT_TABLES[table]
    return check_json_column(source, table, pk, column, row)


# ---------------------------------------------------------------------------
# Deterministic migration replayer
# ---------------------------------------------------------------------------

DOLLAR = re.compile(r"\$[A-Za-z_0-9]*\$")


def strip_comments_and_split(sql: str):
    """Split SQL into statements, ignoring `--` comments and dollar-quoted bodies.

    Dollar-quoted contents stay attached to their statement (a function body
    is never mistaken for a top-level INSERT), but comments are dropped and
    semicolons inside strings/dollar quotes never split.
    """
    statements = []
    current = []
    i = 0
    length = len(sql)
    while i < length:
        ch = sql[i]
        if ch == "'":
            start = i
            i += 1
            while i < length:
                if sql[i] == "'":
                    if i + 1 < length and sql[i + 1] == "'":
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            current.append(sql[start:i])
        elif ch == '"':
            start = i
            i += 1
            while i < length:
                if sql[i] == '"':
                    i += 1
                    break
                i += 1
            current.append(sql[start:i])
        elif ch == "-" and i + 1 < length and sql[i + 1] == "-":
            while i < length and sql[i] != "\n":
                i += 1
            current.append(" ")
        elif ch == "$":
            match = DOLLAR.match(sql, i)
            if match:
                tag = match.group(0)
                end = sql.find(tag, match.end())
                if end == -1:
                    end = length - len(tag)
                i = end + len(tag)
                current.append(sql[match.start() : i])
            else:
                current.append(ch)
                i += 1
        elif ch == ";":
            statement = "".join(current).strip()
            if statement:
                statements.append(statement)
            current = []
            i += 1
        else:
            current.append(ch)
            i += 1
    tail = "".join(current).strip()
    if tail:
        statements.append(tail)
    return statements


def split_top_level(text: str, separator: str):
    """Split `text` on a literal separator outside strings and parentheses."""
    parts = []
    current = []
    depth = 0
    i = 0
    while i < len(text):
        ch = text[i]
        if ch == "'":
            start = i
            i += 1
            while i < len(text):
                if text[i] == "'":
                    if i + 1 < len(text) and text[i + 1] == "'":
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            current.append(text[start:i])
            continue
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        elif depth == 0 and text.startswith(separator, i):
            parts.append("".join(current).strip())
            current = []
            i += len(separator)
            continue
        current.append(ch)
        i += 1
    parts.append("".join(current).strip())
    return parts


def split_top_level_commas(text: str):
    return split_top_level(text, ",")


def parse_scalar(token: str):
    """Parse one SQL literal used by the content seeds (no E'' in this repo)."""
    token = token.strip()
    # Drop a trailing ::type cast, iteratively (e.g. '…'::jsonb).
    while True:
        cast = re.search(r"::\s*[A-Za-z_][A-Za-z0-9_.]*(\[\])?\s*$", token)
        if not cast:
            break
        token = token[: cast.start()].rstrip()
    if token.startswith("'") and token.endswith("'") and len(token) >= 2:
        return token[1:-1].replace("''", "'")
    lowered = token.lower()
    if lowered == "true":
        return True
    if lowered == "false":
        return False
    if lowered == "null":
        return None
    if re.fullmatch(r"-?\d+", token):
        return int(token)
    if re.fullmatch(r"-?\d+\.\d+", token):
        return float(token)
    return token  # identifier / expression — callers treat as opaque


def parse_tuples(text: str):
    """Parse `(a, b), (c, d)` into a list of lists of literal values."""
    tuples = []
    i = 0
    while i < len(text):
        if text[i] in " \t\r\n,":
            i += 1
            continue
        if text[i] != "(":
            raise ValueError(f"expected '(' at offset {i}: {text[i:i+40]!r}")
        depth = 1
        start = i + 1
        i += 1
        cells = []
        cell_start = start
        while i < len(text) and depth:
            ch = text[i]
            if ch == "'":
                i += 1
                while i < len(text):
                    if text[i] == "'":
                        if i + 1 < len(text) and text[i + 1] == "'":
                            i += 2
                            continue
                        i += 1
                        break
                    i += 1
                continue
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth == 0:
                    cells.append(text[cell_start:i])
                    i += 1
                    break
            elif ch == "," and depth == 1:
                cells.append(text[cell_start:i])
                cell_start = i + 1
            i += 1
        if depth:
            raise ValueError("unbalanced tuple in values list")
        tuples.append([parse_scalar(cell) for cell in cells])
    return tuples


def condition_matches(row, condition: str):
    condition = condition.strip()
    if not condition:
        return True
    null = re.fullmatch(r"([A-Za-z_][A-Za-z0-9_]*)\s+is\s+null", condition, re.I)
    if null:
        return row.get(null.group(1)) is None
    in_match = re.fullmatch(
        r"([A-Za-z_][A-Za-z0-9_]*)\s+in\s*\((.*)\)", condition, re.I | re.S
    )
    if in_match:
        return row.get(in_match.group(1)) in [
            parse_scalar(v) for v in split_top_level_commas(in_match.group(2))
        ]
    compare = re.fullmatch(
        r"([A-Za-z_][A-Za-z0-9_]*)\s*(=|<>|>=|<=|>|<)\s*(.+)", condition, re.S
    )
    if not compare:
        return True  # unsupported predicate: be permissive, never drop silently
    column, operator, value = compare.groups()
    left = row.get(column)
    right = parse_scalar(value)
    try:
        if operator == "=":
            return left == right
        if operator == "<>":
            return left != right
        if operator == ">":
            return left is not None and left > right
        if operator == "<":
            return left is not None and left < right
        if operator == ">=":
            return left is not None and left >= right
        if operator == "<=":
            return left is not None and left <= right
    except TypeError:
        return False
    return True


def where_matches(row, where_clause: str):
    return all(
        condition_matches(row, part)
        for part in re.split(r"\s+and\s+", where_clause.strip(), flags=re.I)
    )


def pk_tuple(table, row):
    pk = CONTENT_TABLES.get(table) or INSTRUMENT_TABLES.get(table)
    return tuple(row.get(column) for column in pk[0])



def find_top_level_keyword(text: str, keyword: str):
    """Index of `keyword` outside single/double/dollar quotes, or None."""
    i = 0
    length = len(text)
    target = keyword.lower()
    while i < length:
        ch = text[i]
        if ch == "'":
            i += 1
            while i < length:
                if text[i] == "'":
                    if i + 1 < length and text[i + 1] == "'":
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
        elif ch == '"':
            i += 1
            while i < length and text[i] != '"':
                i += 1
            i += 1
        elif ch == "$":
            match = DOLLAR.match(text, i)
            if match:
                tag = match.group(0)
                end = text.find(tag, match.end())
                i = (end + len(tag)) if end != -1 else length
            else:
                i += 1
        else:
            if text[i : i + len(target)].lower() == target:
                before = text[i - 1] if i > 0 else " "
                after = text[i + len(target)] if i + len(target) < length else " "
                if not (before.isalnum() or before == "_") and not (
                    after.isalnum() or after == "_"
                ):
                    return i
            i += 1
    return None


def evaluate_expression(expression: str, row):
    """Evaluate the literal/column/replace() expressions the seeds use."""
    expression = expression.strip()
    replace = re.match(r"replace\s*\((.*)\)\s*$", expression, re.I | re.S)
    if replace:
        args = split_top_level_commas(replace.group(1))
        if len(args) == 3:
            base_expr = re.sub(
                r"::\s*[A-Za-z_][A-Za-z0-9_.]*(\[\])?\s*$", "", args[0]
            ).strip()
            base = evaluate_expression(base_expr, row)
            old = parse_scalar(args[1])
            new = parse_scalar(args[2])
            if isinstance(base, str) and isinstance(old, str) and isinstance(new, str):
                return base.replace(old, new)
    column = re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", expression)
    if column and expression in row:
        return row[expression]
    return parse_scalar(expression)

def apply_statement(state, statement, source):
    insert = re.match(
        r"insert\s+into\s+(?:public\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*"
        r"values\s*(.*)$",
        statement,
        re.I | re.S,
    )
    if insert:
        table, column_text, remainder = insert.groups()
        if table not in CONTENT_TABLES and table not in INSTRUMENT_TABLES:
            return
        columns = [c.strip().strip('"') for c in split_top_level_commas(column_text)]
        conflict = re.split(r"\bon\s+conflict\b", remainder, maxsplit=1, flags=re.I)
        values_text = conflict[0]
        update_text = ""
        if len(conflict) == 2:
            update = re.match(
                r".*?\bdo\s+update\s+set\s+(.*)$", conflict[1], re.I | re.S
            )
            if update:
                update_text = update.group(1)
        try:
            tuples = parse_tuples(values_text)
        except ValueError as exc:
            print(f"REPLAY-ERROR {source}: {table}: {exc}", file=sys.stderr)
            raise
        table_rows = state.setdefault(table, {})
        for values in tuples:
            if len(values) != len(columns):
                print(
                    f"REPLAY-ERROR {source}: {table}: column/value count mismatch",
                    file=sys.stderr,
                )
                raise ValueError("column/value count mismatch")
            candidate = dict(zip(columns, values))
            key = pk_tuple(table, candidate)
            if len(columns) < len((CONTENT_TABLES.get(table) or INSTRUMENT_TABLES[table])[0]):
                return
            existing = table_rows.get(key)
            if existing is None:
                table_rows[key] = candidate
                continue
            if update_text:
                assignments = split_top_level_commas(update_text)
                for assignment in assignments:
                    left, right = assignment.split("=", 1)
                    left = left.strip()
                    right = right.strip()
                    excluded = re.fullmatch(r"excluded\.([A-Za-z_][A-Za-z0-9_]*)", right, re.I)
                    if excluded:
                        if excluded.group(1) in candidate:
                            existing[left] = candidate[excluded.group(1)]
                    else:
                        existing[left] = parse_scalar(right)
            # ON CONFLICT DO NOTHING (or no conflict clause): keep the row.
        return

    update = re.match(
        r"update\s+(?:public\.)?([A-Za-z_][A-Za-z0-9_]*)\s+set\s+",
        statement,
        re.I | re.S,
    )
    if update:
        table = update.group(1)
        if table not in CONTENT_TABLES and table not in INSTRUMENT_TABLES:
            return
        rest = statement[update.end() :]
        where_at = find_top_level_keyword(rest, "where")
        if where_at is None:
            return
        assignments_text = rest[:where_at]
        where_text = rest[where_at + len("where") :]
        assignments = []
        for assignment in split_top_level_commas(assignments_text):
            left, right = assignment.split("=", 1)
            assignments.append((left.strip(), right.strip()))
        for row in state.get(table, {}).values():
            if where_matches(row, where_text):
                for column, expression in assignments:
                    row[column] = evaluate_expression(expression, row)
        return

    delete = re.match(
        r"delete\s+from\s+(?:public\.)?([A-Za-z_][A-Za-z0-9_]*)\s+where\s+(.*)$",
        statement,
        re.I | re.S,
    )
    if delete:
        table, where_text = delete.groups()
        if table not in CONTENT_TABLES and table not in INSTRUMENT_TABLES:
            return
        table_rows = state.get(table, {})
        for key in [
            key for key, row in table_rows.items() if where_matches(row, where_text)
        ]:
            del table_rows[key]


def replay(migrations_dir: Path):
    state = {}
    files = sorted(migrations_dir.glob("*.sql"))
    if not files:
        raise FileNotFoundError(f"no *.sql migrations in {migrations_dir}")
    for path in files:
        sql = path.read_text(encoding="utf-8")
        for statement in strip_comments_and_split(sql):
            apply_statement(state, statement, path.name)
    return state, files


# ---------------------------------------------------------------------------
# Live database scan
# ---------------------------------------------------------------------------


def has_live_db():
    try:
        result = subprocess.run(
            [
                "docker",
                "exec",
                "supabase_db_ppga",
                "psql",
                "-U",
                "postgres",
                "-tA",
                "-c",
                "select 1",
            ],
            capture_output=True,
            text=True,
            timeout=10,
        )
        return result.returncode == 0 and result.stdout.strip() == "1"
    except (OSError, subprocess.SubprocessError):
        return False


def psql_rows(sql: str):
    result = subprocess.run(
        [
            "docker",
            "exec",
            "-i",
            "supabase_db_ppga",
            "psql",
            "-U",
            "postgres",
            "-tA",
            "-F",
            "\x1f",
            "-R",
            "\x1e",
        ],
        input=sql,
        capture_output=True,
        text=True,
        timeout=60,
    )
    if result.returncode != 0:
        raise RuntimeError(f"psql failed: {result.stderr.strip()}")
    rows = []
    for record in result.stdout.split("\x1e"):
        record = record.strip("\n")
        if not record:
            continue
        rows.append(record.split("\x1f"))
    return rows


def scan_live(migrations_dir: Path):
    source = "live-db"
    findings = []
    scanned = 0
    for table, (pk, columns) in CONTENT_TABLES.items():
        selected = ", ".join(f"coalesce({c}::text, '')" for c in pk + columns)
        rows = psql_rows(f"select {selected} from public.{table};")
        for raw in rows:
            if len(raw) != len(pk + columns):
                continue
            row = dict(zip(pk + columns, raw))
            scanned += sum(1 for c in columns if row.get(c))
            findings.extend(check_row(source, table, pk, row))
    for table, (pk, column) in JSON_CONTENT_TABLES.items():
        selected = ", ".join(f"coalesce({c}::text, '')" for c in pk)
        rows = psql_rows(f"select {selected}, {column}::text from public.{table};")
        for raw in rows:
            if len(raw) != len(pk) + 1:
                continue
            row = dict(zip(pk, raw[:-1]))
            row[column] = raw[-1]
            scanned += 1
            findings.extend(check_json_column(source, table, pk, column, row))
    for table, (pk, column) in INSTRUMENT_TABLES.items():
        rows = psql_rows(f"select {', '.join(pk)}, {column}::text from public.{table};")
        for raw in rows:
            if len(raw) != len(pk) + 1:
                continue
            row = dict(zip(pk, raw[:-1]))
            row[column] = raw[-1]
            scanned += 1
            findings.extend(check_instrument_row(source, table, row))
    blueprint, pendings, checked = blueprint_findings(model_from_live(), source)
    findings.extend(blueprint)
    findings.extend(static_leak_findings(migrations_dir))
    return findings, pendings, checked, scanned


def scan_replay(migrations_dir: Path):
    state, files = replay(migrations_dir)
    source = f"replay:{migrations_dir.name}"
    findings = []
    scanned = 0
    for table, (pk, columns) in CONTENT_TABLES.items():
        for row in state.get(table, {}).values():
            if all(row.get(k) is not None for k in pk):
                scanned += sum(1 for c in columns if row.get(c))
                findings.extend(check_row(source, table, pk, row))
    for table, (pk, column) in JSON_CONTENT_TABLES.items():
        for row in state.get(table, {}).values():
            if all(row.get(k) is not None for k in pk):
                scanned += 1
                findings.extend(check_json_column(source, table, pk, column, row))
    for table, (pk, column) in INSTRUMENT_TABLES.items():
        for row in state.get(table, {}).values():
            if all(row.get(k) is not None for k in pk):
                scanned += 1
                findings.extend(check_instrument_row(source, table, row))
    blueprint, pendings, checked = blueprint_findings(
        model_from_replay(state), source
    )
    findings.extend(blueprint)
    findings.extend(static_leak_findings(migrations_dir))
    return findings, pendings, checked, scanned, len(files)


# ---------------------------------------------------------------------------
# CAI assessment blueprint (#72/#77)
#
# Both modes build the same normalized model and run the same checks, so the
# replay gate and the live-database gate cannot drift.
# ---------------------------------------------------------------------------


def normalize_int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return value


def normalize_bool(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in ("t", "true", "1")
    return bool(value)


def parse_instrument_items(raw):
    if isinstance(raw, str):
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return None
    return raw


def instrument_chapter_key(item):
    if isinstance(item, dict):
        for key in ("chapter_key", "chapter"):
            value = item.get(key)
            if isinstance(value, str) and value:
                return value
    return None


def instrument_objective_key(item):
    if isinstance(item, dict):
        for key in ("objective_key", "objective"):
            value = item.get(key)
            if isinstance(value, str) and value:
                return value
    return None


def is_cai_instrument(version, items):
    """True when this instrument row is the CAI research/final instrument.

    The #61 legacy sample (`2026.09.1`, one item, no chapter keys) is exempt
    and stays out of scope. A different version, a different item count, or an
    item carrying `chapter_key` marks the row as the CAI instrument under
    validation.
    """
    if version != LEGACY_INSTRUMENT_VERSION:
        return True
    if not isinstance(items, list):
        return True
    if len(items) != LEGACY_INSTRUMENT_SAMPLE_ITEMS:
        return True
    return any(instrument_chapter_key(item) for item in items)


def empty_model():
    return {
        "chapters": [],
        "lessons": [],
        "missions": set(),
        "mission_questions": [],
        "bank": [],
        "steps": [],
        "step_options": [],
        "games": [],
        "game_items": [],
        "instruments": {"pretest": [], "posttest": []},
    }


def model_from_replay(state):
    model = empty_model()
    model["chapters"] = sorted(
        str(row.get("module_key"))
        for row in state.get("ppg_modules", {}).values()
        if CHAPTER_KEY_RE.match(str(row.get("module_key") or ""))
    )
    model["lessons"] = [
        {"lesson_key": row.get("lesson_key"), "module_key": row.get("module_key")}
        for row in state.get("ppg_lessons", {}).values()
    ]
    model["missions"] = {
        str(row.get("module_key"))
        for row in state.get("ppg_knowledge_missions", {}).values()
        if row.get("module_key")
    }
    model["mission_questions"] = [
        {
            "module_key": row.get("module_key"),
            "order_index": normalize_int(row.get("order_index")),
            "option_key": row.get("option_key"),
            "is_correct": normalize_bool(row.get("is_correct")),
        }
        for row in state.get("ppg_knowledge_mission_questions", {}).values()
    ]
    model["bank"] = [
        {
            "chapter_key": row.get("chapter_key"),
            "phase": row.get("phase"),
            "form": row.get("form"),
            "order_index": normalize_int(row.get("order_index")),
            "objective_key": row.get("objective_key"),
            "option_key": row.get("option_key"),
            "is_correct": normalize_bool(row.get("is_correct")),
        }
        for row in state.get("ppg_chapter_test_questions", {}).values()
    ]
    model["steps"] = [
        {
            "lesson_key": row.get("lesson_key"),
            "order_index": normalize_int(row.get("order_index")),
            "kind": row.get("kind"),
            "check_answer_key": row.get("check_answer_key"),
            "check_explanation_th": row.get("check_explanation_th"),
            "check_explanation_en": row.get("check_explanation_en"),
        }
        for row in state.get("ppg_lesson_steps", {}).values()
    ]
    model["step_options"] = [
        {
            "lesson_key": row.get("lesson_key"),
            "step_order_index": normalize_int(row.get("step_order_index")),
            "option_key": row.get("option_key"),
        }
        for row in state.get("ppg_lesson_step_options", {}).values()
    ]
    model["games"] = [
        {
            "game_key": row.get("game_key"),
            "chapter_key": row.get("chapter_key"),
            "template": row.get("template"),
            "publication_state": row.get("publication_state"),
            "title_th": row.get("title_th"),
            "description_th": row.get("description_th"),
        }
        for row in state.get("ppg_games", {}).values()
    ]
    model["game_items"] = [
        {
            "game_key": row.get("game_key"),
            "order_index": normalize_int(row.get("order_index")),
            "prompt_th": row.get("prompt_th"),
            "payload": row.get("payload"),
            "check_answer_key": row.get("check_answer_key"),
            "explanation_th": row.get("explanation_th"),
        }
        for row in state.get("ppg_game_items", {}).values()
    ]
    for logical, table in (
        ("pretest", "ppg_pretest_instruments"),
        ("posttest", "ppg_posttest_instruments"),
    ):
        for row in state.get(table, {}).values():
            version = row.get("version")
            items = parse_instrument_items(row.get("items"))
            if is_cai_instrument(version, items):
                model["instruments"][logical].append(
                    {"version": version, "items": items}
                )
    return model


def model_from_live():
    model = empty_model()
    modules = psql_rows(
        "select module_key, course_key, publication_state from public.ppg_modules;"
    )
    model["chapters"] = sorted(
        raw[0] for raw in modules if raw and CHAPTER_KEY_RE.match(raw[0] or "")
    )
    lessons = psql_rows("select lesson_key, module_key from public.ppg_lessons;")
    model["lessons"] = [
        {"lesson_key": raw[0], "module_key": raw[1]} for raw in lessons if len(raw) == 2
    ]
    missions = psql_rows("select module_key from public.ppg_knowledge_missions;")
    model["missions"] = {raw[0] for raw in missions if raw and raw[0]}
    mission_questions = psql_rows(
        "select module_key, order_index, option_key, is_correct::int "
        "from public.ppg_knowledge_mission_questions;"
    )
    model["mission_questions"] = [
        {
            "module_key": raw[0],
            "order_index": normalize_int(raw[1]),
            "option_key": raw[2],
            "is_correct": normalize_bool(raw[3]),
        }
        for raw in mission_questions
        if len(raw) == 4
    ]
    bank = psql_rows(
        "select chapter_key, phase, form, order_index, objective_key, option_key, "
        "is_correct::int from public.ppg_chapter_test_questions;"
    )
    model["bank"] = [
        {
            "chapter_key": raw[0],
            "phase": raw[1],
            "form": raw[2],
            "order_index": normalize_int(raw[3]),
            "objective_key": raw[4],
            "option_key": raw[5],
            "is_correct": normalize_bool(raw[6]),
        }
        for raw in bank
        if len(raw) == 7
    ]
    steps = psql_rows(
        "select lesson_key, order_index, kind, coalesce(check_answer_key, ''), "
        "coalesce(check_explanation_th, ''), coalesce(check_explanation_en, '') "
        "from public.ppg_lesson_steps;"
    )
    model["steps"] = [
        {
            "lesson_key": raw[0],
            "order_index": normalize_int(raw[1]),
            "kind": raw[2],
            "check_answer_key": raw[3],
            "check_explanation_th": raw[4],
            "check_explanation_en": raw[5],
        }
        for raw in steps
        if len(raw) == 6
    ]
    step_options = psql_rows(
        "select lesson_key, step_order_index, option_key "
        "from public.ppg_lesson_step_options;"
    )
    model["step_options"] = [
        {
            "lesson_key": raw[0],
            "step_order_index": normalize_int(raw[1]),
            "option_key": raw[2],
        }
        for raw in step_options
        if len(raw) == 3
    ]
    games = psql_rows(
        "select game_key, chapter_key, template, publication_state, "
        "coalesce(title_th, ''), coalesce(description_th, '') "
        "from public.ppg_games;"
    )
    model["games"] = [
        {
            "game_key": raw[0],
            "chapter_key": raw[1],
            "template": raw[2],
            "publication_state": raw[3],
            "title_th": raw[4],
            "description_th": raw[5],
        }
        for raw in games
        if len(raw) == 6
    ]
    game_items = psql_rows(
        "select game_key, order_index, coalesce(prompt_th, ''), "
        "payload::text, coalesce(check_answer_key, ''), "
        "coalesce(explanation_th, '') "
        "from public.ppg_game_items;"
    )
    model["game_items"] = [
        {
            "game_key": raw[0],
            "order_index": normalize_int(raw[1]),
            "prompt_th": raw[2],
            "payload": raw[3],
            "check_answer_key": raw[4],
            "explanation_th": raw[5],
        }
        for raw in game_items
        if len(raw) == 6
    ]
    for logical, table in (
        ("pretest", "ppg_pretest_instruments"),
        ("posttest", "ppg_posttest_instruments"),
    ):
        rows = psql_rows(f"select version, items::text from public.{table};")
        for raw in rows:
            if len(raw) != 2:
                continue
            version = raw[0]
            items = parse_instrument_items(raw[1])
            if is_cai_instrument(version, items):
                model["instruments"][logical].append(
                    {"version": version, "items": items}
                )
    return model


def check_one_chapter_bank(chapter, rows, source):
    findings = []
    expected_form = {"pre": "a", "post": "b"}

    for row in rows:
        phase = row["phase"]
        form = row["form"]
        common = (
            f"blueprint chapter={chapter} phase={phase} form={form} "
            f"item={row['order_index']} objective={row['objective_key']}"
        )
        if phase not in ("pre", "post"):
            findings.append(
                f"FAILED {source}: {common} column=phase value={phase!r}: "
                "phase must be pre|post"
            )
        elif form not in ("a", "b"):
            findings.append(
                f"FAILED {source}: {common} column=form value={form!r}: "
                "form must be a|b"
            )
        elif form != expected_form[phase]:
            findings.append(
                f"FAILED {source}: {common} column=form value={form!r}: "
                f"expected form {expected_form[phase]!r} for the {phase} bank"
            )
        if row["option_key"] not in ("a", "b", "c"):
            findings.append(
                f"FAILED {source}: {common} column=option_key "
                f"value={row['option_key']!r}: option_key must be a|b|c"
            )

    pre_count = len({row["order_index"] for row in rows if row["phase"] == "pre"})
    post_count = len({row["order_index"] for row in rows if row["phase"] == "post"})
    if pre_count != post_count:
        findings.append(
            f"FAILED {source}: blueprint chapter={chapter} phase=pre/post "
            f"form=a/b item=- objective=- column=item_count "
            f"value={pre_count}/{post_count}: the pre and post banks must carry "
            "the same number of items"
        )

    pre_objectives = {
        row["objective_key"] for row in rows if row["phase"] == "pre"
    }
    post_objectives = {
        row["objective_key"] for row in rows if row["phase"] == "post"
    }
    for objective in sorted(pre_objectives - post_objectives, key=str):
        findings.append(
            f"FAILED {source}: blueprint chapter={chapter} phase=post form=b "
            f"item=- objective={objective} column=objective_key value=missing: "
            "the pre bank covers this objective but the post bank does not"
        )
    for objective in sorted(post_objectives - pre_objectives, key=str):
        findings.append(
            f"FAILED {source}: blueprint chapter={chapter} phase=pre form=a "
            f"item=- objective={objective} column=objective_key value=missing: "
            "the post bank covers this objective but the pre bank does not"
        )

    items = {}
    for row in rows:
        key = (row["phase"], row["form"], row["order_index"])
        items.setdefault(key, []).append(row)
    for (phase, form, item), item_rows in sorted(
        items.items(), key=lambda entry: (str(entry[0][0]), str(entry[0][1]), str(entry[0][2]))
    ):
        option_keys = [row["option_key"] for row in item_rows]
        objectives = {row["objective_key"] for row in item_rows}
        accurate = [row for row in item_rows if row["is_correct"]]
        common = (
            f"blueprint chapter={chapter} phase={phase} form={form} item={item} "
            f"objective={','.join(sorted(objectives, key=str)) or '-'}"
        )
        if len(objectives) != 1:
            findings.append(
                f"FAILED {source}: {common} column=objective_key "
                f"value={','.join(sorted(objectives, key=str))}: every option of "
                "an item must map to one objective_key"
            )
        if len(item_rows) != 3 or len(set(option_keys)) != len(option_keys) or set(option_keys) != {"a", "b", "c"}:
            findings.append(
                f"FAILED {source}: {common} column=option_key "
                f"value={','.join(sorted(option_keys)) or '-'}: each item needs "
                "exactly three distinct options a|b|c"
            )
        if len(accurate) != 1:
            findings.append(
                f"FAILED {source}: {common} column=is_correct "
                f"value={len(accurate)}: each item needs exactly one correct option"
            )
    return findings


def check_chapter_banks(model, source):
    findings = []
    pendings = []
    checked = 0
    rows_by_chapter = {}
    for row in model["bank"]:
        rows_by_chapter.setdefault(row["chapter_key"], []).append(row)
    for chapter in sorted(set(model["chapters"]) | set(rows_by_chapter)):
        rows = rows_by_chapter.get(chapter, [])
        if not rows:
            pendings.append(
                f"PENDING {source}: blueprint chapter={chapter} kind=chapter-bank: "
                "pending content #78+ (no pre/post bank rows)"
            )
            continue
        checked += 1
        findings.extend(check_one_chapter_bank(chapter, rows, source))
    return findings, pendings, checked


def check_missions(model, source):
    findings = []
    pendings = []
    checked = 0
    questions_by_module = {}
    for question in model["mission_questions"]:
        questions_by_module.setdefault(question["module_key"], []).append(question)
    for chapter in model["chapters"]:
        has_mission = chapter in model["missions"]
        questions = questions_by_module.get(chapter, [])
        if not has_mission and not questions:
            pendings.append(
                f"PENDING {source}: blueprint chapter={chapter} kind=mission: "
                "pending content #78+ (no Knowledge Mission rows)"
            )
            continue
        checked += 1
        if not has_mission:
            findings.append(
                f"FAILED {source}: blueprint chapter={chapter} item=- "
                "column=mission value=missing: questions exist but no "
                "ppg_knowledge_missions row"
            )
        if not questions:
            findings.append(
                f"FAILED {source}: blueprint chapter={chapter} item=- "
                "column=questions value=0: a Knowledge Mission needs 5-7 questions"
            )
            continue
        orders = sorted(
            {question["order_index"] for question in questions},
            key=lambda value: (value is None, value),
        )
        if not 5 <= len(orders) <= 7:
            findings.append(
                f"FAILED {source}: blueprint chapter={chapter} item=- "
                f"column=question_count value={len(orders)}: a Knowledge Mission "
                "needs 5-7 questions"
            )
        for order in orders:
            item_rows = [
                question for question in questions if question["order_index"] == order
            ]
            option_keys = [question["option_key"] for question in item_rows]
            accurate = [question for question in item_rows if question["is_correct"]]
            if (
                len(item_rows) != 3
                or len(set(option_keys)) != len(option_keys)
                or set(option_keys) != {"a", "b", "c"}
            ):
                findings.append(
                    f"FAILED {source}: blueprint chapter={chapter} item={order} "
                    f"column=option_key value={','.join(sorted(option_keys)) or '-'}: "
                    "each mission question needs exactly three options a|b|c"
                )
            if len(accurate) != 1:
                findings.append(
                    f"FAILED {source}: blueprint chapter={chapter} item={order} "
                    f"column=is_correct value={len(accurate)}: each mission "
                    "question needs exactly one correct option"
                )
    return findings, pendings, checked


def check_mini_checks(model, source):
    findings = []
    pendings = []
    checked = 0
    chapter_lessons = [
        lesson
        for lesson in model["lessons"]
        if CHAPTER_KEY_RE.match(str(lesson.get("module_key") or ""))
    ]
    steps_by_lesson = {}
    for step in model["steps"]:
        steps_by_lesson.setdefault(step["lesson_key"], []).append(step)
    options_by_step = {}
    for option in model["step_options"]:
        key = (option["lesson_key"], option["step_order_index"])
        options_by_step.setdefault(key, []).append(option)
    for lesson in chapter_lessons:
        lesson_key = lesson["lesson_key"]
        steps = steps_by_lesson.get(lesson_key, [])
        if not steps:
            pendings.append(
                f"PENDING {source}: blueprint chapter={lesson['module_key']} "
                f"lesson={lesson_key} kind=mini-check: pending content #78+ "
                "(no lesson steps)"
            )
            continue
        checked += 1
        checks = [step for step in steps if step["kind"] == "check"]
        if not checks:
            findings.append(
                f"FAILED {source}: blueprint chapter={lesson['module_key']} "
                f"lesson={lesson_key} item=- column=mini_check value=0: every "
                "lesson needs at least one mini-check"
            )
            continue
        for step in checks:
            order = step["order_index"]
            options = options_by_step.get((lesson_key, order), [])
            option_keys = {option["option_key"] for option in options}
            common = (
                f"blueprint chapter={lesson['module_key']} lesson={lesson_key} "
                f"item={order}"
            )
            if not 2 <= len(options) <= 4:
                findings.append(
                    f"FAILED {source}: {common} column=options value={len(options)}: "
                    "a mini-check needs 2-4 options"
                )
            if step["check_answer_key"] not in option_keys:
                findings.append(
                    f"FAILED {source}: {common} column=check_answer_key "
                    f"value={step['check_answer_key']!r}: the answer key must name "
                    "one of the options"
                )
            if not step["check_explanation_th"] or not step["check_explanation_en"]:
                findings.append(
                    f"FAILED {source}: {common} column=check_explanation "
                    "value=missing: a mini-check needs a bilingual explanation"
                )
    return findings, pendings, checked


def check_interleaved(label, version, sequence, source):
    distinct = set(sequence)
    if len(distinct) < 2:
        return []
    runs = []
    for chapter in sequence:
        if runs and runs[-1][0] == chapter:
            runs[-1][1] += 1
        else:
            runs.append([chapter, 1])
    if len(runs) > len(distinct):
        return []
    first_chapter, count = runs[0]
    return [
        f"FAILED {source}: blueprint instrument={label} version={version} "
        f"item=- chapter={first_chapter} column=interleaved value=grouped: "
        f"chapter items form contiguous blocks (runs={len(runs)}, "
        f"chapters={len(distinct)}); the final test must interleave chapters"
    ]


def check_one_instrument(logical, label, entry, model, source):
    version = entry["version"]
    items = entry["items"]
    findings = []
    if items is None:
        return [
            f"FAILED {source}: blueprint instrument={label} version={version} "
            "item=- chapter=- column=items value=invalid-json: instrument items "
            "are not valid JSON"
        ]
    if not isinstance(items, list):
        return [
            f"FAILED {source}: blueprint instrument={label} version={version} "
            "item=- chapter=- column=items value=not-a-list: instrument items "
            "must be a JSON array"
        ]
    if len(items) != 50:
        findings.append(
            f"FAILED {source}: blueprint instrument={label} version={version} "
            f"item=- chapter=- column=item_count value={len(items)}: expected "
            "exactly 50 items"
        )
    chapter_sequence = []
    for index, item in enumerate(items, 1):
        chapter = instrument_chapter_key(item)
        if chapter is None:
            findings.append(
                f"FAILED {source}: blueprint instrument={label} version={version} "
                f"item={index} chapter=- column=chapter_key value=missing: every "
                "instrument item must name its chapter"
            )
        else:
            chapter_sequence.append(chapter)
    present = set(chapter_sequence)
    known_chapters = set(model["chapters"])
    for chapter in model["chapters"]:
        if chapter not in present:
            findings.append(
                f"FAILED {source}: blueprint instrument={label} version={version} "
                f"item=- chapter={chapter} column=chapter_key value=missing: "
                "every chapter must be represented"
            )
    if known_chapters:
        for chapter in sorted(present - known_chapters, key=str):
            findings.append(
                f"FAILED {source}: blueprint instrument={label} version={version} "
                f"item=- chapter={chapter} column=chapter_key value=unknown: the "
                "instrument names a chapter that is not in the course"
            )
    if logical == "posttest":
        findings.extend(
            check_interleaved(label, version, chapter_sequence, source)
        )
    return findings


def check_objective_parity(model, source):
    pretest = next(
        (
            entry
            for entry in model["instruments"]["pretest"]
            if isinstance(entry["items"], list)
        ),
        None,
    )
    posttest = next(
        (
            entry
            for entry in model["instruments"]["posttest"]
            if isinstance(entry["items"], list)
        ),
        None,
    )
    if pretest is None or posttest is None:
        return []

    def objectives(entry):
        found = {}
        for item in entry["items"]:
            objective = instrument_objective_key(item)
            if objective:
                found.setdefault(objective, instrument_chapter_key(item))
        return found

    pre = objectives(pretest)
    post = objectives(posttest)
    if not pre or not post:
        findings = []
        for entry, found, label in (
            (pretest, pre, "research-pretest"),
            (posttest, post, "final-test"),
        ):
            if found:
                continue
            findings.append(
                f"FAILED {source}: blueprint instrument={label} "
                f"version={entry['version']} item=- chapter=- "
                "column=objective_key value=missing: instrument items must carry "
                "objective_key so pre/post coverage can be compared"
            )
        return findings
    findings = []
    for objective in sorted(set(post) - set(pre), key=str):
        findings.append(
            f"FAILED {source}: blueprint instrument=research-pretest "
            f"version={pretest['version']} item=- chapter={post[objective] or '-'} "
            f"objective={objective} column=objective_key value=missing: the final "
            "test covers this objective but the research pre-test does not"
        )
    for objective in sorted(set(pre) - set(post), key=str):
        findings.append(
            f"FAILED {source}: blueprint instrument=final-test "
            f"version={posttest['version']} item=- chapter={pre[objective] or '-'} "
            f"objective={objective} column=objective_key value=missing: the "
            "research pre-test covers this objective but the final test does not"
        )
    return findings


def check_instruments(model, source):
    findings = []
    pendings = []
    checked = 0
    for logical in ("pretest", "posttest"):
        label = INSTRUMENT_LABELS[logical]
        entries = model["instruments"][logical]
        if not entries:
            pendings.append(
                f"PENDING {source}: blueprint instrument={label}: pending "
                f"{INSTRUMENT_TICKETS[logical]} (no CAI instrument version)"
            )
            continue
        for entry in entries:
            checked += 1
            findings.extend(
                check_one_instrument(logical, label, entry, model, source)
            )
    findings.extend(check_objective_parity(model, source))
    return findings, pendings, checked


# ---------------------------------------------------------------------------
# Learning Arcade game content checks (GAME-04 / D7)
# ---------------------------------------------------------------------------


def walk_json_keys(node, path=()):
    if isinstance(node, dict):
        for key, child in node.items():
            yield ".".join(path + (str(key),)), str(key)
            yield from walk_json_keys(child, path + (str(key),))
    elif isinstance(node, list):
        for index, child in enumerate(node):
            yield from walk_json_keys(child, path + (str(index),))


def parse_game_payload(raw):
    if isinstance(raw, dict):
        return raw, None
    if isinstance(raw, str):
        try:
            return json.loads(raw), None
        except json.JSONDecodeError as exc:
            return None, str(exc)
    return None, "missing payload"


def nonempty_str(value):
    return isinstance(value, str) and bool(value.strip())


def anchor_sort_key(key):
    match = re.search(r"([0-9]+)$", key)
    return (int(match.group(1)) if match else 10**9, key)


def labeled_entries_valid(
    entries,
    label,
    source,
    common,
    findings,
    *,
    key_re,
    minimum,
    maximum,
    required_keys=None,
    require_effect=False,
    object_keys=None,
    label_field="label_th",
):
    if not isinstance(entries, list):
        findings.append(
            f"FAILED {source}: {common} column={label} value=not-an-array: "
            f"{label} must be an array"
        )
        return []
    if not minimum <= len(entries) <= maximum:
        findings.append(
            f"FAILED {source}: {common} column={label} value={len(entries)}: "
            f"{label} must contain {minimum}-{maximum} entries"
        )
    keys = []
    for index, entry in enumerate(entries, 1):
        if not isinstance(entry, dict):
            findings.append(
                f"FAILED {source}: {common} column={label}[{index}] value=not-an-object: "
                f"each entry needs key and {label_field}"
            )
            continue
        key = entry.get("key")
        text = entry.get(label_field)
        if not nonempty_str(key):
            findings.append(
                f"FAILED {source}: {common} column={label}[{index}].key value={key!r}: "
                "key must be a non-empty string"
            )
        else:
            keys.append(key)
            if key_re.fullmatch(key) is None:
                findings.append(
                    f"FAILED {source}: {common} column={label}[{index}].key value={key!r}: "
                    f"key does not match {key_re.pattern}"
                )
        if not nonempty_str(text):
            findings.append(
                f"FAILED {source}: {common} column={label}[{index}].{label_field} value={text!r}: "
                f"{label_field} must be a non-empty string"
            )
        if require_effect:
            effect = entry.get("effect")
            if effect not in GAME_STAGE_CUE_EFFECTS:
                findings.append(
                    f"FAILED {source}: {common} column={label}[{index}].effect value={effect!r}: "
                    f"effect must be one of {'|'.join(GAME_STAGE_CUE_EFFECTS)}"
                )
        if object_keys is not None:
            object_key = entry.get("object_key")
            if not nonempty_str(object_key):
                findings.append(
                    f"FAILED {source}: {common} column={label}[{index}].object_key "
                    f"value={object_key!r}: object_key must be a non-empty string"
                )
            elif object_key not in object_keys:
                findings.append(
                    f"FAILED {source}: {common} column={label}[{index}].object_key "
                    f"value={object_key!r}: object_key must reference scene.objects"
                )
    if len(keys) != len(set(keys)):
        duplicates = sorted({key for key in keys if keys.count(key) > 1})
        findings.append(
            f"FAILED {source}: {common} column={label} value={','.join(duplicates)}: "
            f"{label} keys must be unique"
        )
    if required_keys is not None:
        missing = sorted(set(required_keys) - set(keys))
        extra = sorted(set(keys) - set(required_keys))
        if missing:
            findings.append(
                f"FAILED {source}: {common} column={label} value=missing:"
                f"{','.join(missing)}: required keys are missing"
            )
        if extra:
            findings.append(
                f"FAILED {source}: {common} column={label} value=extra:"
                f"{','.join(extra)}: unexpected keys are present"
            )
    return keys


def check_anchor_answer(
    answer_key,
    pattern,
    label,
    anchor_prefix,
    anchor_keys,
    value_keys,
    value_noun,
    source,
    common,
    findings,
    *,
    allow_empty_values=False,
    unique_values=False,
    require_all_values=False,
):
    """Validate canonical `anchor=value|anchor=value` or chart answer strings."""
    if pattern.fullmatch(answer_key) is None:
        findings.append(
            f"FAILED {source}: {common} column=check_answer_key "
            f"value={answer_key!r}: {label} answer key does not match the canonical format"
        )
        return
    if label == "chart_lab":
        body = answer_key[len("type="):]
        chart_type, elements_part = body.split("|elements=", 1)
        if chart_type not in anchor_keys:
            findings.append(
                f"FAILED {source}: {common} column=check_answer_key "
                f"value={answer_key!r}: unknown chart type {chart_type!r}"
            )
        tokens = [] if elements_part == "" else elements_part.split("+")
        if len(tokens) != len(set(tokens)):
            findings.append(
                f"FAILED {source}: {common} column=check_answer_key "
                f"value={answer_key!r}: element keys repeat"
            )
        if tokens != sorted(tokens):
            findings.append(
                f"FAILED {source}: {common} column=check_answer_key "
                f"value={answer_key!r}: element keys must be in sorted order"
            )
        unknown = sorted(set(tokens) - set(value_keys))
        if unknown:
            findings.append(
                f"FAILED {source}: {common} column=check_answer_key "
                f"value={answer_key!r}: unknown element keys {','.join(unknown)}"
            )
        return
    pairs = {}
    for token in answer_key.split("|"):
        anchor, value = token.split("=", 1)
        if anchor in pairs:
            findings.append(
                f"FAILED {source}: {common} column=check_answer_key "
                f"value={answer_key!r}: answer key repeats anchor {anchor!r}"
            )
        pairs[anchor] = value
    if not pairs and allow_empty_values:
        return
    canonical = "|".join(
        f"{anchor}={pairs[anchor]}"
        for anchor in sorted(pairs, key=anchor_sort_key)
    )
    if canonical != answer_key:
        findings.append(
            f"FAILED {source}: {common} column=check_answer_key "
            f"value={answer_key!r}: answer key must be in canonical sorted order"
        )
    unknown_anchors = sorted(set(pairs) - set(anchor_keys))
    missing_anchors = sorted(set(anchor_keys) - set(pairs))
    if unknown_anchors:
        findings.append(
            f"FAILED {source}: {common} column=check_answer_key "
            f"value={answer_key!r}: unknown {anchor_prefix} keys {','.join(unknown_anchors)}"
        )
    if missing_anchors:
        findings.append(
            f"FAILED {source}: {common} column=check_answer_key "
            f"value={answer_key!r}: missing {anchor_prefix} keys {','.join(missing_anchors)}"
        )
    unknown_values = sorted(set(pairs.values()) - set(value_keys))
    if unknown_values:
        findings.append(
            f"FAILED {source}: {common} column=check_answer_key "
            f"value={answer_key!r}: unknown {value_noun} keys {','.join(unknown_values)}"
        )
    if unique_values:
        duplicates = sorted(
            value for value in set(pairs.values()) if list(pairs.values()).count(value) > 1
        )
        if duplicates:
            findings.append(
                f"FAILED {source}: {common} column=check_answer_key "
                f"value={answer_key!r}: {value_noun} keys must be used exactly once, "
                f"repeated {','.join(duplicates)}"
            )
    if require_all_values:
        missing_values = sorted(set(value_keys) - set(pairs.values()))
        if missing_values:
            findings.append(
                f"FAILED {source}: {common} column=check_answer_key "
                f"value={answer_key!r}: missing {value_noun} keys {','.join(missing_values)}"
            )


def check_game_item(game_key, template, item, source):
    findings = []
    order = item.get("order_index")
    common = f"game={game_key} item={order}"
    if not nonempty_str(item.get("prompt_th")):
        findings.append(
            f"FAILED {source}: {common} column=prompt_th value=empty: "
            "prompt_th must be a non-empty string"
        )
    if not nonempty_str(item.get("explanation_th")):
        findings.append(
            f"FAILED {source}: {common} column=explanation_th value=empty: "
            "explanation_th must be a non-empty string"
        )
    if not isinstance(order, int) or not 1 <= order <= 50:
        findings.append(
            f"FAILED {source}: {common} column=order_index value={order!r}: "
            "order_index must be 1-50"
        )
    payload, payload_error = parse_game_payload(item.get("payload"))
    if payload is None:
        findings.append(
            f"FAILED {source}: {common} column=payload value=invalid-json: "
            f"{payload_error or 'payload must be a JSON object'}"
        )
        return findings
    if not isinstance(payload, dict):
        findings.append(
            f"FAILED {source}: {common} column=payload value=not-an-object: "
            "payload must be a JSON object"
        )
        return findings
    for key_path, key in walk_json_keys(payload):
        if FORBIDDEN_PAYLOAD_KEY_RE.search(key):
            findings.append(
                f"FAILED {source}: {common} column=payload.{key_path} value=forbidden-field: "
                "payload must not contain answer-key or explanation fields"
            )
    if game_key in GAME05_GAME_KEYS:
        for column in ("prompt_th", "explanation_th"):
            value = item.get(column)
            if isinstance(value, str):
                reason = thai_word_spacing_reason(value)
                if reason:
                    findings.append(
                        f"FAILED {source}: {common} column={column}: "
                        f"{reason}: {value!r}"
                    )
        for path, text in walk_json_strings(payload):
            reason = thai_word_spacing_reason(text)
            if reason:
                column = f"payload.{path}" if path else "payload"
                findings.append(
                    f"FAILED {source}: {common} column={column}: "
                    f"{reason}: {text!r}"
                )
    answer_key = item.get("check_answer_key")
    if not nonempty_str(answer_key):
        findings.append(
            f"FAILED {source}: {common} column=check_answer_key value=empty: "
            "check_answer_key must be a non-empty string"
        )
        return findings

    if template not in SEEDED_GAME_TEMPLATES:
        findings.append(
            f"FAILED {source}: {common} column=template value={template!r}: "
            "seeded game items must use slide_clinic, chart_lab, stage_cue, "
            "story_order, or hotspot"
        )
        return findings
    if payload.get("kind") != template:
        findings.append(
            f"FAILED {source}: {common} column=payload.kind value={payload.get('kind')!r}: "
            f"payload.kind must match the game template {template!r}"
        )

    if template == "slide_clinic":
        slide = payload.get("slide")
        if not isinstance(slide, dict):
            findings.append(
                f"FAILED {source}: {common} column=payload.slide value=not-an-object: "
                "slide_clinic payload needs a slide object"
            )
        else:
            if not nonempty_str(slide.get("title_th")):
                findings.append(
                    f"FAILED {source}: {common} column=payload.slide.title_th "
                    f"value={slide.get('title_th')!r}: slide title_th must be non-empty"
                )
            lines = slide.get("lines")
            if (
                not isinstance(lines, list)
                or not lines
                or not all(nonempty_str(line) for line in lines)
            ):
                findings.append(
                    f"FAILED {source}: {common} column=payload.slide.lines "
                    "value=invalid: slide lines must be a non-empty array of non-empty strings"
                )
            elif len(lines) > GAME_MAX_SLIDE_LINES:
                findings.append(
                    f"FAILED {source}: {common} column=payload.slide.lines "
                    f"value={len(lines)}: slide lines must contain at most "
                    f"{GAME_MAX_SLIDE_LINES} entries"
                )
        zone_keys = labeled_entries_valid(
            payload.get("zones"),
            "zones",
            source,
            common,
            findings,
            key_re=GAME_ZONE_KEY_RE,
            minimum=2,
            maximum=2,
        )
        tool_keys = labeled_entries_valid(
            payload.get("tools"),
            "tools",
            source,
            common,
            findings,
            key_re=GAME_ITEM_KEY_RE,
            minimum=4,
            maximum=5,
        )
        check_anchor_answer(
            answer_key,
            SLIDE_CLINIC_ANSWER_RE,
            "slide_clinic",
            "zone",
            zone_keys,
            tool_keys,
            "tool",
            source,
            common,
            findings,
        )

    elif template == "chart_lab":
        if not nonempty_str(payload.get("story_th")):
            findings.append(
                f"FAILED {source}: {common} column=payload.story_th value=empty: "
                "chart_lab story_th must be a non-empty string"
            )
        for preview_field in ("title_th", "axis_x_th", "axis_y_th", "legend_th"):
            if not nonempty_str(payload.get(preview_field)):
                findings.append(
                    f"FAILED {source}: {common} column=payload.{preview_field} "
                    f"value={payload.get(preview_field)!r}: "
                    f"chart_lab {preview_field} must be a non-empty string"
                )
        data = payload.get("data")
        if not isinstance(data, dict):
            findings.append(
                f"FAILED {source}: {common} column=payload.data value=not-an-object: "
                "chart_lab payload needs a data object"
            )
        else:
            labels = data.get("labels")
            values = data.get("values")
            if (
                not isinstance(labels, list)
                or not labels
                or not all(nonempty_str(label) for label in labels)
            ):
                findings.append(
                    f"FAILED {source}: {common} column=payload.data.labels "
                    "value=invalid: data labels must be a non-empty array of non-empty strings"
                )
            if (
                not isinstance(values, list)
                or not values
                or not all(
                    isinstance(value, (int, float))
                    and not isinstance(value, bool)
                    and math.isfinite(value)
                    for value in values
                )
            ):
                findings.append(
                    f"FAILED {source}: {common} column=payload.data.values "
                    "value=invalid: data values must be a non-empty array of finite numbers"
                )
            if (
                isinstance(labels, list)
                and isinstance(values, list)
                and len(labels) != len(values)
            ):
                findings.append(
                    f"FAILED {source}: {common} column=payload.data "
                    f"value={len(labels)}/{len(values)}: data labels and values must have the same length"
                )
        chart_keys = labeled_entries_valid(
            payload.get("chartOptions"),
            "chartOptions",
            source,
            common,
            findings,
            key_re=GAME_ITEM_KEY_RE,
            minimum=4,
            maximum=4,
            required_keys=CHART_LAB_CHART_KEYS,
        )
        element_keys = labeled_entries_valid(
            payload.get("elementOptions"),
            "elementOptions",
            source,
            common,
            findings,
            key_re=GAME_ITEM_KEY_RE,
            minimum=4,
            maximum=4,
            required_keys=CHART_LAB_ELEMENT_KEYS,
        )
        check_anchor_answer(
            answer_key,
            CHART_LAB_ANSWER_RE,
            "chart_lab",
            "chart",
            chart_keys,
            element_keys,
            "element",
            source,
            common,
            findings,
        )

    elif template == "stage_cue":
        scene = payload.get("scene")
        scene_object_keys = []
        if not isinstance(scene, dict):
            findings.append(
                f"FAILED {source}: {common} column=payload.scene value=not-an-object: "
                "stage_cue payload needs a scene object"
            )
        else:
            if not nonempty_str(scene.get("title_th")):
                findings.append(
                    f"FAILED {source}: {common} column=payload.scene.title_th "
                    f"value={scene.get('title_th')!r}: scene title_th must be non-empty"
                )
            scene_object_keys = labeled_entries_valid(
                scene.get("objects"),
                "scene.objects",
                source,
                common,
                findings,
                key_re=GAME_ITEM_KEY_RE,
                minimum=1,
                maximum=10,
            )
        slot_keys = labeled_entries_valid(
            payload.get("slots"),
            "slots",
            source,
            common,
            findings,
            key_re=GAME_SLOT_KEY_RE,
            minimum=3,
            maximum=3,
            object_keys=scene_object_keys,
        )
        cue_keys = labeled_entries_valid(
            payload.get("cueOptions"),
            "cueOptions",
            source,
            common,
            findings,
            key_re=GAME_ITEM_KEY_RE,
            minimum=4,
            maximum=5,
            require_effect=True,
        )
        check_anchor_answer(
            answer_key,
            STAGE_CUE_ANSWER_RE,
            "stage_cue",
            "slot",
            slot_keys,
            cue_keys,
            "cue",
            source,
            common,
            findings,
        )

    elif template == "story_order":
        if not nonempty_str(payload.get("scene_title_th")):
            findings.append(
                f"FAILED {source}: {common} column=payload.scene_title_th "
                f"value={payload.get('scene_title_th')!r}: "
                "story_order scene_title_th must be a non-empty string"
            )
        slot_keys = labeled_entries_valid(
            payload.get("slots"),
            "slots",
            source,
            common,
            findings,
            key_re=GAME_SLOT_KEY_RE,
            minimum=4,
            maximum=6,
        )
        card_keys = labeled_entries_valid(
            payload.get("cards"),
            "cards",
            source,
            common,
            findings,
            key_re=GAME_ITEM_KEY_RE,
            minimum=4,
            maximum=6,
            label_field="text_th",
        )
        slots_raw = payload.get("slots")
        cards_raw = payload.get("cards")
        if (
            isinstance(slots_raw, list)
            and isinstance(cards_raw, list)
            and len(slots_raw) != len(cards_raw)
        ):
            findings.append(
                f"FAILED {source}: {common} column=payload.cards "
                f"value={len(cards_raw)}/{len(slots_raw)}: "
                "story_order slots and cards must have the same length"
            )
        check_anchor_answer(
            answer_key,
            STORY_ORDER_ANSWER_RE,
            "story_order",
            "slot",
            slot_keys,
            card_keys,
            "card",
            source,
            common,
            findings,
            unique_values=True,
            require_all_values=True,
        )

    elif template == "hotspot":
        surface = payload.get("surface")
        if surface not in GAME_HOTSPOT_SURFACES:
            findings.append(
                f"FAILED {source}: {common} column=payload.surface value={surface!r}: "
                f"surface must be one of {'|'.join(GAME_HOTSPOT_SURFACES)}"
            )
        if not nonempty_str(payload.get("headline_th")):
            findings.append(
                f"FAILED {source}: {common} column=payload.headline_th "
                f"value={payload.get('headline_th')!r}: "
                "hotspot headline_th must be a non-empty string"
            )
        groups = payload.get("groups")
        hotspot_keys = []
        if not isinstance(groups, list):
            findings.append(
                f"FAILED {source}: {common} column=payload.groups value=not-an-array: "
                "hotspot groups must be an array"
            )
        else:
            if not 1 <= len(groups) <= 3:
                findings.append(
                    f"FAILED {source}: {common} column=payload.groups "
                    f"value={len(groups)}: hotspot groups must contain 1-3 entries"
                )
            group_keys = []
            for group_index, group in enumerate(groups, 1):
                column = f"payload.groups[{group_index}]"
                if not isinstance(group, dict):
                    findings.append(
                        f"FAILED {source}: {common} column={column} value=not-an-object: "
                        "each group needs key and label_th"
                    )
                    continue
                group_key = group.get("key")
                if not nonempty_str(group_key):
                    findings.append(
                        f"FAILED {source}: {common} column={column}.key "
                        f"value={group_key!r}: key must be a non-empty string"
                    )
                else:
                    group_keys.append(group_key)
                    if GAME_ITEM_KEY_RE.fullmatch(group_key) is None:
                        findings.append(
                            f"FAILED {source}: {common} column={column}.key "
                            f"value={group_key!r}: key does not match {GAME_ITEM_KEY_RE.pattern}"
                        )
                if not nonempty_str(group.get("label_th")):
                    findings.append(
                        f"FAILED {source}: {common} column={column}.label_th "
                        f"value={group.get('label_th')!r}: "
                        "label_th must be a non-empty string"
                    )
                hotspots = group.get("hotspots")
                if not isinstance(hotspots, list) or not hotspots:
                    findings.append(
                        f"FAILED {source}: {common} column={column}.hotspots "
                        "value=invalid: each group hotspots must be a non-empty array"
                    )
                    continue
                for hotspot_index, hotspot in enumerate(hotspots, 1):
                    hotspot_column = f"{column}.hotspots[{hotspot_index}]"
                    if not isinstance(hotspot, dict):
                        findings.append(
                            f"FAILED {source}: {common} column={hotspot_column} "
                            "value=not-an-object: each hotspot needs key and label_th"
                        )
                        continue
                    hotspot_key = hotspot.get("key")
                    if not nonempty_str(hotspot_key):
                        findings.append(
                            f"FAILED {source}: {common} column={hotspot_column}.key "
                            f"value={hotspot_key!r}: key must be a non-empty string"
                        )
                    else:
                        hotspot_keys.append(hotspot_key)
                        if GAME_ITEM_KEY_RE.fullmatch(hotspot_key) is None:
                            findings.append(
                                f"FAILED {source}: {common} column={hotspot_column}.key "
                                f"value={hotspot_key!r}: "
                                f"key does not match {GAME_ITEM_KEY_RE.pattern}"
                            )
                    if not nonempty_str(hotspot.get("label_th")):
                        findings.append(
                            f"FAILED {source}: {common} column={hotspot_column}.label_th "
                            f"value={hotspot.get('label_th')!r}: "
                            "label_th must be a non-empty string"
                        )
            if len(group_keys) != len(set(group_keys)):
                duplicates = sorted({key for key in group_keys if group_keys.count(key) > 1})
                findings.append(
                    f"FAILED {source}: {common} column=payload.groups "
                    f"value={','.join(duplicates)}: group keys must be unique"
                )
            if len(hotspot_keys) != len(set(hotspot_keys)):
                duplicates = sorted(
                    {key for key in hotspot_keys if hotspot_keys.count(key) > 1}
                )
                findings.append(
                    f"FAILED {source}: {common} column=payload.groups "
                    f"value={','.join(duplicates)}: hotspot keys must be unique"
                )
            if not 4 <= len(hotspot_keys) <= 8:
                findings.append(
                    f"FAILED {source}: {common} column=payload.groups "
                    f"value={len(hotspot_keys)}: hotspots must total 4-8 entries"
                )
        if HOTSPOT_ANSWER_RE.fullmatch(answer_key) is None:
            findings.append(
                f"FAILED {source}: {common} column=check_answer_key "
                f"value={answer_key!r}: hotspot answer key does not match the canonical format"
            )
        else:
            pick = answer_key[len("pick="):]
            if pick not in hotspot_keys:
                findings.append(
                    f"FAILED {source}: {common} column=check_answer_key "
                    f"value={answer_key!r}: unknown hotspot key {pick!r}"
                )
    return findings


def parse_anchor_pairs(answer_key):
    """Parse `anchor=value|...` into a dict, or None when malformed."""
    if not isinstance(answer_key, str):
        return None
    pairs = {}
    for token in answer_key.split("|"):
        if "=" not in token:
            return None
        anchor, value = token.split("=", 1)
        if not anchor or not value:
            return None
        pairs[anchor] = value
    return pairs


def check_game_answer_patterns(game_key, template, items, source):
    """Anti-leak checks over a game's decoded answer patterns."""
    findings = []
    parsed = []
    for item in sorted(items, key=lambda row: str(row.get("order_index"))):
        payload, _error = parse_game_payload(item.get("payload"))
        answer = item.get("check_answer_key")
        if isinstance(payload, dict) and nonempty_str(answer):
            parsed.append((item, payload, answer))

    if len(parsed) > 1:
        answers = [answer for _item, _payload, answer in parsed]
        if len(set(answers)) == 1:
            noun = "slide_clinic answers" if template == "slide_clinic" else "answer keys"
            findings.append(
                f"FAILED {source}: game={game_key} item=- column=check_answer_key "
                f"value={answers[0]!r}: {noun} must vary across items in a game"
            )

    if template == "story_order":
        for item, payload, answer in parsed:
            order = item.get("order_index")
            common = f"game={game_key} item={order}"
            cards = payload.get("cards")
            card_keys = []
            if isinstance(cards, list):
                card_keys = [
                    card.get("key") for card in cards if isinstance(card, dict)
                ]
            pairs = parse_anchor_pairs(answer)
            if not card_keys or pairs is None:
                continue
            sequence = [
                pairs[anchor]
                for anchor in sorted(pairs, key=anchor_sort_key)
            ]
            if sequence == card_keys:
                findings.append(
                    f"FAILED {source}: {common} column=payload.cards "
                    f"value={','.join(str(key) for key in card_keys)}: "
                    "story_order cards presentation order must differ from the "
                    "correct answer order"
                )
            if len(sequence) > 1 and sequence == sorted(sequence):
                findings.append(
                    f"FAILED {source}: {common} column=check_answer_key "
                    f"value={answer!r}: story_order answer must not follow a "
                    "predictable sequential card-key order"
                )

    elif template == "hotspot":
        positions = []
        for item, payload, answer in parsed:
            flat_keys = []
            groups = payload.get("groups")
            if isinstance(groups, list):
                for group in groups:
                    if not isinstance(group, dict):
                        continue
                    hotspots = group.get("hotspots")
                    if not isinstance(hotspots, list):
                        continue
                    for hotspot in hotspots:
                        if isinstance(hotspot, dict) and isinstance(
                            hotspot.get("key"), str
                        ):
                            flat_keys.append(hotspot["key"])
            pick = answer[len("pick="):] if answer.startswith("pick=") else ""
            if pick in flat_keys:
                positions.append((item.get("order_index"), flat_keys.index(pick) + 1))
        if len(positions) > 1:
            values = [position for _order, position in positions]
            if all(position == 1 for position in values):
                findings.append(
                    f"FAILED {source}: game={game_key} item=- column=check_answer_key: "
                    "hotspot answer must not consistently be the first hotspot"
                )
            elif len(set(values)) == 1:
                findings.append(
                    f"FAILED {source}: game={game_key} item=- column=check_answer_key: "
                    f"hotspot answer positions must vary across items (always "
                    f"position {values[0]})"
                )
    return findings


def check_games(model, source):
    findings = []
    pendings = []
    checked = 0
    known_chapters = set(model["chapters"])
    games_by_key = {}
    for game in model["games"]:
        key = game.get("game_key")
        if not nonempty_str(key):
            findings.append(
                f"FAILED {source}: game=(missing) column=game_key value={key!r}: "
                "game_key must be a non-empty string"
            )
            continue
        games_by_key[key] = game
        common = f"game={key}"
        template = game.get("template")
        if template not in GAME_TEMPLATES:
            findings.append(
                f"FAILED {source}: {common} column=template value={template!r}: "
                f"template must be one of {'|'.join(GAME_TEMPLATES)}"
            )
        chapter_key = game.get("chapter_key")
        if not CHAPTER_KEY_RE.fullmatch(str(chapter_key or "")):
            findings.append(
                f"FAILED {source}: {common} column=chapter_key value={chapter_key!r}: "
                "chapter_key must look like chapter-NN"
            )
        elif known_chapters and chapter_key not in known_chapters:
            findings.append(
                f"FAILED {source}: {common} column=chapter_key value={chapter_key!r}: "
                "chapter_key names a chapter that is not in the course"
            )
        if game.get("publication_state") not in ("draft", "published", "archived"):
            findings.append(
                f"FAILED {source}: {common} column=publication_state "
                f"value={game.get('publication_state')!r}: must be draft|published|archived"
            )
        if not nonempty_str(game.get("title_th")):
            findings.append(
                f"FAILED {source}: {common} column=title_th value=empty: "
                "title_th must be a non-empty string"
            )
        if not nonempty_str(game.get("description_th")):
            findings.append(
                f"FAILED {source}: {common} column=description_th value=empty: "
                "description_th must be a non-empty string"
            )
        if key in GAME05_GAME_KEYS:
            for column in ("title_th", "description_th"):
                value = game.get(column)
                if isinstance(value, str):
                    reason = thai_word_spacing_reason(value)
                    if reason:
                        findings.append(
                            f"FAILED {source}: {common} column={column}: "
                            f"{reason}: {value!r}"
                        )
        checked += 1

    items_by_game = {}
    for item in model["game_items"]:
        items_by_game.setdefault(item.get("game_key"), []).append(item)
    for game_key in sorted(games_by_key):
        if not items_by_game.get(game_key):
            findings.append(
                f"FAILED {source}: game={game_key} item=- column=items: "
                "each ppg_games row must have at least one item"
            )

    is_replay = source.startswith("replay:")
    for game_key, (chapter_key, template, item_count) in sorted(ARCADE_GAME_SHAPES.items()):
        game = games_by_key.get(game_key)
        if game is None:
            findings.append(
                f"FAILED {source}: game={game_key} item=- column=game_key: "
                "the arcade roster game row is missing"
            )
            continue
        if game.get("chapter_key") != chapter_key:
            findings.append(
                f"FAILED {source}: game={game_key} column=chapter_key "
                f"value={game.get('chapter_key')!r}: roster game chapter must be "
                f"{chapter_key}"
            )
        if game.get("template") != template:
            findings.append(
                f"FAILED {source}: game={game_key} column=template "
                f"value={game.get('template')!r}: roster game template must be "
                f"{template}"
            )
        actual_items = len(items_by_game.get(game_key, []))
        if actual_items != item_count:
            findings.append(
                f"FAILED {source}: game={game_key} item=- column=items "
                f"value={actual_items}: roster game must have {item_count} items"
            )
        if is_replay and game.get("publication_state") != "draft":
            findings.append(
                f"FAILED {source}: game={game_key} column=publication_state "
                f"value={game.get('publication_state')!r}: migration-only replay "
                "must seed arcade games as draft (D7 gate)"
            )
    roster_items = sum(len(items_by_game.get(key, [])) for key in ARCADE_GAME_SHAPES)
    if roster_items != ARCADE_GAME_ITEM_COUNT:
        findings.append(
            f"FAILED {source}: game=(roster) item=- column=items "
            f"value={roster_items}: arcade roster items must total {ARCADE_GAME_ITEM_COUNT}"
        )

    for game_key, items in sorted(items_by_game.items(), key=lambda entry: str(entry[0])):
        if game_key not in games_by_key:
            findings.append(
                f"FAILED {source}: game={game_key} item=- column=game_key: "
                "game item rows exist without a ppg_games row"
            )
            continue
        template = games_by_key[game_key].get("template")
        orders = [item.get("order_index") for item in items]
        if len(orders) != len(set(orders)):
            findings.append(
                f"FAILED {source}: game={game_key} column=order_index: "
                "game item order_index values must be unique"
            )
        checked += 1
        for item in sorted(items, key=lambda row: str(row.get("order_index"))):
            findings.extend(check_game_item(game_key, template, item, source))
        findings.extend(
            check_game_answer_patterns(game_key, template, items, source)
        )
    return findings, pendings, checked


def blueprint_findings(model, source):
    findings = []
    pendings = []
    checked = 0
    for checker in (
        check_chapter_banks,
        check_missions,
        check_mini_checks,
        check_instruments,
        check_games,
    ):
        found, pending, count = checker(model, source)
        findings.extend(found)
        pendings.extend(pending)
        checked += count
    return findings, pendings, checked


# ---------------------------------------------------------------------------
# Static answer-key leak scan (#77)
#
# A learner-readable RPC must never project `is_correct`, `answer_key` or
# `check_answer_key`. Server-side scoring reads (WHERE / INTO / a boolean
# comparison) stay legal; only a projection of the raw key does not.
# ---------------------------------------------------------------------------

FUNCTION_RE = re.compile(
    r"create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"
    r"([A-Za-z_][A-Za-z0-9_]*)\s*\(",
    re.IGNORECASE,
)
GRANT_EXECUTE_RE = re.compile(
    r"^(grant|revoke)\s+execute\s+on\s+function\s+(?:public\.)?"
    r"([A-Za-z_][A-Za-z0-9_]*)\b",
    re.IGNORECASE,
)
LEARNER_ROLES = {"authenticated", "public", "anon"}


def strip_sql_comments(text):
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.DOTALL)
    lines = []
    for line in text.splitlines():
        output = []
        in_string = False
        index = 0
        while index < len(line):
            char = line[index]
            if char == "'":
                in_string = not in_string
                output.append(char)
            elif (
                not in_string
                and char == "-"
                and index + 1 < len(line)
                and line[index + 1] == "-"
            ):
                break
            else:
                output.append(char)
            index += 1
        lines.append("".join(output))
    return "\n".join(lines)


def iter_function_calls(text, name):
    """Yield the argument text of every <name>(...) call, balanced and quoted."""
    pattern = re.compile(r"\b" + re.escape(name) + r"\s*\(", re.IGNORECASE)
    for match in pattern.finditer(text):
        start = match.end()
        depth = 1
        index = start
        while index < len(text) and depth:
            char = text[index]
            if char == "'":
                index += 1
                while index < len(text):
                    if text[index] == "'":
                        if index + 1 < len(text) and text[index + 1] == "'":
                            index += 2
                            continue
                        index += 1
                        break
                    index += 1
                continue
            if char == "(":
                depth += 1
            elif char == ")":
                depth -= 1
                if depth == 0:
                    yield text[start:index]
                    break
            index += 1


def strip_casts(text):
    text = text.strip()
    while True:
        cast = re.search(
            r"::\s*[A-Za-z_][A-Za-z0-9_.]*(\[\])?\s*$", text
        )
        if not cast:
            return text
        text = text[: cast.start()].strip()


def raw_forbidden_column(expression):
    match = re.fullmatch(
        r"(?:[A-Za-z_][A-Za-z0-9_]*\.)?(is_correct|answer_key|check_answer_key)",
        strip_casts(expression),
        re.IGNORECASE,
    )
    return match.group(1) if match else None


def projects_forbidden_value(expression):
    column = raw_forbidden_column(expression)
    if column:
        return column
    wrapper = re.fullmatch(
        r"(?:coalesce|to_jsonb|to_json|to_char)\s*\((.*)\)",
        expression.strip(),
        re.IGNORECASE | re.DOTALL,
    )
    if wrapper:
        for part in split_top_level_commas(wrapper.group(1)):
            column = projects_forbidden_value(part)
            if column:
                return column
    return None


def returns_table_columns(statement):
    match = re.search(
        r"\breturns\s+table\s*\((.*?)\)\s*(?:language|as|\$)",
        statement,
        re.IGNORECASE | re.DOTALL,
    )
    if not match:
        return []
    columns = []
    for part in split_top_level_commas(match.group(1)):
        token = part.strip().split()
        if token:
            columns.append(token[0].strip('"'))
    return columns


def scan_key_projections(name, info, source):
    findings = []
    file = info["file"]
    body = strip_sql_comments(info["body"])
    for column in returns_table_columns(info["statement"]):
        if column in FORBIDDEN_KEY_COLUMNS:
            findings.append(
                f"FAILED {source}: rpc={name} file={file} column={column} "
                f"value=returns-table: a learner-readable RPC must not return "
                "the answer key"
            )
    for call_name in ("jsonb_build_object",):
        for arguments in iter_function_calls(body, call_name):
            for part in split_top_level_commas(arguments):
                column = projects_forbidden_value(part)
                if column:
                    findings.append(
                        f"FAILED {source}: rpc={name} file={file} column={column} "
                        f"value={part.strip()!r}: a learner-readable RPC must not "
                        "project the answer key"
                    )
                    continue
                key = parse_scalar(part)
                if isinstance(key, str) and key in FORBIDDEN_KEY_COLUMNS:
                    findings.append(
                        f"FAILED {source}: rpc={name} file={file} column={key} "
                        f"value={key!r}: a learner-readable RPC must not project "
                        "the answer key"
                    )
    for call_name in ("jsonb_build_array", "jsonb_agg"):
        for arguments in iter_function_calls(body, call_name):
            for part in split_top_level_commas(arguments):
                column = projects_forbidden_value(part)
                if column:
                    findings.append(
                        f"FAILED {source}: rpc={name} file={file} column={column} "
                        f"value={part.strip()!r}: a learner-readable RPC must not "
                        "project the answer key"
                    )
    for match in re.finditer(
        r"\bto_jsonb\s*\(\s*(?:[A-Za-z_][A-Za-z0-9_]*\.)?"
        r"(is_correct|answer_key|check_answer_key)\b",
        body,
        re.IGNORECASE,
    ):
        findings.append(
            f"FAILED {source}: rpc={name} file={file} column={match.group(1)} "
            f"value={match.group(0)!r}: a learner-readable RPC must not project "
            "the answer key"
        )
    return findings


def static_leak_findings(migrations_dir):
    source = f"static:{migrations_dir.name}"
    statements = []
    for path in sorted(migrations_dir.glob("*.sql")):
        for statement in strip_comments_and_split(path.read_text(encoding="utf-8")):
            statements.append((path.name, statement))

    functions = {}
    for filename, statement in statements:
        match = FUNCTION_RE.match(statement)
        if not match:
            continue
        body = re.search(
            r"\bas\s+(\$[A-Za-z_0-9]*\$)(.*?)\1",
            statement,
            re.IGNORECASE | re.DOTALL,
        )
        functions[match.group(1)] = {
            "file": filename,
            "statement": statement,
            "body": body.group(2) if body else "",
        }

    grant_roles = {}
    for filename, statement in statements:
        match = GRANT_EXECUTE_RE.match(statement)
        if not match or match.group(1).lower() != "grant":
            continue
        to_clause = re.search(r"\bto\s+(.+)$", statement, re.IGNORECASE | re.DOTALL)
        if not to_clause:
            continue
        roles = {
            part.strip().strip('"').lower()
            for part in to_clause.group(1).split(",")
        }
        grant_roles.setdefault(match.group(2), set()).update(roles)

    findings = []
    for name, info in sorted(functions.items()):
        if name in grant_roles and not (grant_roles[name] & LEARNER_ROLES):
            continue
        findings.extend(scan_key_projections(name, info, source))
    return findings


def self_test_game_model():
    """A minimal synthetic model that satisfies check_games in replay mode."""
    chapter_map = {
        key: (chapter_key, template)
        for key, (chapter_key, template, _count) in ARCADE_GAME_SHAPES.items()
    }
    games = []
    game_items = []
    for game_key, (chapter_key, template) in chapter_map.items():
        games.append(
            {
                "game_key": game_key,
                "chapter_key": chapter_key,
                "template": template,
                "publication_state": "draft",
                "title_th": "title",
                "description_th": "description",
            }
        )
        for order in range(1, 7):
            if template == "slide_clinic":
                payload = {
                    "kind": "slide_clinic",
                    "slide": {"title_th": "slide", "lines": ["line"]},
                    "zones": [
                        {"key": "z1", "label_th": "zone one"},
                        {"key": "z2", "label_th": "zone two"},
                    ],
                    "tools": [
                        {"key": "a", "label_th": "tool a"},
                        {"key": "b", "label_th": "tool b"},
                        {"key": "c", "label_th": "tool c"},
                        {"key": "d", "label_th": "tool d"},
                        {"key": "e", "label_th": "tool e"},
                    ],
                }
                answer = "z1=b|z2=c" if order % 2 else "z1=a|z2=d"
            elif template == "chart_lab":
                payload = {
                    "kind": "chart_lab",
                    "story_th": "story",
                    "title_th": "chart title",
                    "axis_x_th": "x axis",
                    "axis_y_th": "y axis",
                    "legend_th": "series",
                    "data": {"labels": ["a", "b", "c"], "values": [1, 2, 3]},
                    "chartOptions": [
                        {"key": "pie", "label_th": "pie"},
                        {"key": "column", "label_th": "column"},
                        {"key": "line", "label_th": "line"},
                        {"key": "scatter", "label_th": "scatter"},
                    ],
                    "elementOptions": [
                        {"key": "title", "label_th": "title"},
                        {"key": "legend", "label_th": "legend"},
                        {"key": "data_labels", "label_th": "data labels"},
                        {"key": "axis_titles", "label_th": "axis titles"},
                    ],
                }
                answer = (
                    "type=line|elements=axis_titles+title"
                    if order % 2
                    else "type=pie|elements=legend+title"
                )
            elif template == "story_order":
                answer_sequence = (
                    ["c", "a", "d", "b"] if order % 2 else ["b", "d", "a", "c"]
                )
                presentation = list(reversed(answer_sequence))
                payload = {
                    "kind": "story_order",
                    "scene_title_th": "scene",
                    "slots": [
                        {"key": "s1", "label_th": "slot one"},
                        {"key": "s2", "label_th": "slot two"},
                        {"key": "s3", "label_th": "slot three"},
                        {"key": "s4", "label_th": "slot four"},
                    ],
                    "cards": [
                        {"key": key, "text_th": f"card {key}"}
                        for key in presentation
                    ],
                }
                answer = "|".join(
                    f"s{index + 1}={key}"
                    for index, key in enumerate(answer_sequence)
                )
            elif template == "hotspot":
                surface = {
                    "chapter-03": "ribbon",
                    "chapter-07": "smartart",
                    "chapter-09": "delivery",
                }.get(chapter_key, "table")
                payload = {
                    "kind": "hotspot",
                    "surface": surface,
                    "headline_th": "headline",
                    "groups": [
                        {
                            "key": "g1",
                            "label_th": "group one",
                            "hotspots": [
                                {"key": "h1", "label_th": "hotspot one"},
                                {"key": "h2", "label_th": "hotspot two"},
                            ],
                        },
                        {
                            "key": "g2",
                            "label_th": "group two",
                            "hotspots": [
                                {"key": "h3", "label_th": "hotspot three"},
                                {"key": "h4", "label_th": "hotspot four"},
                            ],
                        },
                    ],
                }
                answer = f"pick={['h2', 'h3', 'h4'][(order - 1) % 3]}"
            else:
                payload = {
                    "kind": "stage_cue",
                    "scene": {
                        "title_th": "scene",
                        "objects": [
                            {"key": "obj1", "label_th": "object one"},
                            {"key": "obj2", "label_th": "object two"},
                        ],
                    },
                    "slots": [
                        {"key": "s1", "label_th": "slot one", "object_key": "obj1"},
                        {"key": "s2", "label_th": "slot two", "object_key": "obj2"},
                        {"key": "s3", "label_th": "slot three", "object_key": "obj1"},
                    ],
                    "cueOptions": [
                        {"key": "fade_in", "label_th": "fade", "effect": "fade"},
                        {"key": "slide_in", "label_th": "slide", "effect": "slide"},
                        {"key": "pulse", "label_th": "pulse", "effect": "pulse"},
                        {"key": "exit_zoom", "label_th": "exit", "effect": "exit"},
                    ],
                }
                answer = (
                    "s1=fade_in|s2=pulse|s3=exit_zoom"
                    if order % 2
                    else "s1=slide_in|s2=fade_in|s3=pulse"
                )
            game_items.append(
                {
                    "game_key": game_key,
                    "order_index": order,
                    "prompt_th": "prompt",
                    "payload": payload,
                    "check_answer_key": answer,
                    "explanation_th": "explanation",
                }
            )
    return {
        "chapters": [f"chapter-{index:02d}" for index in range(1, 10)],
        "lessons": [],
        "missions": set(),
        "mission_questions": [],
        "bank": [],
        "steps": [],
        "step_options": [],
        "games": games,
        "game_items": game_items,
        "instruments": {"pretest": [], "posttest": []},
    }


def run_self_tests():
    """Synthetic checks for the Learning Arcade game validator rules."""
    failures = []

    def expect_no_findings(label, model, source="replay:selftest"):
        findings, _pendings, _checked = check_games(model, source)
        if findings:
            failures.append(f"{label}: unexpected findings {findings}")

    def expect_finding(label, model, needle, source="replay:selftest"):
        findings, _pendings, _checked = check_games(model, source)
        if not any(needle in finding for finding in findings):
            failures.append(
                f"{label}: expected finding containing {needle!r}, got {findings}"
            )

    def first_item(model, game_key):
        return next(
            item for item in model["game_items"] if item["game_key"] == game_key
        )

    base = self_test_game_model()
    expect_no_findings("valid replay model", base)
    expect_no_findings("valid live published model", self_test_game_model(), "live-db")

    no_items = self_test_game_model()
    no_items["game_items"] = [
        item
        for item in no_items["game_items"]
        if item["game_key"] != "chapter-04-text-doctor"
    ]
    expect_finding(
        "game without items", no_items, "each ppg_games row must have at least one item"
    )
    expect_finding("missing roster items", no_items, "roster game must have 6 items")

    long_slide = self_test_game_model()
    for item in long_slide["game_items"]:
        if item["game_key"] == "chapter-04-text-doctor":
            item["payload"]["slide"]["lines"] = ["line"] * 21
    expect_finding("slide lines over cap", long_slide, "at most 20 entries")

    kind_mismatch = self_test_game_model()
    first_item(kind_mismatch, "chapter-04-text-doctor")["payload"]["kind"] = "chart_lab"
    expect_finding("payload kind mismatch", kind_mismatch, "payload.kind must match")

    forbidden = self_test_game_model()
    first_item(forbidden, "chapter-04-text-doctor")["payload"]["answer_key"] = "b"
    expect_finding("forbidden payload field", forbidden, "forbidden-field")

    slide_format = self_test_game_model()
    first_item(slide_format, "chapter-04-text-doctor")["check_answer_key"] = "z1=!"
    expect_finding(
        "slide_clinic answer format", slide_format, "does not match the canonical format"
    )

    slide_unknown_tool = self_test_game_model()
    first_item(slide_unknown_tool, "chapter-04-text-doctor")["check_answer_key"] = "z1=z|z2=y"
    expect_finding("slide_clinic unknown tool", slide_unknown_tool, "unknown tool keys")

    slide_zones = self_test_game_model()
    first_item(slide_zones, "chapter-04-text-doctor")["check_answer_key"] = "z1=b|z3=c"
    expect_finding("slide_clinic unknown zone", slide_zones, "unknown zone keys")
    expect_finding("slide_clinic missing zone", slide_zones, "missing zone keys")

    slide_order = self_test_game_model()
    first_item(slide_order, "chapter-04-text-doctor")["check_answer_key"] = "z2=c|z1=b"
    expect_finding("slide_clinic answer order", slide_order, "canonical sorted order")

    chart_data = self_test_game_model()
    first_item(chart_data, "chapter-06-chart-match")["payload"]["data"]["values"] = [1, 2]
    expect_finding("chart_lab data length", chart_data, "must have the same length")

    chart_preview_missing = self_test_game_model()
    del first_item(chart_preview_missing, "chapter-06-chart-match")["payload"]["title_th"]
    expect_finding(
        "chart_lab missing title_th",
        chart_preview_missing,
        "title_th must be a non-empty string",
    )

    chart_preview_blank = self_test_game_model()
    first_item(chart_preview_blank, "chapter-06-chart-match")["payload"]["legend_th"] = "   "
    expect_finding(
        "chart_lab blank legend_th",
        chart_preview_blank,
        "legend_th must be a non-empty string",
    )

    chart_keys = self_test_game_model()
    chart_item = first_item(chart_keys, "chapter-06-chart-match")
    chart_item["payload"]["chartOptions"][3]["key"] = "donut"
    expect_finding("chart_lab missing chart key", chart_keys, "required keys are missing")

    chart_format = self_test_game_model()
    first_item(chart_format, "chapter-06-chart-match")["check_answer_key"] = "type=line"
    expect_finding(
        "chart_lab answer format", chart_format, "does not match the canonical format"
    )

    chart_type = self_test_game_model()
    first_item(chart_type, "chapter-06-chart-match")["check_answer_key"] = "type=donut|elements=title"
    expect_finding("chart_lab unknown type", chart_type, "unknown chart type")

    chart_element = self_test_game_model()
    first_item(chart_element, "chapter-06-chart-match")["check_answer_key"] = "type=line|elements=foo"
    expect_finding("chart_lab unknown element", chart_element, "unknown element keys")

    chart_order = self_test_game_model()
    first_item(chart_order, "chapter-06-chart-match")["check_answer_key"] = "type=pie|elements=title+legend"
    expect_finding("chart_lab element order", chart_order, "element keys must be in sorted order")

    chart_empty = self_test_game_model()
    first_item(chart_empty, "chapter-06-chart-match")["check_answer_key"] = "type=line|elements="
    expect_no_findings("chart_lab empty elements allowed", chart_empty)

    cue_effect = self_test_game_model()
    cue_item = first_item(cue_effect, "chapter-08-timing-director")
    cue_item["payload"]["cueOptions"][0]["effect"] = "spin"
    expect_finding("stage_cue invalid effect", cue_effect, "effect must be one of")

    cue_object_missing = self_test_game_model()
    cue_slot_item = first_item(cue_object_missing, "chapter-08-timing-director")
    del cue_slot_item["payload"]["slots"][0]["object_key"]
    expect_finding(
        "stage_cue slot missing object_key",
        cue_object_missing,
        "object_key must be a non-empty string",
    )

    cue_object_unknown = self_test_game_model()
    cue_slot_item = first_item(cue_object_unknown, "chapter-08-timing-director")
    cue_slot_item["payload"]["slots"][1]["object_key"] = "obj_missing"
    expect_finding(
        "stage_cue slot unknown object_key",
        cue_object_unknown,
        "object_key must reference scene.objects",
    )

    cue_format = self_test_game_model()
    first_item(cue_format, "chapter-08-timing-director")["check_answer_key"] = "s1=fade_in;s2=pulse;s3=exit_zoom"
    expect_finding(
        "stage_cue answer format", cue_format, "does not match the canonical format"
    )

    cue_unknown = self_test_game_model()
    first_item(cue_unknown, "chapter-08-timing-director")["check_answer_key"] = "s1=missing|s2=pulse|s3=exit_zoom"
    expect_finding("stage_cue unknown cue", cue_unknown, "unknown cue keys")

    cue_slots = self_test_game_model()
    first_item(cue_slots, "chapter-08-timing-director")["check_answer_key"] = "s1=fade_in|s2=pulse"
    expect_finding("stage_cue missing slot", cue_slots, "missing slot keys")

    cue_order = self_test_game_model()
    first_item(cue_order, "chapter-08-timing-director")["check_answer_key"] = "s2=pulse|s1=fade_in|s3=exit_zoom"
    expect_finding("stage_cue answer order", cue_order, "canonical sorted order")

    missing_game = self_test_game_model()
    missing_game["games"] = [
        game
        for game in missing_game["games"]
        if game["game_key"] != "chapter-06-chart-match"
    ]
    expect_finding("missing roster game", missing_game, "roster game row is missing")

    published_replay = self_test_game_model()
    published_replay["games"][0]["publication_state"] = "published"
    expect_finding(
        "replay must be draft", published_replay, "must seed arcade games as draft (D7 gate)"
    )
    expect_no_findings(
        "live published allowed", published_replay, "live-db"
    )

    bad_chapter = self_test_game_model()
    bad_chapter["games"][0]["chapter_key"] = "chapter-06"
    expect_finding(
        "roster chapter mismatch", bad_chapter, "roster game chapter must be chapter-01"
    )

    story_slots = self_test_game_model()
    story_item = first_item(story_slots, "chapter-01-slide-storyline")
    story_item["payload"]["slots"] = story_item["payload"]["slots"][:3]
    expect_finding("story_order slot count", story_slots, "slots must contain 4-6 entries")

    story_cards = self_test_game_model()
    story_item = first_item(story_cards, "chapter-01-slide-storyline")
    story_item["payload"]["cards"] = story_item["payload"]["cards"][:3]
    expect_finding(
        "story_order card count", story_cards, "cards must contain 4-6 entries"
    )
    expect_finding(
        "story_order slot/card length",
        story_cards,
        "story_order slots and cards must have the same length",
    )

    story_card_text = self_test_game_model()
    first_item(story_card_text, "chapter-01-slide-storyline")["payload"]["cards"][0][
        "text_th"
    ] = "   "
    expect_finding(
        "story_order card text", story_card_text, "text_th must be a non-empty string"
    )

    story_card_keys = self_test_game_model()
    first_item(story_card_keys, "chapter-01-slide-storyline")["payload"]["cards"][1][
        "key"
    ] = "a"
    expect_finding("story_order duplicate card key", story_card_keys, "cards keys must be unique")

    story_unknown_card = self_test_game_model()
    first_item(story_unknown_card, "chapter-01-slide-storyline")["check_answer_key"] = (
        "s1=a|s2=b|s3=c|s4=z"
    )
    expect_finding("story_order unknown card", story_unknown_card, "unknown card keys")

    story_repeat_card = self_test_game_model()
    first_item(story_repeat_card, "chapter-01-slide-storyline")["check_answer_key"] = (
        "s1=a|s2=b|s3=c|s4=c"
    )
    expect_finding(
        "story_order repeated card",
        story_repeat_card,
        "card keys must be used exactly once",
    )
    expect_finding(
        "story_order missing card", story_repeat_card, "missing card keys d"
    )

    story_format = self_test_game_model()
    first_item(story_format, "chapter-01-slide-storyline")["check_answer_key"] = "s1=A|s2=b|s3=c|s4=d"
    expect_finding(
        "story_order answer format",
        story_format,
        "story_order answer key does not match the canonical format",
    )

    story_order = self_test_game_model()
    first_item(story_order, "chapter-01-slide-storyline")["check_answer_key"] = "s2=b|s1=a|s3=c|s4=d"
    expect_finding("story_order answer order", story_order, "canonical sorted order")

    hotspot_surface = self_test_game_model()
    first_item(hotspot_surface, "chapter-03-ribbon-rush")["payload"]["surface"] = "canvas"
    expect_finding(
        "hotspot invalid surface",
        hotspot_surface,
        "surface must be one of ribbon|smartart|table|delivery",
    )

    hotspot_headline = self_test_game_model()
    first_item(hotspot_headline, "chapter-03-ribbon-rush")["payload"]["headline_th"] = " "
    expect_finding(
        "hotspot blank headline", hotspot_headline, "headline_th must be a non-empty string"
    )

    hotspot_groups = self_test_game_model()
    first_item(hotspot_groups, "chapter-03-ribbon-rush")["payload"]["groups"] = []
    expect_finding("hotspot group count", hotspot_groups, "groups must contain 1-3 entries")
    expect_finding("hotspot total count", hotspot_groups, "hotspots must total 4-8 entries")

    hotspot_total = self_test_game_model()
    hotspot_item = first_item(hotspot_total, "chapter-03-ribbon-rush")
    hotspot_item["payload"]["groups"][1]["hotspots"] = []
    expect_finding(
        "hotspot empty group",
        hotspot_total,
        "each group hotspots must be a non-empty array",
    )
    expect_finding("hotspot too few", hotspot_total, "hotspots must total 4-8 entries")

    hotspot_duplicate = self_test_game_model()
    hotspot_item = first_item(hotspot_duplicate, "chapter-03-ribbon-rush")
    hotspot_item["payload"]["groups"][1]["hotspots"][0]["key"] = "h1"
    expect_finding(
        "hotspot duplicate key", hotspot_duplicate, "hotspot keys must be unique"
    )

    hotspot_group_key = self_test_game_model()
    hotspot_item = first_item(hotspot_group_key, "chapter-03-ribbon-rush")
    hotspot_item["payload"]["groups"][1]["key"] = "g1"
    expect_finding(
        "hotspot duplicate group key", hotspot_group_key, "group keys must be unique"
    )

    hotspot_format = self_test_game_model()
    first_item(hotspot_format, "chapter-03-ribbon-rush")["check_answer_key"] = "h1"
    expect_finding(
        "hotspot answer format",
        hotspot_format,
        "hotspot answer key does not match the canonical format",
    )

    hotspot_unknown = self_test_game_model()
    first_item(hotspot_unknown, "chapter-03-ribbon-rush")["check_answer_key"] = "pick=h9"
    expect_finding("hotspot unknown key", hotspot_unknown, "unknown hotspot key")

    spaced_title = self_test_game_model()
    for game in spaced_title["games"]:
        if game["game_key"] == "chapter-01-slide-storyline":
            game["title_th"] = "\u0e40\u0e23\u0e37\u0e48\u0e2d\u0e07 \u0e40\u0e25\u0e48\u0e32"
    expect_finding(
        "game title Thai word spacing",
        spaced_title,
        "column=title_th: thai-word-spacing",
    )

    spaced_prompt = self_test_game_model()
    first_item(spaced_prompt, "chapter-01-slide-storyline")["prompt_th"] = (
        "\u0e40\u0e23\u0e35\u0e22\u0e07 \u0e01\u0e32\u0e23\u0e4c\u0e14"
    )
    expect_finding(
        "game prompt Thai word spacing",
        spaced_prompt,
        "column=prompt_th: thai-word-spacing",
    )

    spaced_payload = self_test_game_model()
    spaced_item = first_item(spaced_payload, "chapter-01-slide-storyline")
    spaced_item["payload"]["cards"][0]["text_th"] = (
        "\u0e40\u0e23\u0e37\u0e48\u0e2d\u0e07 \u0e40\u0e25\u0e48\u0e32"
    )
    expect_finding(
        "game payload Thai word spacing",
        spaced_payload,
        "column=payload.cards.0.text_th",
    )

    mixed_spacing = self_test_game_model()
    mixed_item = first_item(mixed_spacing, "chapter-01-slide-storyline")
    mixed_item["prompt_th"] = (
        "\u0e43\u0e0a\u0e49 PowerPoint 2 \u0e41\u0e1c\u0e48\u0e19"
    )
    expect_no_findings("mixed Thai/English/digit spacing allowed", mixed_spacing)

    leaky_cards = self_test_game_model()
    leaky_item = first_item(leaky_cards, "chapter-01-slide-storyline")
    leaky_pairs = parse_anchor_pairs(leaky_item["check_answer_key"])
    leaky_sequence = [
        leaky_pairs[anchor]
        for anchor in sorted(leaky_pairs, key=anchor_sort_key)
    ]
    cards_by_key = {
        card["key"]: card for card in leaky_item["payload"]["cards"]
    }
    leaky_item["payload"]["cards"] = [
        cards_by_key[key] for key in leaky_sequence
    ]
    expect_finding(
        "story_order card order leak",
        leaky_cards,
        "cards presentation order must differ from the correct answer order",
    )

    sequential_story = self_test_game_model()
    sequential_item = first_item(sequential_story, "chapter-01-slide-storyline")
    sequential_item["check_answer_key"] = "s1=a|s2=b|s3=c|s4=d"
    expect_finding(
        "story_order sequential answer order",
        sequential_story,
        "predictable sequential card-key order",
    )

    same_story = self_test_game_model()
    for item in same_story["game_items"]:
        if item["game_key"] == "chapter-01-slide-storyline":
            item["check_answer_key"] = "s1=a|s2=c|s3=b|s4=d"
    expect_finding(
        "story_order answers must vary",
        same_story,
        "answer keys must vary across items in a game",
    )

    same_slide = self_test_game_model()
    for item in same_slide["game_items"]:
        if item["game_key"] == "chapter-04-text-doctor":
            item["check_answer_key"] = "z1=b|z2=c"
    expect_finding(
        "slide_clinic answers must vary",
        same_slide,
        "slide_clinic answers must vary",
    )

    first_hotspot = self_test_game_model()
    for item in first_hotspot["game_items"]:
        if item["game_key"] == "chapter-03-ribbon-rush":
            item["check_answer_key"] = "pick=h1"
    expect_finding(
        "hotspot must not always be first",
        first_hotspot,
        "first hotspot",
    )

    fixed_hotspot = self_test_game_model()
    for item in fixed_hotspot["game_items"]:
        if item["game_key"] == "chapter-03-ribbon-rush":
            item["check_answer_key"] = "pick=h2"
    expect_finding(
        "hotspot answer positions must vary",
        fixed_hotspot,
        "positions must vary",
    )

    return failures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=["auto", "replay", "live"], default="auto")
    parser.add_argument("--migrations", type=Path, default=DEFAULT_MIGRATIONS)
    parser.add_argument(
        "--strict",
        action="store_true",
        help="treat every pending content item (#78+/#83/#84) as a failure",
    )
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="run synthetic validator checks (no database or migrations)",
    )
    arguments = parser.parse_args()

    if arguments.self_test:
        failures = run_self_tests()
        if failures:
            for failure in failures:
                print(f"SELF-TEST FAILED: {failure}")
            return 1
        print("SELF-TEST OK: Learning Arcade game checks")
        return 0

    if arguments.mode == "live":
        if not has_live_db():
            print(
                "FAILED live: the local Supabase DB (supabase_db_ppga) is not reachable; "
                "run `supabase start` or use --mode replay",
                file=sys.stderr,
            )
            return 2
        findings, pendings, checked, scanned = scan_live(arguments.migrations)
        source = "live local Supabase DB"
    elif arguments.mode == "replay":
        try:
            findings, pendings, checked, scanned, file_count = scan_replay(
                arguments.migrations
            )
        except (OSError, ValueError) as exc:
            print(f"REPLAY-ERROR: {exc}", file=sys.stderr)
            return 2
        source = f"{file_count} migration file(s) replayed from {arguments.migrations}"
    else:
        if has_live_db():
            findings, pendings, checked, scanned = scan_live(arguments.migrations)
            source = "live local Supabase DB"
        else:
            try:
                findings, pendings, checked, scanned, file_count = scan_replay(
                    arguments.migrations
                )
            except (OSError, ValueError) as exc:
                print(f"REPLAY-ERROR: {exc}", file=sys.stderr)
                return 2
            source = f"{file_count} migration file(s) replayed from {arguments.migrations}"

    pending_count = len(pendings)
    if arguments.strict:
        findings.extend(
            pending.replace("PENDING", "FAILED", 1) + " [strict]"
            for pending in pendings
        )
        pendings = []

    for finding in findings:
        print(finding)
    for pending in pendings:
        print(pending)
    print(
        f"{len(findings)} finding(s) over {scanned} seeded Thai value(s) "
        f"and {checked} blueprint check(s) [{source}]; "
        f"{pending_count} pending item(s) awaiting content (#78+/#83/#84)"
    )
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
