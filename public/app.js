/**
 * CSV Quiz Reviewer — app.js
 *
 * Parsing strategy:
 *   We hand the entire pasted blob to PapaParse as one string.
 *   PapaParse tokenises character-by-character, so:
 *     - commas inside "..." are never treated as delimiters
 *     - "" inside a quoted field is an escaped quote (RFC 4180)
 *     - literal newlines inside a quoted field are preserved — the parser
 *       does not confuse them with record separators
 *   This is why we never pre-split on newlines before parsing.
 */

'use strict';

// ── Expected header (case-sensitive) ──────────────────────────────────────
const EXPECTED_HEADER = [
  'Question',
  'Correct Answer',
  'Wrong Answer 1',
  'Wrong Answer 2',
  'Wrong Answer 3',
];
const EXPECTED_COLS = EXPECTED_HEADER.length; // 5

// ── Module-level state ─────────────────────────────────────────────────────
// Lifted to module scope so edit/save functions can read and mutate it.
let annotated = [];

// ── DOM refs ───────────────────────────────────────────────────────────────
const csvInput          = document.getElementById('csvInput');
const parseBtn          = document.getElementById('parseBtn');
const clearBtn          = document.getElementById('clearBtn');
const copyBtn           = document.getElementById('copyBtn');
const copyFeedback      = document.getElementById('copyFeedback');
const excludeHeaderChk  = document.getElementById('excludeHeader');

const summaryEl     = document.getElementById('summary');
const countTotal    = document.getElementById('countTotal');
const countValid    = document.getElementById('countValid');
const countInvalid  = document.getElementById('countInvalid');

const tableWrapper  = document.getElementById('tableWrapper');
const tableBody     = document.getElementById('tableBody');

const invalidSection = document.getElementById('invalidSection');
const invalidList    = document.getElementById('invalidList');

// ── Event listeners ────────────────────────────────────────────────────────
parseBtn.addEventListener('click', handleParse);
clearBtn.addEventListener('click', handleClear);
copyBtn.addEventListener('click', handleCopy);

// Allow Ctrl+Enter to trigger parse from the textarea
csvInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleParse();
});

// ── Main parse handler ─────────────────────────────────────────────────────
function handleParse() {
  const text = csvInput.value.trim();
  if (!text) return;

  // Reset copy feedback
  copyFeedback.textContent = '';

  // Parse the full blob with PapaParse.
  // - header: false  → we handle the header ourselves
  // - skipEmptyLines → ignore blank lines between records
  const result = Papa.parse(text, {
    header: false,
    skipEmptyLines: true,
  });

  let rows = result.data; // array of string[]

  // Collect per-row parser errors keyed by row index (before header strip)
  const parserErrors = {};
  for (const err of result.errors || []) {
    // PapaParse reports row index in err.row (0-based)
    if (err.row != null) {
      if (!parserErrors[err.row]) parserErrors[err.row] = [];
      parserErrors[err.row].push(err.message || err.code || 'Parse error');
    }
  }

  // Detect and strip the header row if present
  if (rows.length > 0 && isHeaderRow(rows[0])) {
    rows = rows.slice(1);
    // Shift parser error indices accordingly
    const shifted = {};
    for (const [idx, msgs] of Object.entries(parserErrors)) {
      const newIdx = Number(idx) - 1;
      if (newIdx >= 0) shifted[newIdx] = msgs;
    }
    // Replace parserErrors contents with shifted indices
    Object.keys(parserErrors).forEach(k => delete parserErrors[k]);
    Object.assign(parserErrors, shifted);
  }

  // Populate module-level annotated array
  annotated = rows.map((cols, i) => annotateRow(cols, i, parserErrors[i]));

  // Render everything
  renderSummary(annotated);
  renderTable(annotated);
  renderInvalidDetails(annotated);
}

// ── Header detection ───────────────────────────────────────────────────────
function isHeaderRow(cols) {
  if (cols.length !== EXPECTED_COLS) return false;
  return cols.every((c, i) => c.trim() === EXPECTED_HEADER[i]);
}

// ── Row annotation ─────────────────────────────────────────────────────────
/**
 * Returns an object describing validity for a single parsed record.
 * @param {string[]} cols        - parsed columns for this record
 * @param {number}   idx         - 0-based data row index (after header strip)
 * @param {string[]|undefined} parserErrs - any PapaParse errors for this row
 */
function annotateRow(cols, idx, parserErrs) {
  const colCount = cols.length;
  const hasParserErrors = parserErrs && parserErrs.length > 0;
  let valid = true;
  const reasons = [];

  if (colCount !== EXPECTED_COLS) {
    valid = false;
    reasons.push(
      `Expected ${EXPECTED_COLS} columns, got ${colCount}.` +
      (colCount > EXPECTED_COLS
        ? ' Field(s) likely contain unquoted commas.'
        : ' Row may be missing fields.')
    );
  }

  if (hasParserErrors) {
    valid = false;
    for (const msg of parserErrs) {
      reasons.push(`Parser error: ${msg}`);
    }
  }

  return {
    rowNum: idx + 1,   // 1-based for display
    cols,
    colCount,
    valid,
    reasons,           // empty array if valid
  };
}

