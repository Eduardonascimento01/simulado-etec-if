// teste.js - Testes automatizados para texto.js, simulado.js e validação de dados

const fs = require('fs');
const path = require('path');
const { paraNos, semMarcacao } = require('./texto.js');
const { criar, responder, marcar, corrigir, formatarTempo, salvarHistorico } = require('./simulado.js');

class MockElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.textContent = '';
    this.href = '';
    this.target = '';
    this.rel = '';
  }
  appendChild(child) {
    this.children.push(child);
  }
}

const mockDoc = {
  createElement(tag) { return new MockElement(tag); },
  createTextNode(text) { return { textContent: text }; }
};

console.log('Executando testes...');

// 1. Testes de texto.js
const textoTeste = "Parágrafo um com **negrito** e __sublinhado__.\n\nParágrafo dois com link <https://example.com> e <script>alert(1)</script>.";
const nos = paraNos(textoTeste, mockDoc);
if (nos.length !== 2) {
  throw new Error(`Erro em texto.js: esperados 2 parágrafos, obtidos ${nos.length}`);
}
if (semMarcacao("**negrito**") !== "negrito") {
  throw new Error("Erro em semMarcacao");
}
console.log('✔ texto.js aprovado');

// 2. Testes de simulado.js
const provaExemplo = {
  codigo: "teste-prova",
  questoes: [
    { numero: 1, resposta: "A", competencia: "C1" },
    { numero: 2, resposta: "B", competencia: "C1" },
    { numero: 3, resposta: "ANULADA", competencia: "C2" },
    { numero: 4, resposta: "C", competencia: "C2" }
  ]
};

const estado = criar(provaExemplo);
responder(estado, 1, "A"); // acerto
responder(estado, 2, "C"); // erro

const resultado = corrigir(provaExemplo, estado);
if (resultado.acertos !== 1 || resultado.erros !== 1 || resultado.brancos !== 1 || resultado.anuladas !== 1) {
  throw new Error(`Erro na correção: ${JSON.stringify(resultado)}`);
}
if (resultado.nota !== 33.3) {
  throw new Error(`Nota incorreta: ${resultado.nota}`);
}

if (formatarTempo(8000) !== "0:08") {
  throw new Error(`formatarTempo 8000ms falhou: ${formatarTempo(8000)}`);
}
if (formatarTempo(65000) !== "1:05") {
  throw new Error(`formatarTempo 65000ms falhou: ${formatarTempo(65000)}`);
}
if (formatarTempo(3723000) !== "1:02:03") {
  throw new Error(`formatarTempo 3723000ms falhou: ${formatarTempo(3723000)}`);
}

// Histórico (máximo 100)
let historico = [];
for (let i = 0; i < 105; i++) {
  historico = salvarHistorico(historico, { codigo: 'teste', acertos: i });
}
if (historico.length !== 100 || historico[0].acertos !== 104) {
  throw new Error(`salvarHistorico falhou ao limitar em 100: ${historico.length}`);
}
console.log('✔ simulado.js aprovado');

// 3. Validação de dados reais (etec-2026-1.json)
const etecPath = path.join(__dirname, 'dados', 'etec-2026-1.json');
if (fs.existsSync(etecPath)) {
  const etecData = JSON.parse(fs.readFileSync(etecPath, 'utf8'));
  if (etecData.questoes.length !== 50) {
    throw new Error(`ETEC 2026-1 deve ter 50 questões, tem ${etecData.questoes.length}`);
  }
  const idsTextos = new Set(etecData.textos.map(t => t.id));
  for (const q of etecData.questoes) {
    if (!q.resposta) {
      throw new Error(`Questão ${q.numero} sem resposta cadastrada.`);
    }
    if (q.apoio) {
      if (!idsTextos.has(q.apoio)) {
        throw new Error(`Questão ${q.numero} aponta para texto de apoio inexistente: ${q.apoio}`);
      }
    }
  }
  console.log('✔ etec-2026-1.json validado com sucesso (50 questões, gabaritos e apoios corretos)');
}

console.log('Todos os testes passaram com sucesso!');
