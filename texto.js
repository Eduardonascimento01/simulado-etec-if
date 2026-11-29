// texto.js - Processamento de texto e marcação para o Simulado ETEC e IF

function parseInline(str, doc) {
  const regex = /(\*\*([^*]+)\*\*|__([^_]+)__|(<https:\/\/[^>]+>))/g;
  const nodes = [];
  let lastIndex = 0;
  let match;
  while ((match = regex.exec(str)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(doc.createTextNode(str.slice(lastIndex, match.index)));
    }
    if (match[2]) {
      const strong = doc.createElement('strong');
      strong.textContent = match[2];
      nodes.push(strong);
    } else if (match[3]) {
      const u = doc.createElement('u');
      u.textContent = match[3];
      nodes.push(u);
    } else if (match[4]) {
      const url = match[4].slice(1, -1);
      const a = doc.createElement('a');
      a.href = url;
      a.textContent = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      nodes.push(a);
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < str.length) {
    nodes.push(doc.createTextNode(str.slice(lastIndex)));
  }
  return nodes;
}

function paraNos(texto, documento) {
  const doc = documento || (typeof document !== 'undefined' ? document : null);
  if (!doc) throw new Error('Documento não fornecido');
  if (!texto) return [];

  const paragrafos = texto.split(/\r?\n\r?\n/);
  const resultado = [];

  for (const pStr of paragrafos) {
    const p = doc.createElement('p');
    const nosInline = parseInline(pStr, doc);
    for (const no of nosInline) {
      p.appendChild(no);
    }
    resultado.push(p);
  }
  return resultado;
}

function semMarcacao(texto) {
  if (!texto) return '';
  return texto
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/<(https:\/\/[^>]+)>/g, '$1');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { paraNos, semMarcacao };
}
if (typeof window !== 'undefined') {
  window.Texto = { paraNos, semMarcacao };
}
