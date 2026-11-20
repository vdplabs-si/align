#!/usr/bin/env node
// Regenerates docs/PRD.md and docs/wireframes/*.png from the source-of-truth PRD .docx.
// Runs on both runtimes:  bun run docs:prd   |   npm run docs:prd
// Usage: node scripts/prd-to-md.mjs [input.docx] [out.md] [imageDir]
// No dependencies on purpose: a minimal ZIP reader + regex over WordprocessingML.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [input = 'docs/ALIGN_Prototype_PRD_v2.1.docx', outMd = 'docs/PRD.md', imgDir = 'docs/wireframes'] =
  process.argv.slice(2);
const imgRel = path.relative(path.dirname(outMd), imgDir).split(path.sep).join('/');

// ---------- ZIP ----------
const zip = fs.readFileSync(input);
function entry(name) {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = zip.readUInt32LE(eocd + 16);
  const n = zip.readUInt16LE(eocd + 10);
  for (let i = 0; i < n; i++) {
    const method = zip.readUInt16LE(p + 10), csize = zip.readUInt32LE(p + 20);
    const nl = zip.readUInt16LE(p + 28), el = zip.readUInt16LE(p + 30), cl = zip.readUInt16LE(p + 32);
    const lho = zip.readUInt32LE(p + 42);
    if (zip.subarray(p + 46, p + 46 + nl).toString() === name) {
      const start = lho + 30 + zip.readUInt16LE(lho + 26) + zip.readUInt16LE(lho + 28);
      const data = zip.subarray(start, start + csize);
      return method === 8 ? zlib.inflateRawSync(data) : data;
    }
    p += 46 + nl + el + cl;
  }
  throw new Error(`entry not found in ${input}: ${name}`);
}

const xml = entry('word/document.xml').toString('utf8');
const relTarget = {};
for (const m of entry('word/_rels/document.xml.rels').toString('utf8').matchAll(/Id="(rId\d+)"[^>]*Target="([^"]+)"/g))
  relTarget[m[1]] = m[2];
const body = xml.slice(xml.indexOf('<w:body>') + 8, xml.lastIndexOf('</w:body>'));

// ---------- WordprocessingML parsing ----------
function topLevel(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const p = src.indexOf('<w:p', i), t = src.indexOf('<w:tbl>', i);
    if (p === -1 && t === -1) break;
    if (t !== -1 && (p === -1 || t < p)) {
      const re = /<w:tbl>|<\/w:tbl>/g;
      re.lastIndex = t;
      let depth = 0, j = t, m;
      while ((m = re.exec(src))) {
        depth += m[0] === '<w:tbl>' ? 1 : -1;
        if (depth === 0) { j = re.lastIndex; break; }
      }
      out.push({ type: 'tbl', xml: src.slice(t, j) });
      i = j;
    } else {
      const ch = src[p + 4];
      if (ch !== '>' && ch !== ' ') { i = p + 4; continue; } // <w:pPr>, <w:pStyle> ...
      const end = src.indexOf('</w:p>', p);
      out.push({ type: 'p', xml: src.slice(p, end + 6) });
      i = end + 6;
    }
  }
  return out;
}

const decode = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function runs(pXml) {
  const res = [];
  for (const m of pXml.matchAll(/<w:r[ >][\s\S]*?<\/w:r>/g)) {
    const r = m[0];
    const rPr = (r.match(/<w:rPr>[\s\S]*?<\/w:rPr>/) || [''])[0];
    const drawing = r.match(/<w:drawing>[\s\S]*?<\/w:drawing>/);
    if (drawing) {
      res.push({
        drawing: {
          embed: (drawing[0].match(/r:embed="([^"]+)"/) || [])[1],
          descr: (drawing[0].match(/descr="([^"]+)"/) || [])[1] || 'image',
        },
      });
      continue;
    }
    let text = '';
    for (const t of r.matchAll(/<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br[^>]*\/>/g)) {
      if (t[0] === '<w:tab/>') text += '\t';
      else if (t[0].startsWith('<w:br')) text += '\n';
      else text += decode(t[1]);
    }
    if (text)
      res.push({
        text,
        bold: /<w:b\/>|<w:b w:val="(1|true)"\/>/.test(rPr),
        mono: /Liberation Mono|Consolas|Courier/.test(rPr),
      });
  }
  return res;
}

function inline(rs) {
  const merged = [];
  for (const r of rs) {
    if (r.drawing) continue;
    const last = merged[merged.length - 1];
    if (last && last.bold === r.bold && last.mono === r.mono) last.text += r.text;
    else merged.push({ ...r });
  }
  return merged
    .map((r) => {
      if (!r.text.trim()) return r.text;
      const lead = r.text.match(/^\s*/)[0], trail = r.text.match(/\s*$/)[0];
      let core = r.text.trim();
      if (r.mono) core = '`' + core + '`';
      if (r.bold) core = '**' + core + '**';
      return lead + core + trail;
    })
    .join('')
    .replace(/\t/g, ' ')
    .replace(/ {2,}/g, ' ');
}

