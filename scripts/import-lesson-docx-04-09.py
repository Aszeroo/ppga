#!/usr/bin/env python3
"""Generate the lesson-content migration for chapters 4-9 from the owner's Word docs.

Body paragraphs are extracted programmatically; no Thai copy is embedded in
this script. Exercise blocks, the chapter title, and the content label are
excluded. The objective / check / summary steps and their check options are
preserved from the production snapshot.
"""
from __future__ import annotations

import argparse
import json
import re
import site
import sys
from pathlib import Path

sys.path.insert(0, site.getusersitepackages())
import docx  # noqa: E402
from docx.oxml.ns import qn  # noqa: E402

MAX_STEP_CHARS = 4000
MAX_STEPS_PER_LESSON = 20
HEADING_MAX_CHARS = 100

CONTENT_LABEL = {4: 62, 5: 63, 6: 64, 7: 64, 8: 14, 9: 14}
POST_EXERCISE = {4: 407, 5: 332, 6: 222, 7: 341, 8: 332, 9: 223}
LESSON_STARTS = {
    4: [63, 179, 306],
    5: [64, 89, 232],
    6: [65, 109, 166],
    7: [65, 103, 207],
    8: [15, 54, 156],
    9: [15, 57, 109],
}

EX_MARK = '\u0e41\u0e1a\u0e1a\u0e1d\u0e36\u0e01\u0e2b\u0e31\u0e14'  # exercise
CONTENT_PREFIX = '\u0e40\u0e19\u0e37\u0e49\u0e2d\u0e2b\u0e32'  # content
THAI_KARN = '\u0e01\u0e32\u0e23'  # "kan" prefix of Thai gerund headings

TOP_HEADING_RE = re.compile(r'^\d+\.\s+\S')
SUB_HEADING_RE = re.compile(r'^\d+(?:\.\d+)+[.)]?\s+\S')
ANY_NUMBER_RE = re.compile(r'^\d+(?:\.\d+)*[.)]?\s+\S')
KARN_SUB_RE = re.compile(r'^\d+(?:\.\d+)+[.)]?\s+' + THAI_KARN)


def paragraph_bold(paragraph) -> bool:
    runs = [run for run in paragraph.runs if run.text.strip()]
    return bool(runs) and all(bool(run.bold) for run in runs)


def load_numbering(document):
    try:
        numbering = document.part.numbering_part.element
    except Exception:
        return {}
    abstract = {}
    for an in numbering.findall(qn('w:abstractNum')):
        aid = an.get(qn('w:abstractNumId'))
        lvl = an.find(qn('w:lvl'))
        fmt = None
        if lvl is not None:
            nf = lvl.find(qn('w:numFmt'))
            fmt = nf.get(qn('w:val')) if nf is not None else None
        abstract[aid] = fmt
    out = {}
    for num in numbering.findall(qn('w:num')):
        nid = num.get(qn('w:numId'))
        ab = num.find(qn('w:abstractNumId'))
        aid = ab.get(qn('w:val')) if ab is not None else None
        out[str(nid)] = abstract.get(aid)
    return out


def list_info(paragraph, numbering):
    pPr = paragraph._p.pPr
    numPr = pPr.find(qn('w:numPr')) if pPr is not None else None
    if numPr is None:
        return None, 0, None
    nid = numPr.find(qn('w:numId'))
    ilvl = numPr.find(qn('w:ilvl'))
    num_id = nid.get(qn('w:val')) if nid is not None else None
    level = int(ilvl.get(qn('w:val'))) if ilvl is not None else 0
    return num_id, level, numbering.get(str(num_id))


