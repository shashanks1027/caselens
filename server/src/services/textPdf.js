// Writes plain text as a simple, real PDF (A4, Helvetica, one input page per PDF page).
// Used for the sample case, so its documents open in the PDF viewer like uploaded ones.

const PAGE = { width: 595, height: 842, margin: 64 };
const BODY = { font: 'F1', size: 11, leading: 15.5 };
const HEADING = { font: 'F2', size: 12.5, leading: 19 };
const FOOTER_SIZE = 8.5;

// Approximate Helvetica advance widths (in ems), good enough to wrap lines inside the margins
function charWidth(ch) {
  if (ch === ' ' || /[.,:;'!|()[\]ilIjtf-]/.test(ch)) return 0.28;
  if (/[mwMW]/.test(ch)) return 0.85;
  if (/[A-Z]/.test(ch)) return 0.68;
  return 0.56;
}
const textWidth = (s, size) => [...s].reduce((w, ch) => w + charWidth(ch), 0) * size;

function wrap(line, size, maxWidth) {
  const out = [];
  let current = '';
  for (const word of line.split(' ')) {
    const next = current ? `${current} ${word}` : word;
    if (current && textWidth(next, size) > maxWidth) {
      out.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  out.push(current);
  return out;
}

// Standard fonts use WinAnsiEncoding: Latin-1 plus typographic quotes and dashes
const WIN_ANSI = { '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '…': 0x85, '€': 0x80 };
function encode(s) {
  let out = '';
  for (const ch of s) {
    const code = WIN_ANSI[ch] ?? ch.codePointAt(0);
    if (ch === '₹') out += 'Rs '; // no rupee sign in the standard fonts
    else if (code > 0xff || code < 0x20) out += '?';
    else out += String.fromCharCode(code);
  }
  return out.replace(/[\\()]/g, (c) => `\\${c}`);
}

// A short line in capitals (e.g. "STATEMENT OF WITNESS") is set as a heading
const isHeading = (line) => line.length <= 60 && /[A-Z]/.test(line) && line === line.toUpperCase();

/**
 * @param {string[]} pages  text of each page; "\n" separates lines, a blank line adds space
 * @param {{ footer?: (pageNumber: number, pageCount: number) => string }} options
 * @returns {Buffer}
 */
export function textToPdf(pages, { footer } = {}) {
  const maxWidth = PAGE.width - PAGE.margin * 2;
  const objects = [
    null,
    '<< /Type /Catalog /Pages 2 0 R >>',
    null, // page tree, filled in below
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  const pageIds = [];

  pages.forEach((text, i) => {
    const ops = [];
    let y = PAGE.height - PAGE.margin;
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (!line) {
        y -= BODY.leading * 0.6;
        continue;
      }
      const style = isHeading(line) ? HEADING : BODY;
      for (const part of wrap(line, style.size, maxWidth)) {
        y -= style.leading;
        if (y < PAGE.margin) throw new Error(`Page ${i + 1} is too long to fit on one PDF page`);
        ops.push(`BT /${style.font} ${style.size} Tf ${PAGE.margin} ${y.toFixed(1)} Td (${encode(part)}) Tj ET`);
      }
    }
    if (footer) {
      ops.push(`0.45 g BT /F1 ${FOOTER_SIZE} Tf ${PAGE.margin} 36 Td (${encode(footer(i + 1, pages.length))}) Tj ET 0 g`);
    }
    const stream = ops.join('\n');
    const pageId = objects.length;
    pageIds.push(pageId);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`
    );
  });
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(out, 'latin1');
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  out += offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
