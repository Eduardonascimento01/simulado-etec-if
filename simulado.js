// simulado.js - Lógica de simulado, correção e histórico

function criar(prova, opcoes = {}) {
  return {
    codigo: prova.codigo,
    respostas: {},
    inicio: Date.now(),
    tempoAcumuladoMs: 0,
    cronometro: !!opcoes.cronometro,
    // true = mostra se acertou e a explicação logo depois de responder cada questão;
    // false = só no final, na revisão (como numa prova de verdade)
    explicarNaHora: !!opcoes.explicarNaHora
  };
}

function responder(estado, numero, letra) {
  estado.respostas[numero] = letra;
}

function marcar(estado, numero) {
  estado.marcadas = estado.marcadas || {};
  estado.marcadas[numero] = !estado.marcadas[numero];
}

function corrigir(prova, estado) {
  let acertos = 0;
  let erros = 0;
  let brancos = 0;
  let anuladas = 0;
  const total = prova.questoes.length;
  const lista = [];
  const porCompetencia = {};
  const porDisciplina = {};

  for (const q of prova.questoes) {
    const num = q.numero;
    const certa = q.resposta ? q.resposta.toUpperCase() : '';
    const sua = estado.respostas[num] ? estado.respostas[num].toUpperCase() : null;

    let situacao = 'branco';
    if (certa === 'ANULADA') {
      situacao = 'anulada';
      anuladas++;
    } else if (!sua) {
      situacao = 'branco';
      brancos++;
    } else if (sua === certa) {
      situacao = 'acerto';
      acertos++;
    } else {
      situacao = 'erro';
      erros++;
    }

    lista.push({
      numero: num,
      sua: sua,
      certa: certa,
      situacao: situacao
    });

    if (q.competencia) {
      const comp = q.competencia;
      if (!porCompetencia[comp]) {
        porCompetencia[comp] = { acertos: 0, total: 0 };
      }
      if (certa !== 'ANULADA') {
        porCompetencia[comp].total++;
        if (situacao === 'acerto') {
          porCompetencia[comp].acertos++;
        }
      }
    }

    if (q.disciplina) {
      const disc = q.disciplina;
      if (!porDisciplina[disc]) {
        porDisciplina[disc] = { acertos: 0, total: 0 };
      }
      if (certa !== 'ANULADA') {
        porDisciplina[disc].total++;
        if (situacao === 'acerto') {
          porDisciplina[disc].acertos++;
        }
      }
    }
  }

  const validas = total - anuladas;
  const nota = validas > 0 ? Math.round((acertos / validas) * 100 * 10) / 10 : 0;

  return {
    acertos,
    erros,
    brancos,
    anuladas,
    total,
    nota,
    porCompetencia,
    porDisciplina,
    lista
  };
}

function formatarTempo(ms) {
  if (!ms || ms < 0) ms = 0;
  const segundosTotais = Math.floor(ms / 1000);
  const horas = Math.floor(segundosTotais / 3600);
  const minutos = Math.floor((segundosTotais % 3600) / 60);
  const segundos = segundosTotais % 60;

  const sStr = String(segundos).padStart(2, '0');
  const mStr = String(minutos).padStart(2, '0');

  if (horas > 0) {
    return `${horas}:${mStr}:${sStr}`;
  }
  return `${minutos}:${sStr}`;
}

function salvarHistorico(historico, resultado) {
  let lista = Array.isArray(historico) ? historico : null;
  if (!lista) {
    try {
      const salvo = typeof localStorage !== 'undefined' ? localStorage.getItem('simulado:historico') : null;
      lista = salvo ? JSON.parse(salvo) : [];
    } catch (e) {
      lista = [];
    }
  }
  lista.unshift(resultado);
  if (lista.length > 100) {
    lista = lista.slice(0, 100);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('simulado:historico', JSON.stringify(lista));
    }
  } catch (e) {}
  return lista;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { criar, responder, marcar, corrigir, formatarTempo, salvarHistorico };
}
if (typeof window !== 'undefined') {
  window.Simulado = { criar, responder, marcar, corrigir, formatarTempo, salvarHistorico };
}