def classify(paragraph, index, numbering, counters, chapter):
    text = paragraph.text.strip()
    if not text:
        return None
    style = paragraph.style.name if paragraph.style is not None else ''
    bold = paragraph_bold(paragraph)

    if style == 'List Paragraph':
        if bold:
            return {'kind': 'heading2', 'text': text}
        num_id, level, fmt = list_info(paragraph, numbering)
        if fmt == 'bullet':
            return {'kind': 'bullet', 'text': text}
        if num_id is not None and fmt == 'decimal':
            key = (num_id, level)
            counters[key] = counters.get(key, 0) + 1
            return {'kind': 'numbered', 'text': f'{counters[key]}. {text}'}
        return {'kind': 'bullet', 'text': text}

    if bold:
        if SUB_HEADING_RE.match(text):
            return {'kind': 'heading3', 'text': text}
        if TOP_HEADING_RE.match(text):
            return {'kind': 'heading2', 'text': text}
        return {'kind': 'heading3', 'text': text}

    if style in ('p1', 'No Spacing') and TOP_HEADING_RE.match(text) and len(text) <= HEADING_MAX_CHARS:
        return {'kind': 'heading2', 'text': text}
    if style == 'p1' and len(text) <= 60:
        return {'kind': 'heading3', 'text': text}
    if (KARN_SUB_RE.match(text) or chapter == 9) and SUB_HEADING_RE.match(text) and len(text) <= HEADING_MAX_CHARS:
        return {'kind': 'heading3', 'text': text}
    if ANY_NUMBER_RE.match(text):
        return {'kind': 'numbered', 'text': text}
    return {'kind': 'paragraph', 'text': text}


def render_blocks(blocks):
    parts = []
    i = 0
    while i < len(blocks):
        block = blocks[i]
        if block['kind'] in ('bullet', 'numbered'):
            kind = block['kind']
            lines = []
            while i < len(blocks) and blocks[i]['kind'] == kind:
                prefix = '- ' if kind == 'bullet' else ''
                lines.append(prefix + blocks[i]['text'])
                i += 1
            parts.append('\n'.join(lines))
            continue
        if block['kind'] == 'heading2':
            parts.append('## ' + block['text'])
        elif block['kind'] == 'heading3':
            parts.append('### ' + block['text'])
        else:
            parts.append(block['text'])
        i += 1
    return '\n\n'.join(parts)


def pack_blocks(blocks, limit):
    chunks = []
    current = []
    for block in blocks:
        if len(render_blocks([block])) > limit:
            raise SystemExit(f'single source block exceeds {limit} chars: {block["text"][:60]!r}')
        if current and len(render_blocks(current + [block])) > limit:
            chunks.append(current)
            current = [block]
        else:
            current.append(block)
    if current:
        chunks.append(current)
    return chunks


def chunk_group(blocks, limit):
    if len(render_blocks(blocks)) <= limit:
        return [blocks]
    subgroups = []
    for block in blocks:
        if block['kind'] in ('heading2', 'heading3') or not subgroups:
            subgroups.append([block])
        else:
            subgroups[-1].append(block)
    chunks = []
    for subgroup in subgroups:
        if len(render_blocks(subgroup)) > limit:
            subgroups_chunks = pack_blocks(subgroup, limit)
        else:
            subgroups_chunks = [subgroup]
        for piece in subgroups_chunks:
            if chunks and len(render_blocks(chunks[-1] + piece)) <= limit:
                chunks[-1] = chunks[-1] + piece
            else:
                chunks.append(list(piece))
    return chunks


def group_blocks(blocks):
    groups = []
    for block in blocks:
        if block['kind'] == 'heading2' or not groups:
            groups.append([block])
        else:
            groups[-1].append(block)
    return groups


def sql_text(value):
    if value is None:
        return 'null'
    return "'" + str(value).replace("'", "''") + "'"


def load_snapshot(path):
    rows = json.loads(path.read_text(encoding='utf-8'))
    by_lesson = {}
    for row in rows:
        by_lesson.setdefault(row['lesson_key'], {})[int(row['order_index'])] = row
    return by_lesson