const style = (pXml) => (pXml.match(/<w:pStyle w:val="([^"]+)"/) || [])[1] || '';
const plain = (rs) => rs.filter((r) => !r.drawing).map((r) => r.text).join('');
const blocks = topLevel(body);

// ---------- Pass 1: name + extract wireframes by the W/M screen heading they sit under ----------
const imgName = {};
let screen = null;
for (const b of blocks) {
  if (b.type !== 'p') continue;
  const st = style(b.xml), rs = runs(b.xml);
  if (st === 'Heading2') screen = (plain(rs).match(/^((?:W|M)\d\d)\s*-/) || [])[1] || null;
  else if (st === 'Heading1') screen = null;
  for (const r of rs) {
    if (!r.drawing || !screen || imgName[r.drawing.embed]) continue;
    const slug = r.drawing.descr
      .replace(/^3D illustrated AI-first |^Mobile mobile_| interface wireframe$| wireframe$/g, '')
      .trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    imgName[r.drawing.embed] = `${screen}-${slug}.png`;
  }
}
fs.mkdirSync(imgDir, { recursive: true });
for (const [rid, name] of Object.entries(imgName)) fs.writeFileSync(path.join(imgDir, name), entry('word/' + relTarget[rid]));

// ---------- Pass 2: render Markdown ----------
const cell = (tc) =>
  [...tc.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)]
    .map((m) => inline(runs(m[0])).trim()).filter(Boolean)
    .join('<br>').replace(/\n/g, '<br>').replace(/\|/g, '\\|');

function table(tblXml) {
  const rows = [...tblXml.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((m) =>
    [...m[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((c) => cell(c[0])));
  if (!rows.length) return '';
  const w = Math.max(...rows.map((r) => r.length));
  const pad = (r) => [...r, ...Array(w - r.length).fill('')];
  const head = pad(rows[0]).map((c) => c.replace(/\*\*/g, ''));
  return [
    '| ' + head.join(' | ') + ' |',
    '|' + head.map(() => ' --- ').join('|') + '|',
    ...rows.slice(1).map((r) => '| ' + pad(r).join(' | ') + ' |'),
  ].join('\n');
}

const out = [];
let code = null, first = true;
const flushCode = () => { if (code) { out.push('```json\n' + code.join('\n') + '\n```'); code = null; } };

for (const b of blocks) {
  if (b.type === 'tbl') { flushCode(); out.push(table(b.xml)); continue; }
  const st = style(b.xml), rs = runs(b.xml), txt = plain(rs);
  const textRuns = rs.filter((r) => !r.drawing && r.text.trim());
  if (textRuns.length && textRuns.every((r) => r.mono) && !st && /^[\s{}\[\]"]/.test(txt)) {
    (code ||= []).push(txt.replace(/\t/g, '  '));
    continue;
  }
  flushCode();
  for (const r of rs) if (r.drawing && imgName[r.drawing.embed]) out.push(`![${r.drawing.descr}](${imgRel}/${imgName[r.drawing.embed]})`);
  if (!txt.trim()) continue;
  const md = inline(rs).trim().replace(/ *\n */g, '  \n');
  if (first) { out.push('# ' + txt.trim()); first = false; }
  else if (st === 'Heading1') out.push('## ' + txt.trim());
  else if (st === 'Heading2') out.push('### ' + txt.trim());
  else if (st === 'ListBullet') out.push('- ' + md);
  else if (/^WIREFRAME •/.test(txt.trim())) out.push('*' + txt.trim().replace(/\s+/g, ' ') + '*');
  else out.push(md.replace(/^(\d+)\.\s+/, '$1. '));
}
flushCode();

const isList = (s) => s && (/^- /.test(s) || /^\d+\. /.test(s));
const bodyMd = out.reduce((acc, cur, i) => (i === 0 ? cur : acc + (isList(cur) && isList(out[i - 1]) ? '\n' : '\n\n') + cur), '');
const header = [
  '<!--',
  `  GENERATED from ${input.split(path.sep).join('/')} (source of truth) by scripts/prd-to-md.mjs.`,
  `  Wireframes extracted to ${imgDir.split(path.sep).join('/')}/. Do not hand-edit requirement text here;`,
  '  update the .docx and run `bun run docs:prd` (or `npm run docs:prd`).',
  '  Requirement IDs (D-, G-, A1-A8, FR-, AT-, W/M screens) are stable references for code, tests and PRs.',
  '-->',
  '',
].join('\n');
fs.writeFileSync(outMd, header + '\n' + bodyMd + '\n');
console.log(`wrote ${outMd} and ${Object.keys(imgName).length} wireframes to ${imgDir}/`);