// ── Render summary ─────────────────────────────────────────────────────────
function renderSummary(rows) {
  const total   = rows.length;
  const valid   = rows.filter(r => r.valid).length;
  const invalid = total - valid;

  countTotal.textContent   = total;
  countValid.textContent   = valid;
  countInvalid.textContent = invalid;

  summaryEl.classList.remove('hidden');
}

// ── Refresh summary + invalid section (called after inline edits) ──────────
function refreshSummaryAndInvalid() {
  renderSummary(annotated);
  renderInvalidDetails(annotated);

  // Keep the invalid section visible only if there are still invalid rows
  if (annotated.every(r => r.valid)) {
    invalidSection.classList.add('hidden');
  }
}

// ── Render table ───────────────────────────────────────────────────────────
function renderTable(rows) {
  tableBody.innerHTML = '';

  for (let i = 0; i < rows.length; i++) {
    tableBody.appendChild(buildRow(rows[i], i));
  }

  tableWrapper.classList.remove('hidden');
}

/**
 * Builds a read-only <tr> for one annotated row.
 * @param {object} row   - annotated row object
 * @param {number} idx   - 0-based index into annotated[]
 */
function buildRow(row, idx) {
  const tr = document.createElement('tr');
  tr.className = row.valid ? 'valid' : 'invalid';
  tr.dataset.rowIdx = idx;

  // Row number
  appendCell(tr, row.rowNum, 'row-num');

  // Data columns — pad or truncate to 5 for display
  const display = padCols(row.cols, EXPECTED_COLS);
  for (const val of display) {
    appendCell(tr, val);
  }

  // Status badge
  const statusTd = document.createElement('td');
  const badge = document.createElement('span');
  badge.className = row.valid ? 'badge badge-valid' : 'badge badge-invalid';
  badge.textContent = row.valid ? 'Valid' : 'Invalid';
  statusTd.appendChild(badge);
  tr.appendChild(statusTd);

  // Invalid rows are clickable to enter edit mode
  if (!row.valid) {
    tr.title = 'Click to edit this row';
    tr.addEventListener('click', () => enterEditMode(idx));
  }

  return tr;
}

/** Creates a <td> with text content and appends it to tr. */
function appendCell(tr, text, extraClass) {
  const td = document.createElement('td');
  if (extraClass) td.className = extraClass;
  td.textContent = String(text ?? '');
  tr.appendChild(td);
}

/**
 * Returns a copy of cols that is exactly `len` items long.
 * If cols has fewer items, the rest are filled with ''.
 * If cols has more items, extras are concatenated into the last slot
 * so nothing is silently dropped.
 */
function padCols(cols, len) {
  if (cols.length === len) return cols.slice();
  if (cols.length < len) {
    return [...cols, ...Array(len - cols.length).fill('')];
  }
  // More columns than expected — pack overflow into last visible cell
  const head = cols.slice(0, len - 1);
  const tail = cols.slice(len - 1).join(' | ');
  return [...head, tail];
}

// ── Inline edit mode ───────────────────────────────────────────────────────

/**
 * Switches an invalid row into edit mode.
 *
 * SOURCE OF TRUTH: the initial textarea values come exclusively from the
 * currently rendered td.textContent values in the live DOM row — exactly
 * what the user sees, including padCols overflow merging. No auto-repair,
 * no parser re-run, no inference of any kind.
 *
 * @param {number} idx - 0-based index into annotated[]
 */
function enterEditMode(idx) {
  const tr = tableBody.querySelector(`tr[data-row-idx="${idx}"]`);
  if (!tr) return;

  // Prevent double-entering edit mode
  if (tr.classList.contains('editing')) return;

  // Read all cells. Layout: [0]=row-num, [1..5]=data, [6]=status
  const cells = tr.querySelectorAll('td');

  // Switch row style
  tr.classList.remove('invalid');
  tr.classList.add('editing');

  // Remove the click-to-edit listener by replacing it
  // (cloneNode without children won't work here; we just remove the listener
  // by tracking it with a flag — editing class guard above handles this)

  // Convert each of the 5 data cells to a textarea
  for (let col = 1; col <= 5; col++) {
    const td = cells[col];
    const currentText = td.textContent; // exactly what was displayed
    td.textContent = '';                 // clear read-only content

    const ta = document.createElement('textarea');
    ta.className = 'cell-edit';
    ta.value = currentText;
    // Stop click bubbling so clicking inside a textarea doesn't re-trigger edit
    ta.addEventListener('click', e => e.stopPropagation());
    td.appendChild(ta);
  }

  // Replace status cell with Save / Cancel actions
  const statusTd = cells[6];
  statusTd.textContent = '';

  const actions = document.createElement('div');
  actions.className = 'edit-actions';

  const saveBtn = document.createElement('button');
  saveBtn.className = 'btn btn-save';
  saveBtn.textContent = 'Save';
  saveBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    saveEdit(idx);
  });

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'btn btn-cancel';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    cancelEdit(idx);
  });

  actions.appendChild(saveBtn);
  actions.appendChild(cancelBtn);
  statusTd.appendChild(actions);
}