def preserved_steps(rows, lesson_key):
    found = {}
    for row in rows.values():
        if row['kind'] in ('objective', 'check', 'summary'):
            if row['kind'] in found:
                raise SystemExit(f'duplicate {row["kind"]} step in {lesson_key}')
            found[row['kind']] = row
    missing = {'objective', 'check', 'summary'} - set(found)
    if missing:
        raise SystemExit(f'{lesson_key} snapshot missing steps: {sorted(missing)}')
    if not found['check'].get('options'):
        raise SystemExit(f'{lesson_key} check step has no options')
    return found


def build_lesson(lesson_key, blocks, rows):
    kept = preserved_steps(rows, lesson_key)
    groups = group_blocks(blocks)
    chunks = []
    for group in groups:
        chunks.extend(chunk_group(group, MAX_STEP_CHARS))
    if not chunks:
        raise SystemExit(f'{lesson_key} produced no content steps')

    lines = []
    steps = []
    order = 2
    for chunk in chunks:
        body = render_blocks(chunk)
        if len(body) > MAX_STEP_CHARS:
            raise SystemExit(f'{lesson_key} step {order} is {len(body)} chars (> {MAX_STEP_CHARS})')
        steps.append((lesson_key, order, 'explanation', body, '', None, None, None, None, None))
        order += 1
    check_order = order
    steps.append((
        lesson_key, check_order, 'check', '', '',
        kept['check']['check_prompt_th'], kept['check']['check_prompt_en'],
        kept['check']['check_answer_key'], kept['check']['check_explanation_th'],
        kept['check']['check_explanation_en'],
    ))
    summary_order = check_order + 1
    steps.append((
        lesson_key, summary_order, 'summary',
        kept['summary']['body_th'], kept['summary']['body_en'],
        None, None, None, None, None,
    ))
    steps.insert(0, (
        lesson_key, 1, 'objective',
        kept['objective']['body_th'], kept['objective']['body_en'],
        None, None, None, None, None,
    ))
    if len(steps) > MAX_STEPS_PER_LESSON:
        raise SystemExit(f'{lesson_key} has {len(steps)} steps (> {MAX_STEPS_PER_LESSON})')

    values = ',\n  '.join(
        '(' + ', '.join(sql_text(v) if isinstance(v, str) else str(v) if v is not None else 'null' for v in step) + ')'
        for step in steps
    )
    lines.append(
        'insert into public.ppg_lesson_steps\n'
        '  (lesson_key, order_index, kind, body_th, body_en, check_prompt_th, check_prompt_en, '
        'check_answer_key, check_explanation_th, check_explanation_en)\n'
        'values\n  ' + values + ';'
    )
    option_values = ',\n  '.join(
        '(' + ', '.join(str(v) for v in (sql_text(lesson_key), check_order, sql_text(o['option_key']), sql_text(o['option_th']), sql_text(o['option_en']))) + ')'
        for o in sorted(kept['check']['options'], key=lambda x: x['option_key'])
    )
    lines.append(
        'insert into public.ppg_lesson_step_options\n'
        '  (lesson_key, step_order_index, option_key, option_th, option_en)\n'
        'values\n  ' + option_values + ';'
    )
    return lines, {'content_steps': len(chunks), 'check_order': check_order, 'summary_order': summary_order, 'total_steps': len(steps)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docx-dir', type=Path, required=True)
    parser.add_argument('--steps-json', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()

    docs = {}
    for path in sorted(args.docx_dir.glob('*.docx')):
        m = re.search(r'(\d+)\.docx$', path.name)
        if m:
            docs[int(m.group(1))] = path
    wanted = [4, 5, 6, 7, 8, 9]
    missing = [c for c in wanted if c not in docs]
    if missing:
        raise SystemExit(f'missing chapter docs: {missing}')
    snapshot = load_snapshot(args.steps_json)

    body = [
        '-- ============================================================================',
        '-- Lesson content chapters 4-9, imported verbatim from the owner\'s Word docs.',
        '--',
        '-- Generated by scripts/import-lesson-docx-04-09.py. Every non-empty',
        '-- lesson-body paragraph is assigned to one of the three lessons for its',
        '-- chapter; the pre/post exercise blocks are excluded. The shipped',
        '-- objective / mini-check / summary rows (and check options + answer keys)',
        '-- are preserved exactly from production. Body markup is ## major heading,',
        '-- ### sub-heading, - bullet, numbered lines, blank line between blocks.',
        '--',
        '-- Non-check steps carry an empty body_en: the player falls back to the',
        '-- Thai body until translations land (lib/lessonSteps.ts).',
        '-- ============================================================================',
        '',
    ]
    report = []
    for chapter in wanted:
        document = docx.Document(docs[chapter])
        paragraphs = document.paragraphs
        label = CONTENT_LABEL[chapter]
        post = POST_EXERCISE[chapter]
        starts = LESSON_STARTS[chapter]
        if not paragraphs[1].text.strip().startswith(EX_MARK):
            raise SystemExit(f'chapter {chapter}: paragraph 1 is not the pre-exercise marker')
        if not paragraphs[label].text.strip().startswith(CONTENT_PREFIX):
            raise SystemExit(f'chapter {chapter}: paragraph {label} is not the content label')
        if not paragraphs[post].text.strip().startswith(EX_MARK):
            raise SystemExit(f'chapter {chapter}: paragraph {post} is not the post-exercise marker')
        body_start, body_end = label + 1, post - 1
        if starts[0] != body_start or starts[-1] > body_end:
            raise SystemExit(f'chapter {chapter}: lesson starts do not match body bounds')
        if any(starts[i] >= starts[i + 1] for i in range(len(starts) - 1)):
            raise SystemExit(f'chapter {chapter}: lesson starts are not increasing')

        numbering = load_numbering(document)
        counters = {}
        lesson_ranges = []
        for i, start in enumerate(starts):
            end = starts[i + 1] - 1 if i + 1 < len(starts) else body_end
            lesson_ranges.append((start, end))

        wanted_indices = set()
        for a, b in lesson_ranges:
            wanted_indices.update(range(a, b + 1))
        for index in range(body_start, body_end + 1):
            if index not in wanted_indices and paragraphs[index].text.strip():
                raise SystemExit(f'chapter {chapter}: unmapped body paragraph {index}')

        body.append('-- ----------------------------------------------------------------------------')
        body.append(f'-- Chapter {chapter}: replace the three lesson bodies in one transaction.')
        body.append('-- ----------------------------------------------------------------------------')
        body.append('begin;')
        lesson_keys = [f'chapter-{chapter:02d}-lesson-{lesson:02d}' for lesson in (1, 2, 3)]
        body.append('delete from public.ppg_lesson_steps where lesson_key in ('
                    + ', '.join(sql_text(k) for k in lesson_keys) + ');')
        body.append('')
        for lesson_key, (a, b) in zip(lesson_keys, lesson_ranges):
            blocks = []
            source_chars = 0
            for index in range(a, b + 1):
                block = classify(paragraphs[index], index, numbering, counters, chapter)
                if block is None:
                    continue
                blocks.append(block)
                source_chars += len(block['text'])
            rows = snapshot.get(lesson_key)
            if not rows:
                raise SystemExit(f'no production snapshot rows for {lesson_key}')
            lines, meta = build_lesson(lesson_key, blocks, rows)
            body.extend(lines)
            body.append('')
            report.append(
                f'{lesson_key}: source={source_chars} chars content_steps={meta["content_steps"]} '
                f'check_order={meta["check_order"]} total_steps={meta["total_steps"]}'
            )
        body.append('commit;')
        body.append('')
    args.out.write_text('\n'.join(body), encoding='utf-8')
    print(f'wrote {args.out}')
    print('\n'.join(report))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
