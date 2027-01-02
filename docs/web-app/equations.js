// Puts formulas in Word files as equations that Word can edit. KaTeX gives
// MathML; Word wants its own format, OMML. Needs zip.js loaded first.
const OMML = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const WORDML = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const equationMark = index => `\uE100${index}\uE101`;
const xml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Word takes accents as combining characters.
const ACCENTS = { '^': '\u0302', '~': '\u0303', '˜': '\u0303', '˙': '\u0307', '¨': '\u0308', '→': '\u20D7', '⃗': '\u20D7',
  'ˇ': '\u030C', '´': '\u0301', '`': '\u0300', 'ˋ': '\u0300', 'ˊ': '\u0301', '˘': '\u0306', '¯': '\u0304', 'ˉ': '\u0304', '˚': '\u030A' };
const LINES = '‾―_\u00AF\u0332';
const BIG = /^[∑∏∐∫∬∭∮∯∰⋃⋂⋁⋀⨁⨂⨀⨄⨆]$/;
// Word draws a dotted box in an empty slot, so those hold a zero-width space.
const BLANK = '<m:r><m:t>\u200B</m:t></m:r>';
const LETTERS = { 'double-struck': 'double-struck', script: 'script', fraktur: 'fraktur', 'sans-serif': 'sans-serif', monospace: 'monospace' };

function mathmlToOmml(mathml, display) {
  const math = new DOMParser().parseFromString(mathml, 'application/xml').documentElement;
  if (math.localName !== 'math') throw new Error('That formula could not be read.');
  const body = list([...math.children]).replace(/<m:e(\/>|><\/m:e>)/g, `<m:e>${BLANK}</m:e>`);
  return display ? `<m:oMathPara xmlns:m="${OMML}"><m:oMath>${body}</m:oMath></m:oMathPara>` : `<m:oMath xmlns:m="${OMML}">${body}</m:oMath>`;

  function run(node, text = node.textContent) {
    if (!text || text === '\u2061') return ''; // an invisible "apply function" sign
    const variant = node.getAttribute('mathvariant') || '';
    if (node.localName === 'mtext') return `<m:r><m:rPr><m:nor/></m:rPr><m:t xml:space="preserve">${xml(text)}</m:t></m:r>`;
    const scr = Object.keys(LETTERS).find(name => variant.includes(name));
    const bold = variant.includes('bold');
    const italic = variant.includes('italic') || (!variant && node.localName === 'mi' && [...text].length === 1);
    const sty = bold ? (italic ? 'bi' : 'b') : (italic ? 'i' : 'p');
    return `<m:r><m:rPr>${scr ? `<m:scr m:val="${LETTERS[scr]}"/>` : ''}<m:sty m:val="${sty}"/></m:rPr><m:t xml:space="preserve">${xml(text)}</m:t></m:r>`;
  }

  // The sign at the heart of a sum or integral, with or without its limits.
  function bigSign(node) {
    const core = /^(msub|msup|msubsup|munder|mover|munderover)$/.test(node?.localName) ? node.children[0] : node;
    return core?.localName === 'mo' && BIG.test(core.textContent) ? core.textContent : '';
  }

  function list(nodes) {
    let out = '';
    for (let i = 0; i < nodes.length; i += 1) {
      const sign = bigSign(nodes[i]);
      if (!sign) {
        out += item(nodes[i]);
        continue;
      }
      // Word wants to know what is being summed: everything up to the next = or +, say.
      let end = i + 1;
      while (end < nodes.length && !(end > i + 1 && nodes[end].localName === 'mo' && /^[=<>≤≥≈≠≡→⇒,;+−-]$/.test(nodes[end].textContent))) end += 1;
      out += big(nodes[i], sign, list(nodes.slice(i + 1, end)));
      i = end - 1;
    }
    return out;
  }

  function big(node, sign, body) {
    const kind = node.localName;
    const [, a, b] = node.children;
    const low = /^(msub|msubsup|munder|munderover)$/.test(kind) ? item(a) : '';
    const high = /^(msup|mover)$/.test(kind) ? item(a) : b ? item(b) : '';
    const place = kind.startsWith('mu') || kind === 'mover' ? 'undOvr' : 'subSup';
    return `<m:nary><m:naryPr><m:chr m:val="${sign}"/><m:limLoc m:val="${place}"/>${low ? '' : '<m:subHide m:val="1"/>'}${high ? '' : '<m:supHide m:val="1"/>'}</m:naryPr>`
      + `<m:sub>${low}</m:sub><m:sup>${high}</m:sup><m:e>${body}</m:e></m:nary>`;
  }

  function row(node) {
    const nodes = [...node.children];
    const isFence = mark => mark?.localName === 'mo' && mark.getAttribute('fence') === 'true';
    // \left. and \begin{cases} have a bracket on one side only.
    if (nodes.length === 2 && isFence(nodes[0]) && nodes[1].localName === 'mtable') nodes.push(null);
    if (nodes.length < 2 || !isFence(nodes[0]) || (nodes.at(-1) && !isFence(nodes.at(-1)))) return list(nodes);
    return `<m:d><m:dPr><m:begChr m:val="${xml(nodes[0].textContent)}"/><m:endChr m:val="${xml(nodes.at(-1)?.textContent || '')}"/></m:dPr><m:e>${list(nodes.slice(1, -1))}</m:e></m:d>`;
  }

  function brace(mark, side, base, body) {
    return `<m:groupChr><m:groupChrPr><m:chr m:val="${mark}"/><m:pos m:val="${side}"/><m:vertJc m:val="${base}"/></m:groupChrPr>${body}</m:groupChr>`;
  }

  function item(node) {
    if (!node) return '';
    const kids = [...node.children];
    const at = (tag, n) => `<m:${tag}>${item(kids[n]) || BLANK}</m:${tag}>`;
    if (bigSign(node)) return big(node, bigSign(node), '');
    switch (node.localName) {
      case 'semantics': return item(kids[0]);
      case 'annotation': case 'mphantom': return '';
      case 'mspace': return /^-/.test(node.getAttribute('width') || '') ? '' : run(node, '\u2009');
      case 'mi': case 'mn': case 'mo': case 'mtext': return run(node);
      case 'mfrac': {
        const plain = /^0(\D|$)/.test(node.getAttribute('linethickness') || '');
        return `<m:f>${plain ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : ''}${at('num', 0)}${at('den', 1)}</m:f>`;
      }
      case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${list(kids)}</m:e></m:rad>`;
      case 'mroot': return `<m:rad>${at('deg', 1)}${at('e', 0)}</m:rad>`;
      case 'msub': return `<m:sSub>${at('e', 0)}${at('sub', 1)}</m:sSub>`;
      case 'msup': return `<m:sSup>${at('e', 0)}${at('sup', 1)}</m:sSup>`;
      case 'msubsup': return `<m:sSubSup>${at('e', 0)}${at('sub', 1)}${at('sup', 2)}</m:sSubSup>`;
      case 'munder':
        if (LINES.includes(kids[1].textContent || '?')) return `<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr>${at('e', 0)}</m:bar>`;
        if (/^[⏟⏝⎵]$/.test(kids[1].textContent)) return brace(kids[1].textContent, 'bot', 'top', at('e', 0));
        return `<m:limLow>${at('e', 0)}${at('lim', 1)}</m:limLow>`;
      case 'mover': {
        const mark = kids[1].textContent;
        if (LINES.includes(mark || '?') && mark !== '¯') return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>${at('e', 0)}</m:bar>`;
        if (node.getAttribute('accent') === 'true' && ACCENTS[mark]) return `<m:acc><m:accPr><m:chr m:val="${ACCENTS[mark]}"/></m:accPr>${at('e', 0)}</m:acc>`;
        if (/^[⏞⏜⎴]$/.test(mark)) return brace(mark, 'top', 'bot', at('e', 0));
        return `<m:limUpp>${at('e', 0)}${at('lim', 1)}</m:limUpp>`;
      }
      case 'munderover': return `<m:limUpp><m:e><m:limLow>${at('e', 0)}${at('lim', 1)}</m:limLow></m:e>${at('lim', 2)}</m:limUpp>`;
      case 'menclose': return `<m:borderBox><m:e>${list(kids)}</m:e></m:borderBox>`;
      case 'mtable': {
        const rows = kids.map(line => [...line.children].map(cell => `<m:e>${list([...cell.children])}</m:e>`));
        const width = Math.max(...rows.map(cells => cells.length));
        const sides = (node.getAttribute('columnalign') || '').split(' ');
        const columns = Array.from({ length: width }, (_, n) =>
          `<m:mc><m:mcPr><m:count m:val="1"/><m:mcJc m:val="${/^(left|right)$/.test(sides[n]) ? sides[n] : 'center'}"/></m:mcPr></m:mc>`);
        return `<m:m><m:mPr><m:mcs>${columns.join('')}</m:mcs></m:mPr>${rows.map(cells =>
          `<m:mr>${cells.join('')}${'<m:e/>'.repeat(width - cells.length)}</m:mr>`).join('')}</m:m>`;
      }
      default: return row(node); // mrow, mstyle, mpadded
    }
  }
}