/**
 * Saves the manually edited values, re-validates, re-renders the row,
 * and refreshes summary + invalid-details section.
 * @param {number} idx - 0-based index into annotated[]
 */
function saveEdit(idx) {
  const tr = tableBody.querySelector(`tr[data-row-idx="${idx}"]`);
  if (!tr) return;

  // Read the 5 textarea values
  const textareas = tr.querySelectorAll('textarea.cell-edit');
  const newCols = Array.from(textareas).map(ta => ta.value);

  // Update the annotated record
  // 5 manual cells always satisfy the 5-column schema
  annotated[idx].cols     = newCols;
  annotated[idx].colCount = newCols.length;
  annotated[idx].valid    = newCols.length === EXPECTED_COLS;
  annotated[idx].reasons  = newCols.length === EXPECTED_COLS
    ? []
    : [`Expected ${EXPECTED_COLS} columns, got ${newCols.length}.`];

  // Re-render this row and refresh counts
  rerenderRow(idx);
  refreshSummaryAndInvalid();
}

/**
 * Cancels editing and restores the previous read-only view.
 * @param {number} idx - 0-based index into annotated[]
 */
function cancelEdit(idx) {
  rerenderRow(idx);
}

/**
 * Replaces the DOM row at data-row-idx with a freshly built read-only row.
 * @param {number} idx - 0-based index into annotated[]
 */
function rerenderRow(idx) {
  const oldTr = tableBody.querySelector(`tr[data-row-idx="${idx}"]`);
  if (!oldTr) return;

  const newTr = buildRow(annotated[idx], idx);
  tableBody.replaceChild(newTr, oldTr);
}

// ── Render invalid details ─────────────────────────────────────────────────
function renderInvalidDetails(rows) {
  const invalid = rows.filter(r => !r.valid);
  invalidList.innerHTML = '';

  if (invalid.length === 0) {
    invalidSection.classList.add('hidden');
    return;
  }

  for (const row of invalid) {
    const card = document.createElement('div');
    card.className = 'invalid-card';

    // Header line: "Row N — reason"
    const header = document.createElement('div');
    header.className = 'card-header';

    const rowNum = document.createElement('span');
    rowNum.className = 'card-rownum';
    rowNum.textContent = `Row ${row.rowNum}`;
    header.appendChild(rowNum);

    const reason = document.createElement('span');
    reason.className = 'card-reason';
    reason.textContent = row.reasons.join(' | ');
    header.appendChild(reason);

    card.appendChild(header);

    // Diagnostics line
    const meta = document.createElement('div');
    meta.className = 'card-meta';
    meta.textContent = `Resolved column count: ${row.colCount}`;
    card.appendChild(meta);

    // Raw cell content (so the user can inspect it)
    const rawDiv = document.createElement('div');
    rawDiv.className = 'card-raw';
    rawDiv.textContent = row.cols.join(' | ');
    card.appendChild(rawDiv);

    invalidList.appendChild(card);
  }

  invalidSection.classList.remove('hidden');
}

// ── Clear handler ──────────────────────────────────────────────────────────
function handleClear() {
  csvInput.value = '';
  tableBody.innerHTML = '';
  invalidList.innerHTML = '';
  annotated = [];
  copyFeedback.textContent = '';

  summaryEl.classList.add('hidden');
  tableWrapper.classList.add('hidden');
  invalidSection.classList.add('hidden');

  csvInput.focus();
}

// ── Copy handler ───────────────────────────────────────────────────────────
/**
 * Copies valid records as TSV to the clipboard.
 * TSV pastes cleanly into Excel and Google Sheets without triggering
 * any CSV delimiter ambiguity — tab is almost never present in quiz text.
 *
 * Feature 1: if the "Exclude header" checkbox is checked, the header row
 * is omitted from the copied output.
 */
function handleCopy() {
  const validRecords = annotated.filter(r => r.valid).map(r => r.cols);

  if (validRecords.length === 0) {
    copyFeedback.textContent = 'No valid rows to copy.';
    return;
  }

  const includeHeader = !excludeHeaderChk.checked;
  const rows = includeHeader ? [EXPECTED_HEADER, ...validRecords] : validRecords;

  const tsv = rows
    .map(row => row.map(cell => cell.replace(/\t/g, ' ')).join('\t'))
    .join('\r\n');

  navigator.clipboard.writeText(tsv).then(() => {
    copyFeedback.textContent = `Copied ${validRecords.length} row(s) ✓`;
    setTimeout(() => { copyFeedback.textContent = ''; }, 3000);
  }).catch(() => {
    fallbackCopy(tsv, validRecords.length);
  });
}

/** Fallback clipboard copy via a temporary textarea element. */
function fallbackCopy(text, rowCount) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    copyFeedback.textContent = `Copied ${rowCount} row(s) ✓`;
    setTimeout(() => { copyFeedback.textContent = ''; }, 3000);
  } catch {
    copyFeedback.textContent = 'Copy failed — please copy manually.';
  }
  document.body.removeChild(ta);
}
