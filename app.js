// app.js - Interface e lógica de navegação do Simulado ETEC e IF

(function () {
  let catalogo = null;
  let provaAtual = null;
  let provaMeta = null;
  let estadoAtual = null;
  let questaoIndex = 0;
  let timerInterval = null;
  let tempoAcumuladoMs = 0;
  let inicioSessaoMs = null;

  const container = document.getElementById('app-container');

  // Registrar Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Visibilidade da página para acumular tempo sem contar quando fechada/oculta
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (inicioSessaoMs) {
        tempoAcumuladoMs += Date.now() - inicioSessaoMs;
        inicioSessaoMs = null;
      }
    } else {
      if (estadoAtual) {
        inicioSessaoMs = Date.now();
      }
    }
  });

  // Ajudante seguro para criar elementos DOM sem innerHTML e sem style inline
  function el(tag, attrs = {}, children = []) {
    const element = document.createElement(tag);
    for (const [key, val] of Object.entries(attrs)) {
      if (key === 'className') {
        element.className = val;
      } else if (key === 'text') {
        element.textContent = val;
      } else if (key === 'estilo') {
        if (val) element.classList.add(...String(val).split(/\s+/).filter(Boolean));
      } else if (key === 'style') {
        throw new Error('Proibido usar estilo inline via el(). Use classes CSS.');
      } else if (key.startsWith('on') && typeof val === 'function') {
        element.addEventListener(key.slice(2).toLowerCase(), val);
      } else if (val === null || val === undefined || val === false || val === 'false') {
        // atributo "desligado": não grava nada (disabled="null" travava o botão Anterior para sempre)
      } else {
        element.setAttribute(key, val === true ? '' : val);
      }
    }
    if (children) {
      if (typeof children === 'string' || typeof children === 'number') {
        element.textContent = children;
      } else if (Array.isArray(children)) {
        children.forEach(child => {
          if (typeof child === 'string') {
            element.appendChild(document.createTextNode(child));
          } else if (child instanceof Node) {
            element.appendChild(child);
          }
        });
      } else if (children instanceof Node) {
        element.appendChild(children);
      }
    }
    return element;
  }

  function formatarDuracao(minutos) {
    const horas = Math.floor(minutos / 60);
    const mins = minutos % 60;
    if (horas > 0 && mins > 0) return `${horas} h ${mins} min`;
    if (horas > 0) return `${horas} h`;
    return `${mins} min`;
  }

  function plural(n, singular, pluralForm) {
    return `${n} ${n === 1 ? singular : pluralForm}`;
  }

  function abrirDialogoConfirmacao(mensagem, textoConfirmar = 'Confirmar', aoConfirmar) {
    const dialog = el('dialog');
    const conteudo = el('div', { className: 'lista-provas', estilo: 'u-1' }, [
      el('p', { estilo: 'u-2', text: mensagem }),
      el('div', { className: 'lista-provas', estilo: 'u-3' }, [
        el('button', { className: 'botao', onClick: () => dialog.close(), text: 'Voltar' }),
        el('button', {
          className: 'botao principal',
          onClick: () => {
            dialog.close();
            if (aoConfirmar) aoConfirmar();
          },
          text: textoConfirmar
        })
      ])
    ]);
    dialog.appendChild(conteudo);

    dialog.addEventListener('click', (e) => {
      const rect = dialog.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
        dialog.close();
      }
    });

    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.addEventListener('close', () => dialog.remove());
  }

  async function carregarCatalogo() {
    try {
      const res = await fetch('./dados/provas.json');
      catalogo = await res.json();
      renderHome();
    } catch (e) {
      container.innerHTML = '';
      container.appendChild(el('p', { className: 'cartao-instituicao', text: 'Erro ao carregar as provas. Verifique sua conexão.' }));
    }
  }

  function renderHome() {
    container.innerHTML = '';
    const etecProvas = catalogo.provas.filter(p => p.instituicao === 'etec');
    const ifspProvas = catalogo.provas.filter(p => p.instituicao === 'ifsp');

    let historico = [];
    try {
      const salvo = localStorage.getItem('simulado:historico');
      if (salvo) historico = JSON.parse(salvo);
    } catch (e) {}

    const topBar = el('div', { className: 'lista-provas', estilo: 'u-4' }, [
      el('button', { className: 'botao', onClick: renderHistorico, text: '📋 Meu Histórico' })
    ]);
    container.appendChild(topBar);

    const grade = el('div', { className: 'grade-instituicoes' });

    // Cartão ETEC
    const cartaoEtec = el('div', { className: 'cartao-instituicao' }, [
      el('h2', { text: 'ETEC' }),
      el('p', { text: `Vestibulinho ETEC · ${plural(etecProvas.length, 'prova disponível', 'provas disponíveis')}` })
    ]);
    const listaEtec = el('div', { className: 'lista-provas' });
    etecProvas.forEach(p => listaEtec.appendChild(criarItemProva(p, historico)));
    cartaoEtec.appendChild(listaEtec);
    grade.appendChild(cartaoEtec);

    // Cartão IF
    const cartaoIf = el('div', { className: 'cartao-instituicao' }, [
      el('h2', { text: 'IF (IFSP)' }),
      el('p', { text: `Processo Seletivo IFSP · ${plural(ifspProvas.length, 'prova disponível', 'provas disponíveis')}` })
    ]);
    const listaIf = el('div', { className: 'lista-provas' });
    ifspProvas.forEach(p => listaIf.appendChild(criarItemProva(p, historico)));
    cartaoIf.appendChild(listaIf);
    grade.appendChild(cartaoIf);

    container.appendChild(grade);
  }

  function criarItemProva(p, historico) {
    let temAndamento = false;
    try {
      temAndamento = !!localStorage.getItem(`simulado:andamento:${p.codigo}`);
    } catch (e) {}

    const tentativasProva = historico.filter(h => h.codigo === p.codigo);
    let infoMelhor = null;
    if (tentativasProva.length > 0) {
      const melhorAcertos = Math.max(...tentativasProva.map(h => h.acertos));
      infoMelhor = `Melhor: ${melhorAcertos}/${p.questoes} · ${plural(tentativasProva.length, 'tentativa', 'tentativas')}`;
    }

    // Subtítulo do cartão conforme briefing
    // Título do cartão = o semestre (é o que diferencia as provas); embaixo, menor, o tipo e o tamanho
    const periodo = (p.periodo || '').replace(/\s*\(gabarito preliminar\)/i, '');
    const subtituloTexto = p.instituicao === 'etec'
      ? `${p.questoes} questões · ${formatarDuracao(p.minutos)}`
      : `${p.titulo.replace(/^IFSP\s*/, '')} · ${p.questoes} questões · ${formatarDuracao(p.minutos)}`;

    const infoDiv = el('div', { className: 'item-prova-info' }, [
      el('h3', { text: periodo }),
      el('span', { text: subtituloTexto })
    ]);

    // Verificar se período tem gabarito preliminar
    if (p.periodo && p.periodo.toLowerCase().includes('gabarito preliminar')) {
      infoDiv.appendChild(el('div', {}, [el('span', { className: 'badge-preliminar', text: 'gabarito preliminar' })]));
    }

    if (infoMelhor) {
      infoDiv.appendChild(el('span', { className: 'best-score', text: infoMelhor }));
    }
    if (temAndamento) {
      infoDiv.appendChild(el('span', { className: 'disciplina-tag', text: '🔄 Prova em andamento' }));
    }

    const btn = el('button', {
      className: 'item-prova',
      onClick: () => abrirDetalhesProva(p)
    }, [
      infoDiv,
      el('div', { className: 'seta-card', text: '›' })
    ]);

    return btn;
  }

  function renderHistorico(filtroInstituicao = 'todos') {
    container.innerHTML = '';
    let historico = [];
    try {
      const salvo = localStorage.getItem('simulado:historico');
      if (salvo) historico = JSON.parse(salvo);
    } catch (e) {}

    const historicoFiltrado = historico.filter(h => {
      if (filtroInstituicao === 'etec') return h.codigo.startsWith('etec');
      if (filtroInstituicao === 'ifsp') return h.codigo.startsWith('ifsp');
      return true;
    });

    const topo = el('div', { className: 'cartao-instituicao' }, [
      el('div', { className: 'lista-provas', estilo: 'u-5' }, [
        el('h2', { text: `Meu Histórico (${plural(historico.length, 'tentativa', 'tentativas')})` }),
        el('button', { className: 'botao', onClick: renderHome, text: '← Início' })
      ]),
      el('div', { className: 'lista-provas', estilo: 'u-6' }, [
        el('button', { className: `botao ${filtroInstituicao === 'todos' ? 'principal' : ''}`, onClick: () => renderHistorico('todos'), text: 'Todas' }),
        el('button', { className: `botao ${filtroInstituicao === 'etec' ? 'principal' : ''}`, onClick: () => renderHistorico('etec'), text: 'ETEC' }),
        el('button', { className: `botao ${filtroInstituicao === 'ifsp' ? 'principal' : ''}`, onClick: () => renderHistorico('ifsp'), text: 'IFSP' })
      ]),
      historico.length > 0 ? el('div', { estilo: 'u-7' }, [
        el('button', {
          className: 'botao',
          estilo: 'u-8',
          onClick: () => {
            abrirDialogoConfirmacao('Deseja realmente apagar todo o seu histórico de simulados?', '🗑️ Apagar', () => {
              try { localStorage.removeItem('simulado:historico'); } catch (e) {}
              renderHistorico(filtroInstituicao);
            });
          },
          text: '🗑️ Apagar Histórico'
        })
      ]) : null
    ]);

    container.appendChild(topo);

    const listaTentativas = el('div', { className: 'lista-provas' });
    if (historicoFiltrado.length === 0) {
      listaTentativas.appendChild(el('p', { estilo: 'u-9', text: 'Nenhuma tentativa registrada ainda.' }));
    } else {
      historicoFiltrado.forEach(h => {
        const tempoMs = h.tempoMs || (h.minutos ? h.minutos * 60000 : 0);
        // pedido do Eduardo: cada tentativa mostra acertos E erros (e em branco)
        const brancos = h.brancos != null ? h.brancos : Math.max(0, (h.total - (h.anuladas || 0)) - h.acertos - (h.erros || 0));
        const itemInfo = el('div', { className: 'item-prova-info' }, [
          el('h3', { text: `${h.titulo || h.codigo}${h.periodo ? ' · ' + h.periodo.replace(/\s*\(gabarito preliminar\)/i, '') : ''}` }),
          el('span', { text: `✅ ${plural(h.acertos, 'acerto', 'acertos')} · ❌ ${plural(h.erros || 0, 'erro', 'erros')} · ${brancos} em branco · nota ${h.nota}%` }),
          el('span', { estilo: 'texto-suave', text: `${new Date(h.data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · ⏱️ ${Simulado.formatarTempo(tempoMs)}` })
        ]);
        const btnItem = el('button', {
          className: 'item-prova',
          onClick: async () => {
            const provaMetaEncontrada = catalogo.provas.find(p => p.codigo === h.codigo);
            if (provaMetaEncontrada) {
              try {
                const res = await fetch(`./dados/${provaMetaEncontrada.arquivo}`);
                provaAtual = await res.json();
                provaMeta = provaMetaEncontrada;
                tempoAcumuladoMs = tempoMs;
                renderResultado(h, true);
              } catch (e) {
                alert('Não foi possível carregar os detalhes da prova.');
              }
            }
          }
        }, [itemInfo, el('div', { className: 'seta-card', text: '›' })]);
        listaTentativas.appendChild(btnItem);
      });
    }

    container.appendChild(listaTentativas);
  }

  function abrirDetalhesProva(p) {
    container.innerHTML = '';
    let temAndamento = false;
    try {
      temAndamento = !!localStorage.getItem(`simulado:andamento:${p.codigo}`);
    } catch (e) {}

    const cartao = el('div', { className: 'cartao-instituicao' }, [
      el('button', { className: 'botao', onClick: renderHome, text: '← Voltar', estilo: 'u-10' }),
      el('h2', { text: p.titulo }),
      el('p', { text: p.periodo }),
      el('p', {}, [
        el('strong', { text: `${p.questoes} questões` }),
        el('span', { text: ` · Duração recomendada: ${formatarDuracao(p.minutos)}` })
      ]),
      el('div', { className: 'lista-provas', estilo: 'u-11' }, [
        el('input', { type: 'checkbox', id: 'check-cronometro', checked: 'true', estilo: 'u-12' }),
        el('label', { for: 'check-cronometro', estilo: 'u-13', text: 'Usar cronômetro' })
      ]),
      criarEscolhaExplicacao(),
      el('div', { className: 'lista-provas', estilo: 'u-14' }, [
        el('button', {
          className: 'botao principal',
          estilo: 'u-15',
          onClick: () => iniciarProva(p, temAndamento),
          text: temAndamento ? '🔄 Continuar Prova' : '🚀 Começar Prova'
        }),
        temAndamento ? el('button', {
          className: 'botao',
          estilo: 'u-8',
          onClick: () => {
            abrirDialogoConfirmacao('Deseja reiniciar a prova e apagar o progresso salvo?', 'Reiniciar', () => {
              try { localStorage.removeItem(`simulado:andamento:${p.codigo}`); } catch (e) {}
              iniciarProva(p, false);
            });
          },
          text: 'Reiniciar Prova'
        }) : null
      ])
    ]);

    container.appendChild(cartao);
  }

  // Escolha de QUANDO ver a explicação: "na hora" (depois de cada questão) ou "no final" (na revisão).
  // A última escolha fica guardada no aparelho, para não precisar escolher toda vez.
  function lerModoExplicacao() {
    try { return localStorage.getItem('simulado:modoExplicacao') === 'na-hora' ? 'na-hora' : 'final'; } catch (e) { return 'final'; }
  }

  function criarEscolhaExplicacao() {
    let modo = lerModoExplicacao();
    const btnNaHora = el('button', { type: 'button', className: 'botao opcao-modo', 'aria-pressed': 'false', text: '💡 Na hora, em cada questão' });
    const btnFinal = el('button', { type: 'button', className: 'botao opcao-modo', 'aria-pressed': 'false', text: '🏁 Só no final' });
    const dica = el('p', { className: 'dica-modo' });

    function atualizar() {
      btnNaHora.classList.toggle('principal', modo === 'na-hora');
      btnFinal.classList.toggle('principal', modo === 'final');
      btnNaHora.setAttribute('aria-pressed', String(modo === 'na-hora'));
      btnFinal.setAttribute('aria-pressed', String(modo === 'final'));
      dica.textContent = modo === 'na-hora'
        ? 'Ao responder, você já vê se acertou e a explicação. A resposta fica travada.'
        : 'Como na prova de verdade: você vê os acertos e as explicações depois de entregar.';
      try { localStorage.setItem('simulado:modoExplicacao', modo); } catch (e) {}
    }
    btnNaHora.addEventListener('click', () => { modo = 'na-hora'; atualizar(); });
    btnFinal.addEventListener('click', () => { modo = 'final'; atualizar(); });
    atualizar();

    return el('div', { className: 'escolha-modo' }, [
      el('strong', { text: 'Quando ver a explicação das respostas?' }),
      el('div', { className: 'escolha-modo-botoes' }, [btnNaHora, btnFinal]),
      dica
    ]);
  }

  async function iniciarProva(pMeta, continuar) {
    try {
      const res = await fetch(`./dados/${pMeta.arquivo}`);
      provaAtual = await res.json();
      provaMeta = pMeta;
    } catch (e) {
      alert('Erro ao carregar os dados da prova.');
      return;
    }

    const checkCron = document.getElementById('check-cronometro');
    const cronometroChecked = checkCron ? checkCron.checked : true;
    estadoAtual = null;

    if (continuar) {
      try {
        const salvo = localStorage.getItem(`simulado:andamento:${provaAtual.codigo}`);
        if (salvo) {
          estadoAtual = JSON.parse(salvo);
          tempoAcumuladoMs = estadoAtual.tempoAcumuladoMs || 0;
        }
      } catch (e) {}
    }

    const explicarNaHora = lerModoExplicacao() === 'na-hora';
    if (!estadoAtual) {
      estadoAtual = Simulado.criar(provaAtual, { cronometro: cronometroChecked, explicarNaHora });
      tempoAcumuladoMs = 0;
    } else {
      // ao continuar uma prova salva, vale a escolha feita agora na tela da prova
      estadoAtual.explicarNaHora = explicarNaHora;
    }

    // no modo "na hora" as explicações precisam estar carregadas antes de mostrar a questão
    if (estadoAtual.explicarNaHora) await carregarExplicacoes(provaAtual.codigo);

    questaoIndex = 0;
    inicioSessaoMs = Date.now();

    renderProva();
    iniciarCronometro();
  }

  function iniciarCronometro() {
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(() => {
      const atualMs = tempoAcumuladoMs + (inicioSessaoMs ? Date.now() - inicioSessaoMs : 0);
      const elCron = document.getElementById('cronometro-display');
      if (elCron && estadoAtual.cronometro) {
        elCron.textContent = Simulado.formatarTempo(atualMs);
      }
    }, 1000);
  }

  function salvarAndamentoLocal() {
    try {
      const sessaoAtual = inicioSessaoMs ? Date.now() - inicioSessaoMs : 0;
      estadoAtual.tempoAcumuladoMs = tempoAcumuladoMs + sessaoAtual;
      localStorage.setItem(`simulado:andamento:${provaAtual.codigo}`, JSON.stringify(estadoAtual));
    } catch (e) {}
  }

  function renderProva() {
    container.innerHTML = '';
    const q = provaAtual.questoes[questaoIndex];
    const textoApoio = q.apoio ? provaAtual.textos.find(t => t.id === q.apoio) : null;

    let primeiroUsoTexto = true;
    if (textoApoio) {
      for (let i = 0; i < questaoIndex; i++) {
        if (provaAtual.questoes[i].apoio === q.apoio) {
          primeiroUsoTexto = false;
          break;
        }
      }
    }

    const marcada = !!(estadoAtual.marcadas && estadoAtual.marcadas[q.numero]);
    const respostaAtual = estadoAtual.respostas[q.numero] || null;
    // modo "na hora": depois de responder, a questão é conferida e trava (não dá para trocar a resposta)
    const certa = (q.resposta || '').toUpperCase();
    const conferida = !!(estadoAtual.explicarNaHora && respostaAtual);
    function responderQuestao(letra) {
      if (conferida) return;
      Simulado.responder(estadoAtual, q.numero, letra);
      salvarAndamentoLocal();
      renderProva();
    }
    function classesConferencia(letra) {
      if (!conferida || certa === 'ANULADA') return '';
      if (letra === certa) return ' alt-certa';
      if (letra === respostaAtual) return ' alt-errada';
      return ' alt-apagada';
    }

    // Barra topo prova (cronômetro na mesma linha do botão Entregar)
    const topoDireita = el('div', { className: 'lista-provas', estilo: 'u-16' });
    if (estadoAtual.cronometro) {
      const sessaoAtual = inicioSessaoMs ? Date.now() - inicioSessaoMs : 0;
      const totalAtualMs = tempoAcumuladoMs + sessaoAtual;
      topoDireita.appendChild(el('span', { className: 'cronometro', id: 'cronometro-display', text: Simulado.formatarTempo(totalAtualMs) }));
    }
    topoDireita.appendChild(el('button', {
      className: 'botao principal',
      estilo: 'u-17',
      onClick: confirmarEntrega,
      text: '✅ Entregar'
    }));

    const barraTopo = el('div', { className: 'barra-topo-prova' }, [
      el('button', {
        className: 'botao',
        estilo: 'u-17',
        'aria-label': 'Sair da prova',
        onClick: () => {
          abrirDialogoConfirmacao('Deseja sair da prova? Seu progresso está salvo.', 'Sair', () => {
            clearInterval(timerInterval);
            if (inicioSessaoMs) {
              tempoAcumuladoMs += Date.now() - inicioSessaoMs;
              inicioSessaoMs = null;
            }
            salvarAndamentoLocal();
            abrirDetalhesProva(provaMeta);
          });
        },
        text: '← Sair'
      }),
      el('div', { className: 'lista-provas', estilo: 'u-16' }, [
        el('span', { estilo: 'u-18', text: `${questaoIndex + 1}/${provaAtual.questoes.length}` }),
        q.disciplina ? el('span', { className: 'disciplina-tag', text: q.disciplina }) : null
      ]),
      topoDireita
    ]);
    container.appendChild(barraTopo);

    // Ações (Mapa e Marcar) lado a lado
    const acoesDiv = el('div', { className: 'acoes-prova' }, [
      el('button', { className: 'botao', onClick: abrirMapa, text: '🗺️ Mapa' }),
      el('button', {
        className: 'botao',
        estilo: marcada ? 'botao-marcado' : '',
        onClick: () => {
          Simulado.marcar(estadoAtual, q.numero);
          salvarAndamentoLocal();
          renderProva();
        },
        text: `⭐ ${marcada ? 'Revisada' : 'Revisar depois'}`
      })
    ]);
    container.appendChild(acoesDiv);

    // Bloco de apoio
    if (textoApoio) {
      const blocoApoio = el('div', { className: 'bloco-apoio' });
      if (primeiroUsoTexto) {
        blocoApoio.appendChild(el('div', { className: 'chamada', text: textoApoio.chamada }));
        const apoioConteudo = el('div');
        const nosApoio = Texto.paraNos(textoApoio.texto, document);
        nosApoio.forEach(no => apoioConteudo.appendChild(no));
        blocoApoio.appendChild(apoioConteudo);
      } else {
        const details = el('details');
        const summary = el('summary', { text: `${textoApoio.chamada} (Ver o texto)` });
        details.appendChild(summary);
        const apoioConteudo = el('div', { estilo: 'u-19' });
        const nosApoio = Texto.paraNos(textoApoio.texto, document);
        nosApoio.forEach(no => apoioConteudo.appendChild(no));
        details.appendChild(apoioConteudo);
        blocoApoio.appendChild(details);
      }
      container.appendChild(blocoApoio);
    }

    // Questão container
    const questaoCartao = el('div', { className: 'questao-container' });

    const modoImagem = q.modo === 'imagem' || (!q.enunciado || q.enunciado.trim() === '');

    if (modoImagem) {
      questaoCartao.appendChild(el('div', { className: 'aviso-modo-imagem', text: 'Questão mostrada como no caderno original.' }));
    } else {
      const enunciadoDiv = el('div', { className: 'enunciado' });
      const nosEnunciado = Texto.paraNos(q.enunciado, document);
      nosEnunciado.forEach(no => enunciadoDiv.appendChild(no));
      questaoCartao.appendChild(enunciadoDiv);
    }

    // Figuras
    const figurasDiv = el('div');
    const listaFiguras = q.figuras || (textoApoio && questaoIndex === textoApoio.de - 1 ? textoApoio.figuras : []);
    if (listaFiguras && listaFiguras.length > 0) {
      listaFiguras.forEach(fig => {
        if (/^[a-z0-9-]+\.png$/.test(fig.arquivo)) {
          const wrapper = el('div', { className: 'figura-wrapper' });
          const img = el('img', {
            src: `./dados/figuras/${fig.arquivo}`,
            loading: 'lazy',
            alt: `Figura da questão ${q.numero}`,
            onClick: () => abrirZoomFigura(`./dados/figuras/${fig.arquivo}`, `Figura da questão ${q.numero}`)
          });
          if (fig.largura && !modoImagem) img.width = fig.largura;
          if (fig.altura && !modoImagem) img.height = fig.altura;
          wrapper.appendChild(img);
          figurasDiv.appendChild(wrapper);
        }
      });
    }
    questaoCartao.appendChild(figurasDiv);

    // Alternativas (suporta 4 ou 5 dinamicamente; se modo imagem, só botões com a letra em grade)
    const chavesAlternativas = Object.keys(q.alternativas || {});
    const alternativasDiv = el('div', { className: modoImagem ? 'alternativas-grid' : 'alternativas' });

    chavesAlternativas.forEach(letra => {
      const textoAlt = q.alternativas[letra];
      const selecionada = respostaAtual === letra;

      if (modoImagem) {
        const altBtn = el('button', {
          className: `alternativa alternativa-grid-item ${selecionada ? 'selecionada' : ''}${classesConferencia(letra)}`,
          disabled: conferida,
          onClick: () => responderQuestao(letra)
        }, [
          el('div', { className: 'alternativa-letra', text: letra })
        ]);
        alternativasDiv.appendChild(altBtn);
      } else {
        const altBtn = el('button', {
          className: `alternativa ${selecionada ? 'selecionada' : ''}${classesConferencia(letra)}`,
          disabled: conferida,
          onClick: () => responderQuestao(letra)
        }, [
          el('div', { className: 'alternativa-letra', text: letra })
        ]);

        const textoAltContainer = el('div', { estilo: 'u-20' });
        const nosAlt = Texto.paraNos(textoAlt, document);
        nosAlt.forEach(no => textoAltContainer.appendChild(no));
        altBtn.appendChild(textoAltContainer);

        alternativasDiv.appendChild(altBtn);
      }
    });

    questaoCartao.appendChild(alternativasDiv);

    // Modo "na hora": resultado da questão + explicação logo abaixo das alternativas
    if (conferida) {
      questaoCartao.appendChild(criarFeedbackNaHora(q, respostaAtual, certa));
    }

    container.appendChild(questaoCartao);

    // Navegação inferior
    const navDiv = el('div', { className: 'navegacao-questoes' }, [
      el('button', {
        className: 'botao',
        disabled: questaoIndex === 0 ? 'true' : null,
        estilo: questaoIndex === 0 ? 'botao-inativo' : '',
        onClick: () => {
          if (questaoIndex > 0) {
            questaoIndex--;
            renderProva();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        },
        text: '← Anterior'
      }),
      el('button', {
        className: 'botao principal',
        onClick: () => {
          if (questaoIndex < provaAtual.questoes.length - 1) {
            questaoIndex++;
            renderProva();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else {
            confirmarEntrega();
          }
        },
        text: questaoIndex === provaAtual.questoes.length - 1 ? 'Ver Resumo / Entregar' : 'Próxima →'
      })
    ]);
    container.appendChild(navDiv);

    // Atalhos de teclado (adaptado para o número de alternativas da questão)
    window.onkeydown = (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === 'ArrowLeft' && questaoIndex > 0) {
        questaoIndex--;
        renderProva();
      } else if (e.key === 'ArrowRight' && questaoIndex < provaAtual.questoes.length - 1) {
        questaoIndex++;
        renderProva();
      } else {
        const letrasPossiveis = Object.keys(q.alternativas);
        const numeroParaLetra = { '1': 'A', '2': 'B', '3': 'C', '4': 'D', '5': 'E' };
        const keyLower = e.key.toLowerCase();
        let letraEscolhida = null;
        if (['a', 'b', 'c', 'd', 'e'].includes(keyLower)) {
          letraEscolhida = keyLower.toUpperCase();
        } else if (numeroParaLetra[e.key]) {
          letraEscolhida = numeroParaLetra[e.key];
        }
        if (letraEscolhida && letrasPossiveis.includes(letraEscolhida)) {
          responderQuestao(letraEscolhida);
        }
      }
    };
  }

  function criarFeedbackNaHora(q, sua, certa) {
    let situacao = 'erro';
    let titulo = `❌ Errou. A resposta certa é a ${certa}.`;
    if (certa === 'ANULADA') { situacao = 'anulada'; titulo = '⚪ Esta questão foi anulada (não conta ponto).'; }
    else if (sua === certa) { situacao = 'acerto'; titulo = '✅ Acertou!'; }

    const caixa = el('div', { className: `feedback-na-hora feedback-${situacao}` }, [
      el('strong', { className: 'feedback-titulo', text: titulo })
    ]);

    const exp = explicacoes && explicacoes[String(q.numero)];
    if (exp && certa !== 'ANULADA') {
      const explic = el('div', { className: 'explicacao' }, [el('strong', { text: '💡 Por que é a ' + certa + '?' })]);
      Texto.paraNos(exp, document).forEach(n => explic.appendChild(n));
      caixa.appendChild(explic);
    }
    caixa.appendChild(el('a', {
      className: 'botao botao-video',
      href: linkVideo(q.numero),
      target: '_blank',
      rel: 'noopener noreferrer',
      text: '▶️ Ver resolução em vídeo'
    }));
    return caixa;
  }

  function abrirMapa() {
    const dialog = el('dialog');
    const topo = el('div', { className: 'lista-provas', estilo: 'u-21' }, [
      el('h3', { estilo: 'u-22', text: 'Mapa da Prova' }),
      el('button', { className: 'botao', estilo: 'u-23', onClick: () => dialog.close(), text: '✕' })
    ]);
    dialog.appendChild(topo);
    dialog.appendChild(el('p', { estilo: 'u-24', text: estadoAtual.explicarNaHora
      ? 'Verde = acertou · Vermelho = errou · Estrela = marcada · Cinza = em branco'
      : 'Azul = respondida · Estrela = marcada · Cinza = em branco' }));

    const grade = el('div', { estilo: 'u-25' });
    provaAtual.questoes.forEach((que, idx) => {
      const resp = estadoAtual.respostas[que.numero];
      const marc = estadoAtual.marcadas && estadoAtual.marcadas[que.numero];
      let corNaHora = '';
      if (estadoAtual.explicarNaHora && resp) {
        const certaQ = (que.resposta || '').toUpperCase();
        if (certaQ !== 'ANULADA') corNaHora = resp.toUpperCase() === certaQ ? ' mapa-acerto' : ' mapa-erro';
      }
      const b = el('button', {
        className: 'botao',
        estilo: `mapa-celula${resp ? ' mapa-respondida' : ''}${corNaHora}${marc ? ' mapa-marcada' : ''}${idx === questaoIndex ? ' mapa-atual' : ''}`,
        text: que.numero,
        onClick: () => {
          questaoIndex = idx;
          dialog.close();
          renderProva();
        }
      });
      grade.appendChild(b);
    });
    dialog.appendChild(grade);

    dialog.addEventListener('click', (e) => {
      const rect = dialog.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
        dialog.close();
      }
    });

    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.addEventListener('close', () => dialog.remove());
  }

  function abrirZoomFigura(src, altText) {
    const dialog = el('dialog');
    const topo = el('div', { estilo: 'u-26' }, [
      el('button', { className: 'botao', estilo: 'u-23', onClick: () => dialog.close(), text: '✕' })
    ]);
    dialog.appendChild(topo);
    const imgZoom = el('img', { src: src, alt: altText, estilo: 'u-27' });
    const wrapZoom = el('div', { estilo: 'u-28' }, [imgZoom]);
    dialog.appendChild(wrapZoom);

    dialog.addEventListener('click', (e) => {
      const rect = dialog.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
        dialog.close();
      }
    });

    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.addEventListener('close', () => dialog.remove());
  }

  function confirmarEntrega() {
    let brancos = 0;
    provaAtual.questoes.forEach(q => {
      if (!estadoAtual.respostas[q.numero] && q.resposta.toUpperCase() !== 'ANULADA') {
        brancos++;
      }
    });

    const mensagem = brancos > 0
      ? `Você deixou ${plural(brancos, 'questão em branco', 'questões em branco')}. Deseja entregar a prova mesmo assim?`
      : 'Deseja entregar a prova agora?';

    abrirDialogoConfirmacao(mensagem, '✅ Entregar', finalizarProva);
  }

  function finalizarProva() {
    if (timerInterval) clearInterval(timerInterval);
    window.onkeydown = null;

    try {
      localStorage.removeItem(`simulado:andamento:${provaAtual.codigo}`);
    } catch (e) {}

    const sessaoAtual = inicioSessaoMs ? Date.now() - inicioSessaoMs : 0;
    const tempoTotalMs = tempoAcumuladoMs + sessaoAtual;
    if (inicioSessaoMs) {
      tempoAcumuladoMs = tempoTotalMs;
      inicioSessaoMs = null;
    }

    const resultado = Simulado.corrigir(provaAtual, estadoAtual);
    resultado.codigo = provaAtual.codigo;
    resultado.titulo = provaMeta.titulo;
    resultado.periodo = provaMeta.periodo;
    resultado.data = Date.now();
    resultado.tempoMs = tempoTotalMs;
    resultado.minutos = Math.max(1, Math.round(tempoTotalMs / 60000));

    let historico = [];
    try {
      const salvo = localStorage.getItem('simulado:historico');
      if (salvo) historico = JSON.parse(salvo);
    } catch (e) {}
    historico = Simulado.salvarHistorico(historico, resultado);

    renderResultado(resultado, false);
  }

  function renderResultado(res, veioDoHistorico) {
    container.innerHTML = '';
    const validas = res.total - res.anuladas;
    const tempoMs = res.tempoMs || (res.minutos ? res.minutos * 60000 : 0);

    const topoNav = el('div', { estilo: 'u-29' }, [
      el('button', { className: 'botao', onClick: () => veioDoHistorico ? renderHistorico() : renderHome(), text: `← ${veioDoHistorico ? 'Voltar ao Histórico' : 'Início'}` })
    ]);
    container.appendChild(topoNav);

    // Cartão de Pontuação
    const cartaoScore = el('div', { className: 'cartao-instituicao', estilo: 'u-28' }, [
      el('h2', { estilo: 'u-30', text: '🎉 Resultado da Prova' }),
      el('div', { className: 'score-grande', text: `${res.acertos}` }),
      el('div', { className: 'score-sub', text: `de ${validas} acertos (${res.nota}%)` }),
      el('p', { estilo: 'u-31', text: `⏱️ Tempo: ${Simulado.formatarTempo(tempoMs)} · ${plural(res.erros, 'erro', 'erros')} · ${plural(res.brancos, 'questão em branco', 'questões em branco')} · ${plural(res.anuladas, 'anulada', 'anuladas')}` })
    ]);
    container.appendChild(cartaoScore);

    // Competências (ETEC) em ordem C1..C5 com NOME oficial e layout ajustado
    if (res.porCompetencia && Object.keys(res.porCompetencia).length > 0) {
      const competenciasOrdem = ['C1', 'C2', 'C3', 'C4', 'C5'];
      const compMap = provaAtual.competencias || {};
      const cardComp = el('div', { className: 'cartao-instituicao' }, [
        el('h3', { text: 'Desempenho por Competência (ETEC)' })
      ]);
      const listaComp = el('div', { className: 'lista-provas', estilo: 'u-32' });

      competenciasOrdem.forEach(cKey => {
        const dados = res.porCompetencia[cKey];
        if (dados) {
          const nomeComp = compMap[cKey] || '';
          const pct = Math.round((dados.acertos / (dados.total || 1)) * 100);

          const topoLinha = el('div', { estilo: 'u-33' }, [
            el('div', {}, [
              el('strong', { estilo: 'u-34', text: cKey }),
              el('span', { estilo: 'u-35', text: nomeComp })
            ]),
            el('span', { estilo: 'u-36', text: `${dados.acertos}/${dados.total} · ${pct}%` })
          ]);

          const barraFundo = el('div', { className: 'barra-progresso-fundo' });
          const barraFill = el('div', { className: 'barra-progresso-fill' });
          barraFill.style.width = pct + '%';
          barraFundo.appendChild(barraFill);

          const itemComp = el('div', { className: 'barra-progresso-container' }, [
            topoLinha,
            barraFundo
          ]);
          listaComp.appendChild(itemComp);
        }
      });
      cardComp.appendChild(listaComp);
      container.appendChild(cardComp);
    }

    // Disciplinas (IFSP)
    if (res.porDisciplina && Object.keys(res.porDisciplina).length > 0) {
      const cardDisc = el('div', { className: 'cartao-instituicao' }, [
        el('h3', { text: 'Desempenho por Matéria (IFSP)' })
      ]);
      const listaDisc = el('div', { className: 'lista-provas', estilo: 'u-32' });
      Object.entries(res.porDisciplina).forEach(([disc, dados]) => {
        const pct = Math.round((dados.acertos / (dados.total || 1)) * 100);

        const topoLinha = el('div', { estilo: 'u-33' }, [
          el('strong', { text: disc }),
          el('span', { estilo: 'u-36', text: `${dados.acertos}/${dados.total} · ${pct}%` })
        ]);

        const barraFundo = el('div', { className: 'barra-progresso-fundo' });
        const barraFill = el('div', { className: 'barra-progresso-fill' });
        barraFill.style.width = pct + '%';
        barraFundo.appendChild(barraFill);

        const itemDisc = el('div', { className: 'barra-progresso-container' }, [
          topoLinha,
          barraFundo
        ]);
        listaDisc.appendChild(itemDisc);
      });
      cardDisc.appendChild(listaDisc);
      container.appendChild(cardDisc);
    }

    // Botões de Ação
    const acoesRes = el('div', { className: 'lista-provas', estilo: 'u-14' }, [
      el('button', { className: 'botao principal', estilo: 'u-15', onClick: () => renderRevisao(res, 'erros', veioDoHistorico), text: '🔍 Revisar Erros e Brancos' }),
      el('button', { className: 'botao', estilo: 'u-15', onClick: () => renderRevisao(res, 'todas', veioDoHistorico), text: '📋 Revisar Todas' })
    ]);
    container.appendChild(acoesRes);

    if (!veioDoHistorico) {
      const acoesExtra = el('div', { className: 'lista-provas', estilo: 'u-14' }, [
        el('button', { className: 'botao', estilo: 'u-15', onClick: () => iniciarProva(provaMeta, false), text: '🔄 Fazer de Novo' }),
        el('button', { className: 'botao', estilo: 'u-15', onClick: renderHome, text: '🏠 Outra Prova' })
      ]);
      container.appendChild(acoesExtra);
    }

    // Rodapé com link formatado
    const instituicaoNome = provaMeta.instituicao === 'etec' ? 'site oficial do Vestibulinho ETEC' : 'site oficial do IFSP';
    const rodape = el('div', { estilo: 'u-37' }, [
      el('span', { text: 'Fonte: ' }),
      el('a', { href: provaMeta.fonte, target: '_blank', rel: 'noopener noreferrer', className: 'link-fonte', text: instituicaoNome }),
      el('br'),
      el('span', { text: 'Provas e gabaritos oficiais, usados só para estudo.' })
    ]);
    container.appendChild(rodape);
  }

  async function renderRevisao(res, tipo, veioDoHistorico) {
    await carregarExplicacoes(provaAtual.codigo);
    container.innerHTML = '';
    window.scrollTo(0, 0);
    const questoesFiltradas = res.lista.filter(item => {
      if (tipo === 'erros') return item.situacao === 'erro' || item.situacao === 'branco';
      return true;
    });

    const topoRev = el('div', { className: 'lista-provas', estilo: 'u-5' }, [
      el('h2', { text: `Revisão (${tipo === 'erros' ? 'Erros e Brancos' : 'Todas'})` }),
      el('button', { className: 'botao', onClick: () => renderResultado(res, veioDoHistorico), text: '← Voltar ao Resumo' })
    ]);
    container.appendChild(topoRev);

    const listaRev = el('div', { className: 'lista-provas' });
    questoesFiltradas.forEach(item => {
      const q = provaAtual.questoes.find(qe => qe.numero === item.numero);
      
      let badgeCor = 'var(--suave)';
      let badgeTexto = 'Em branco';
      if (item.situacao === 'acerto') { badgeCor = 'var(--ok)'; badgeTexto = 'Acertou'; }
      else if (item.situacao === 'erro') { badgeCor = 'var(--erro)'; badgeTexto = 'Errou'; }
      else if (item.situacao === 'anulada') { badgeCor = 'var(--suave)'; badgeTexto = 'Anulada (não conta)'; }

      const cartaoQ = el('div', { className: 'cartao-instituicao' }, [
        el('div', { className: 'lista-provas', estilo: 'u-5' }, [
          el('strong', { text: `Questão ${q.numero}` }),
          el('span', { estilo: `selo selo-${item.situacao}`, text: badgeTexto })
        ])
      ]);

      const modoImagem = q.modo === 'imagem' || (!q.enunciado || q.enunciado.trim() === '');
      if (modoImagem) {
        cartaoQ.appendChild(el('div', { className: 'aviso-modo-imagem', text: 'Questão mostrada como no caderno original.' }));
      } else {
        const enunDiv = el('div', { className: 'enunciado' });
        const nos = Texto.paraNos(q.enunciado, document);
        nos.forEach(n => enunDiv.appendChild(n));
        cartaoQ.appendChild(enunDiv);
      }

      // Figuras na revisão se houver
      const textoApoio = q.apoio ? provaAtual.textos.find(t => t.id === q.apoio) : null;
      const listaFiguras = q.figuras || (textoApoio && q.numero === textoApoio.de ? textoApoio.figuras : []);
      if (listaFiguras && listaFiguras.length > 0) {
        listaFiguras.forEach(fig => {
          if (/^[a-z0-9-]+\.png$/.test(fig.arquivo)) {
            const wrapper = el('div', { className: 'figura-wrapper' });
            const img = el('img', {
              src: `./dados/figuras/${fig.arquivo}`,
              loading: 'lazy',
              alt: `Figura da questão ${q.numero}`
            });
            if (fig.largura && !modoImagem) img.width = fig.largura;
            if (fig.altura && !modoImagem) img.height = fig.altura;
            wrapper.appendChild(img);
            cartaoQ.appendChild(wrapper);
          }
        });
      }

      // texto de apoio (fechado), para entender a questão de novo
      if (textoApoio && textoApoio.texto) {
        const det = el('details', { className: 'apoio-revisao' }, [el('summary', { text: '📄 Ver o texto da questão' })]);
        Texto.paraNos(textoApoio.texto, document).forEach(n => det.appendChild(n));
        cartaoQ.insertBefore(det, cartaoQ.children[1] || null);
      }

      // alternativas: a sua em vermelho (se errou), a certa em verde
      const listaAlt = el('div', { className: 'revisao-alternativas' });
      Object.keys(q.alternativas).sort().forEach(letra => {
        const classes = ['revisao-alt'];
        if (letra === item.certa) classes.push('revisao-certa');
        else if (letra === item.sua) classes.push('revisao-errada');
        const linha = el('div', { className: classes.join(' ') }, [el('span', { className: 'revisao-letra', text: letra })]);
        const textoAlt = el('div', { className: 'revisao-texto' });
        Texto.paraNos(q.alternativas[letra] || '', document).forEach(n => textoAlt.appendChild(n));
        linha.appendChild(textoAlt);
        if (letra === item.certa) linha.appendChild(el('span', { className: 'revisao-marca', text: '✓ certa' }));
        else if (letra === item.sua) linha.appendChild(el('span', { className: 'revisao-marca', text: 'sua' }));
        listaAlt.appendChild(linha);
      });
      cartaoQ.appendChild(listaAlt);

      cartaoQ.appendChild(el('div', { estilo: 'u-38' }, [
        el('span', { text: 'Sua resposta: ' }),
        el('strong', { text: item.sua || 'Nenhuma' }),
        el('span', { text: ` | Resposta certa: ` }),
        el('strong', { text: item.certa === 'anulada' ? 'anulada' : item.certa })
      ]));

      // explicação escrita (se já existir para esta prova) e resolução em vídeo
      const exp = explicacoes && explicacoes[String(q.numero)];
      if (exp) {
        const caixa = el('div', { className: 'explicacao' }, [el('strong', { text: '💡 Por que é a ' + item.certa + '?' })]);
        Texto.paraNos(exp, document).forEach(n => caixa.appendChild(n));
        cartaoQ.appendChild(caixa);
      }
      cartaoQ.appendChild(el('a', {
        className: 'botao botao-video',
        href: linkVideo(q.numero),
        target: '_blank',
        rel: 'noopener noreferrer',
        text: '▶️ Ver resolução em vídeo'
      }));

      listaRev.appendChild(cartaoQ);
    });

    container.appendChild(listaRev);
  }

  // busca no YouTube pela resolução daquela questão (professores e cursinhos resolvem essas provas)
  function linkVideo(numero) {
    const meta = provaMeta || {};
    const periodo = (meta.periodo || '').replace(/\s*\(gabarito preliminar\)/i, '');
    const nome = meta.instituicao === 'etec' ? 'Vestibulinho ETEC' : `IFSP processo seletivo ${(meta.titulo || '').replace(/^IFSP\s*/, '')}`;
    const busca = `${nome} ${periodo} questão ${numero} resolução`;
    return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(busca);
  }

  // explicações escritas ficam num arquivo separado por prova (dados/explicacoes/<codigo>.json);
  // se ainda não existir para a prova, a revisão funciona só com o vídeo
  let explicacoes = null;
  let explicacoesDe = null;
  async function carregarExplicacoes(codigo) {
    if (explicacoesDe === codigo) return;
    explicacoesDe = codigo;
    explicacoes = null;
    if (!/^[a-z0-9-]+$/.test(codigo)) return;
    try {
      const r = await fetch(`./dados/explicacoes/${codigo}.json`);
      if (r.ok) explicacoes = await r.json();
    } catch (e) {}
  }

  carregarCatalogo();
})();