// Swaps each mark left in the document for its equation.
function placeEquations(text, equations) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  for (const t of [...doc.getElementsByTagNameNS(WORDML, 't')]) {
    const pieces = t.textContent.split(/\uE100(\d+)\uE101/);
    if (pieces.length === 1) continue;
    const run = t.parentNode;
    // A formula can only be centred on its own line if nothing shares that line.
    const alone = run.parentNode.textContent.trim() === t.textContent.trim() && pieces.length === 3 && equations[pieces[1]].startsWith('<m:oMathPara') && !pieces[0].trim() && !pieces[2].trim();
    pieces.forEach((piece, i) => {
      if (i % 2) {
        const equation = new DOMParser().parseFromString(equations[piece], 'application/xml').documentElement;
        const inner = alone ? equation : equation.getElementsByTagNameNS(OMML, 'oMath')[0] || equation;
        run.before(doc.importNode(inner, true));
        // Word centres an equation that is alone in its paragraph, unless text follows it.
        if (!alone && pieces.length === 3 && !pieces[2]) pieces[2] = ' ';
      } else if (piece && !(alone && !piece.trim())) {
        const copy = run.cloneNode(true);
        const words = copy.getElementsByTagNameNS(WORDML, 't')[0];
        words.textContent = piece;
        words.setAttribute('xml:space', 'preserve');
        run.before(copy);
      }
    });
    run.remove();
  }
  return new XMLSerializer().serializeToString(doc);
}

async function addEquations(file, equations) {
  zip.configure({ useWebWorkers: false });
  const reader = new zip.ZipReader(new zip.BlobReader(new Blob([file])));
  const writer = new zip.ZipWriter(new zip.BlobWriter());
  for (const entry of await reader.getEntries()) {
    if (entry.directory) continue;
    const isBody = entry.filename === 'word/document.xml';
    const content = isBody
      ? new zip.TextReader(placeEquations(await entry.getData(new zip.TextWriter()), equations))
      : new zip.BlobReader(await entry.getData(new zip.BlobWriter()));
    await writer.add(entry.filename, content);
  }
  return new Uint8Array(await (await writer.close()).arrayBuffer());
}
