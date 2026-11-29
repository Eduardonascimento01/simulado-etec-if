"""Tira as questões de uma prova em PDF (ETEC ou IFSP) e grava um JSON.

Uso (com o Python do venv do extrair-texto, que já tem o pdfplumber):
    python tirar_questoes.py etec "D:/Nova pasta/ETEC Provas/prova1-2026.pdf" etec-2026-1
    python tirar_questoes.py ifsp "D:/Nova pasta/IF SP Provas/prova1-2025.pdf" ifsp-2025-1

Saída: ../dados/<codigo>.json e as figuras em ../dados/figuras/<codigo>-...png

Marcação do texto (o site transforma em HTML com segurança, sempre por textContent):
    **negrito**   __sublinhado__   parágrafos separados por linha em branco
O gabarito entra depois (juntar_gabarito.py), porque vem em outro PDF.
"""
import json
import pathlib
import re
import sys

import pdfplumber

PASTA = pathlib.Path(__file__).resolve().parent.parent / 'dados'
FIGURAS = PASTA / 'figuras'

# cabeçalho e rodapé que se repetem em toda página
LIXO = [
    re.compile(r'^\d+\s+VESTIBULINHO\b.*$', re.I),
    re.compile(r'^VESTIBULINHO\b.*\d+$', re.I),
    re.compile(r'^Instituto Federal de Educa', re.I),
    re.compile(r'^Rascunho$', re.I),
]
CABECALHO_IFSP = re.compile(r'^PROCESSO SELETIVO PARA', re.I)
APOIO = re.compile(r'^(Leia|Observe|Analise|Considere|Examine|As|Os)\b.{0,220}?\bquest(?:ão|ões)\s+(?:de\s+)?0?(\d{1,2})(?:\s*(?:a|e|até)\s*0?(\d{1,2}))?', re.I)
FIM = re.compile(r'^(FOLHA DE RESPOSTAS|Folha de Respostas Intermedi|GABARITO DO CANDIDATO|ANOTE SEU GABARITO)', re.I)
ALT = re.compile(r'^(?:\(\s*([A-Ea-e])\s*\)|([a-e])\))\s*(.*)$')   # "( A )" ou "a)"


# ---------------------------------------------------------------- leitura da página

def negrito(fonte):
    return bool(re.search(r'bold|black|heavy|semibold|demi', fonte or '', re.I))


def tracos_finos(pagina):
    """Linhas horizontais bem finas: servem de sublinhado (não são figura)."""
    saida = []
    for o in list(pagina.lines) + list(pagina.rects):
        altura = abs(o['bottom'] - o['top'])
        if altura <= 1.6 and (o['x1'] - o['x0']) > 4:
            saida.append(o)
    return saida


INDICE = dict(zip('0123456789+-()', '₀₁₂₃₄₅₆₇₈₉₊₋₍₎'))
EXPOENTE = dict(zip('0123456789+-()n', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁽⁾ⁿ'))


def achar_vao(linhas, meio):
    """Acha o vão entre as colunas (nem sempre fica no meio exato da página).
    Procura, entre 35% e 65% da largura, o x que menos linhas atravessam. Se quase todas atravessam, é 1 coluna só."""
    if not linhas:
        return None
    largura = meio * 2
    melhor, menor = None, None
    for x in range(int(largura * 0.35), int(largura * 0.65)):
        cruzam = sum(1 for l in linhas if any(w['x0'] - 1 < x < w['x1'] + 1 for w in l['palavras']))
        if menor is None or cruzam < menor or (cruzam == menor and abs(x - meio) < abs(melhor - meio)):
            melhor, menor = x, cruzam
    if menor > len(linhas) * 0.6:
        return None
    return melhor


RODAPE = re.compile(r'VESTIBULINHO|Vestibulinho\s+\d|Instituto Federal de Educa|PROCESSO SELETIVO IFSP|Processo seletivo para ingresso|TCPDF|Powerd by', re.I)


def tirar_rodape(palavras, altura_pagina):
    """Tira o rodapé ("VESTIBULINHO 1º semestre | 2023 •", "Instituto Federal...") pela posição:
    palavras na faixa de baixo da página cuja linha tem cara de rodapé. Sobra o resto da linha (ex: um link que dividia a altura)."""
    faixa = [w for w in palavras if w['top'] > altura_pagina * 0.72]
    tirar = set()
    linhas = {}
    for w in faixa:
        linhas.setdefault(round(w['top'] / 3), []).append(w)
    for ws in linhas.values():
        ws.sort(key=lambda w: w['x0'])
        texto = ' '.join(w['text'] for w in ws)
        if not RODAPE.search(texto):
            continue
        # só as palavras do pedaço de rodapé: da palavra que casa até o "•"/número da página, no mesmo bloco horizontal
        # (pode haver mais de um pedaço na mesma linha)
        i = 0
        while i < len(ws):
            if not (RODAPE.search(ws[i]['text']) or RODAPE.search(' '.join(x['text'] for x in ws[i:i + 3]))):
                i += 1
                continue
            inicio, j = i, i
            while j + 1 < len(ws) and ws[j + 1]['x0'] - ws[j]['x1'] < 25:
                j += 1
            # número da página logo antes do rodapé ("24 VESTIBULINHO")
            if inicio > 0 and re.fullmatch(r'\d{1,2}', ws[inicio - 1]['text']) and ws[inicio]['x0'] - ws[inicio - 1]['x1'] < 25:
                inicio -= 1
            tirar.update(id(w) for w in ws[inicio:j + 1])
            i = j + 1
    return [w for w in palavras if id(w) not in tirar]


def palavras_em_linhas(palavras, sublinhados, meio=None):
    """Agrupa palavras na mesma altura em linhas; marca negrito e sublinhado."""
    # letra pequena (índice do O₂, expoente do m²) entra depois, na linha que ela encosta
    # (o tamanho vem da altura da palavra: o "size" do PDF varia um tiquinho de letra para letra)
    altura = lambda w: w['bottom'] - w['top']
    alturas = sorted(altura(w) for w in palavras) or [10]
    normal = alturas[len(alturas) // 2]
    grandes, coladas = [], set()
    candidatas = [w for w in palavras if altura(w) < normal * 0.8 and len(w['text']) <= 4]
    for w in candidatas:
        cw = (w['top'] + w['bottom']) / 2
        viz = [g for g in palavras if g is not w and altura(g) >= normal * 0.8 and abs(g['x1'] - w['x0']) < 2.5
               and w['bottom'] > g['top'] - 2 and w['top'] < g['bottom'] + 2]
        if not viz:
            continue
        g = viz[0]
        cg = (g['top'] + g['bottom']) / 2
        if abs(cw - cg) < 1:                     # mesma altura: é só letra miúda, não índice
            continue
        mapa = INDICE if cw > cg else EXPOENTE
        g['text'] = g['text'] + ''.join(mapa.get(c, c) for c in w['text'])
        g['x1'] = max(g['x1'], w['x1'])
        coladas.add(id(w))
    grandes = sorted((w for w in palavras if id(w) not in coladas), key=lambda w: (round(w['top']), w['x0']))
    linhas = []
    for w in grandes:
        if linhas and abs(linhas[-1]['top'] - w['top']) < 3:
            linhas[-1]['palavras'].append(w)
        else:
            linhas.append({'top': w['top'], 'palavras': [w]})
    if meio is not None:
        meio = achar_vao(linhas, meio)
    if meio is not None:
        # duas colunas: se há um vão largo (> 12 pt) no lugar do vão, a linha vira duas (esquerda e direita)
        separadas = []
        for l in linhas:
            ws = sorted(l['palavras'], key=lambda w: w['x0'])
            esq = [w for w in ws if w['x1'] <= meio + 2]
            dir_ = [w for w in ws if w['x0'] >= meio - 2]
            if esq and dir_ and len(esq) + len(dir_) == len(ws) and dir_[0]['x0'] - esq[-1]['x1'] > 12:
                separadas += [{'top': l['top'], 'palavras': esq}, {'top': l['top'], 'palavras': dir_}]
            else:
                separadas.append(l)
        linhas = separadas
    saida = []
    for l in linhas:
        ws = sorted(l['palavras'], key=lambda w: w['x0'])
        partes = []
        for w in ws:
            sub = any(t['x0'] - 2 <= w['x0'] and w['x1'] <= t['x1'] + 2 and 0 <= t['top'] - w['bottom'] <= 3.5 for t in sublinhados)
            partes.append({'t': w['text'], 'b': negrito(w.get('fontname')), 'u': sub})
        saida.append({'top': l['top'], 'bottom': max(w['bottom'] for w in ws), 'x0': ws[0]['x0'], 'x1': ws[-1]['x1'], 'partes': partes,
                      'texto': ' '.join(p['t'] for p in partes)})
    return saida, meio


def marcar(partes):
    """Lista de palavras -> texto com **negrito** e __sublinhado__ (juntando palavras vizinhas iguais)."""
    out, i = [], 0
    while i < len(partes):
        b, u = partes[i]['b'], partes[i]['u']
        j = i
        while j + 1 < len(partes) and partes[j + 1]['b'] == b and partes[j + 1]['u'] == u:
            j += 1
        trecho = ' '.join(p['t'] for p in partes[i:j + 1])
        if u:
            trecho = '__' + trecho + '__'
        if b:
            trecho = '**' + trecho + '**'
        out.append(trecho)
        i = j + 1
    return ' '.join(out)


def objetos_graficos(pagina, finos):
    ids = {id(t) for t in finos}
    objs = []
    for o in list(pagina.images) + list(pagina.rects) + list(pagina.curves) + list(pagina.lines):
        if id(o) in ids:
            continue
        w, h = o['x1'] - o['x0'], o['bottom'] - o['top']
        if w < 3 and h < 3:
            continue
        if w > pagina.width * 0.95 and h > pagina.height * 0.9:     # moldura da página
            continue
        objs.append({'x0': o['x0'], 'x1': o['x1'], 'top': o['top'], 'bottom': o['bottom'], 'img': o.get('object_type') == 'image'})
    return objs


def agrupar(objs, folga=14):
    """Junta objetos que se encostam (uma figura é feita de muitos traços)."""
    grupos = []
    for o in sorted(objs, key=lambda o: o['top']):
        for g in grupos:
            if o['x0'] < g['x1'] + folga and o['x1'] > g['x0'] - folga and o['top'] < g['bottom'] + folga and o['bottom'] > g['top'] - folga:
                g['x0'], g['x1'] = min(g['x0'], o['x0']), max(g['x1'], o['x1'])
                g['top'], g['bottom'] = min(g['top'], o['top']), max(g['bottom'], o['bottom'])
                g['n'] += 1
                g['img'] = g['img'] or o['img']
                break
        else:
            grupos.append(dict(o, n=1))
    # junta de novo até estabilizar (grupos que cresceram e passaram a se tocar)
    mudou = True
    while mudou:
        mudou = False
        for a in grupos:
            for b in grupos:
                if a is not b and a['x0'] < b['x1'] + folga and a['x1'] > b['x0'] - folga and a['top'] < b['bottom'] + folga and a['bottom'] > b['top'] - folga:
                    a['x0'], a['x1'] = min(a['x0'], b['x0']), max(a['x1'], b['x1'])
                    a['top'], a['bottom'] = min(a['top'], b['top']), max(a['bottom'], b['bottom'])
                    a['n'] += b['n']
                    a['img'] = a['img'] or b['img']
                    grupos.remove(b)
                    mudou = True
                    break
            if mudou:
                break
    return grupos


def dentro(linha, caixa):
    cy = (linha['top'] + linha['bottom']) / 2
    cx = (linha['x0'] + linha['x1']) / 2
    return caixa['top'] - 1 <= cy <= caixa['bottom'] + 1 and caixa['x0'] - 1 <= cx <= caixa['x1'] + 1


def ler_pagina(pagina, n, tipo):
    """Devolve a sequência de itens da página na ordem de leitura: linhas de texto e figuras."""
    pagina = pagina.dedupe_chars()                         # tira a letra dobrada do negrito ("VVeessttii")
    finos = tracos_finos(pagina)
    palavras = pagina.extract_words(extra_attrs=['fontname'], keep_blank_chars=False, use_text_flow=False)
    palavras = [w for w in palavras if w['x1'] > 0 and w['x0'] < pagina.width and w['bottom'] > 0 and w['top'] < pagina.height]   # fora da folha: invisível
    palavras = tirar_rodape(palavras, pagina.height)
    linhas, vao = palavras_em_linhas(palavras, finos, pagina.width / 2)
    # figuras
    figuras = []
    objs = objetos_graficos(pagina, finos)
    # fotos e desenhos agrupados separados: a moldura do título "Questão 14" não pode grudar na foto ao lado
    grupos = agrupar([o for o in objs if o['img']], folga=4) + agrupar([o for o in objs if not o['img']])
    for g in grupos:
        w, h = g['x1'] - g['x0'], g['bottom'] - g['top']
        if w < 30 or h < 20:
            continue
        if g['bottom'] < 45 or g['top'] > pagina.height - 40 or g['top'] < 0:   # enfeite do cabeçalho/rodapé ou fora da folha
            continue
        # faixa baixinha no topo ou no pé da página (logo "Etec 5", barra do cabeçalho): enfeite, não figura
        if h < 60 and (g['bottom'] < pagina.height * 0.09 or g['top'] > pagina.height * 0.83):
            continue
        if h < 60 and w > pagina.width * 0.6:                    # faixa larga e baixa: título "Questão 09" desenhado
            continue
        if not g['img'] and g['n'] <= 4:                         # caixa/moldura (título "Questão 01", quadro em volta de texto)
            continue
        texto_dentro = sum(len(l['texto']) for l in linhas if dentro(l, g))
        if g['img'] and texto_dentro > 120:                      # imagem de fundo com texto por cima: o texto é que vale
            continue
        grande = (w * h) > pagina.width * pagina.height * 0.35
        if not g['img'] and texto_dentro > 250 and (g['n'] < 15 or grande):  # quadros enfeitados em volta de texto (tabela pequena com muitos traços fica)
            continue
        figuras.append(g)
    # tira das linhas o texto que fica dentro das figuras (rótulos de gráfico já aparecem na imagem)
    protegida = re.compile(r'^(Quest[ãa]o\s+\d{1,2}|\(\s*[A-Ea-e]\s*\)|0?\d{1,2}$|Leia)')
    linhas = [l for l in linhas if protegida.match(l['texto']) or not any(dentro(l, f) for f in figuras)]
    itens = [dict(l, tipo_item='linha', pagina=n, vao=vao) for l in linhas] + [dict(f, tipo_item='figura', pagina=n, vao=vao) for f in figuras]

    # Pode ter duas colunas (IFSP sempre; ETEC em algumas provas). Linhas que atravessam o meio
    # dividem a página em faixas; dentro de cada faixa, lê a coluna da esquerda e depois a da direita.
    meio = vao if vao is not None else pagina.width / 2
    if vao is None:
        return sorted(itens, key=lambda i: i["top"]), pagina
    largo = [i for i in itens if i['x0'] < meio - 15 and i['x1'] > meio + 15]
    cortes = sorted({round(i['top']) for i in largo})
    def faixa(i):
        # número grande de questão fica um pouco acima da 1ª linha dela: conta como da faixa de baixo
        folga = 14 if i.get('tipo_item') == 'linha' and re.match(r'^0?\d{1,2}$', i.get('texto', '')) else 0.5
        return sum(1 for c in cortes if c <= i['top'] + folga)
    def ordem(i):
        larga = i['x0'] < meio - 15 and i['x1'] > meio + 15
        col = 0 if larga else (0 if (i['x0'] + i['x1']) / 2 < meio else 1)
        return (faixa(i), 0 if larga else 1, col, i['top'])
    return sorted(itens, key=ordem), pagina


# ---------------------------------------------------------------- montagem

def limpar(itens, tipo):
    saida = []
    for i in itens:
        if i['tipo_item'] == 'linha':
            t = i['texto'].strip()
            if any(p.match(t) for p in LIXO):
                continue
            if tipo == 'ifsp' and CABECALHO_IFSP.match(t):
                continue
            if tipo == 'etec' and re.match(r'^\d{1,2}$', t):  # número da página
                continue
            # "| 15 Leia a letra..." ou "| 9 9": traço e número de página grudados no começo da linha
            m = re.match(r'^\|\s*(\d{1,2}(\s+|$))*', t) or re.match(r'^\d{1,2}\s+(?=Leia|Observe|Analise|Considere|Examine)', t)
            if m and m.group(0):
                tira = len(m.group(0).split())
                i = dict(i, partes=i['partes'][tira:])
                i['texto'] = ' '.join(p['t'] for p in i['partes'])
                if not i['partes']:
                    continue
        saida.append(i)
    return saida


def numero_questao(item, tipo):
    if item['tipo_item'] != 'linha':
        return None
    t = item['texto']
    if tipo == 'etec':
        # na ETEC o título "Questão NN" é inconfundível: vale como a próxima questão mesmo com número
        # estragado no PDF (ex: "Questão 0206" no lugar de 26)
        return 'proxima' if re.match(r'^Quest[ãa]o\s+\d{1,4}\s*$', t, re.I) else None
    m = re.match(r'^(?:quest[ãaÃ]o\s+)?0?(\d{1,2})$', t, re.I)   # "02" ou "QUESTÃO 02" (prova de 2026)
    return int(m.group(1)) if m else None


def paragrafos(linhas):
    """Linhas -> texto marcado em parágrafos (quebra quando a linha anterior termina curta com pontuação)."""
    if not linhas:
        return ''
    direita = max(l['x1'] for l in linhas)
    blocos, atual = [], ''
    for k, l in enumerate(linhas):
        trecho = marcar(l['partes'])
        if atual.endswith('-') and trecho[:1].islower():
            atual = atual[:-1] + trecho
        elif atual:
            atual += ' ' + trecho
        else:
            atual = trecho
        curta = l['x1'] < direita - 40
        if curta and re.search(r'[.:!?”"»)]\**_*$', l['texto']):
            blocos.append(atual)
            atual = ''
    if atual:
        blocos.append(atual)
    limpo = [re.sub(r'\s+', ' ', b).strip() for b in blocos]
    # parágrafo que é só o número da página ("**3**") não é conteúdo
    limpo = [b for b in limpo if not re.fullmatch(r'\**\d{1,2}( \d{1,2})?\**', b)]
    # emenda marcações vizinhas: "**a** **b**" -> "**a b**"
    limpo = [re.sub(r'\*\* \*\*', ' ', re.sub(r'__ __', ' ', b)) for b in limpo]
    # cabeçalho da folha de respostas grudado no fim da última questão (depois da emenda, que junta os negritos)
    limpo = [re.sub(r'\s*(\**Realização:\**\s*)?\**\s*Vestibulinho\s+\d\S*\s+(SEM/|semestre).*$', '', b, flags=re.I) for b in limpo]
    limpo = [re.sub(r'\s*\**Realização:\**\s*$', '', b) for b in limpo]
    limpo = [b for b in limpo if b.strip('* ')]
    # espaço sobrando antes de pontuação depois de índice/expoente: "O₂ ," -> "O₂,"
    limpo = [re.sub(r'([₀-₉⁰-⁹]) ([,.;:)])', r'\1\2', b) for b in limpo]
    # sobra de fim de página: "| **3**" (traço + número da página) ou "|" solto no fim
    limpo = [re.sub(r'\s*\|\s*(\*\*[\d ]{1,6}\*\*|[\d ]{1,6})?\s*$', '', b) for b in limpo]
    # número de página grudado no fim de frase: "...tecnológico. **9**"
    limpo = [re.sub(r'([.!?”")])\s*\*\*\d{1,2}( \d{1,2})?\*\*\s*$', r'\1', b) for b in limpo]
    return '\n\n'.join(b for b in limpo if b)


AJUSTES_ARQ = pathlib.Path(__file__).resolve().parent / 'ajustes.json'
AJUSTES = json.loads(AJUSTES_ARQ.read_text(encoding='utf-8')) if AJUSTES_ARQ.exists() else {}   # {"codigo": {"16": "imagem"}}


def questao_quebrada(alternativas, letras):
    if ''.join(sorted(alternativas)) != letras:
        return True
    for t in alternativas.values():
        if re.search(r'\(\s*[A-Ea-e]\s*\)', t):                 # outra letra "( B )" grudou dentro da alternativa
            return True
        if len(t) > 700:
            return True
    return False


def questao_em_imagem(q, codigo, paginas_pdf, letras):
    """Recorta a área da questão em cada página/coluna (do título até o fim) e devolve no lugar do texto."""
    grupos = {}
    for it in q['_itens']:
        vao = it.get('vao')
        if vao is None or (it['x0'] < vao - 10 and it['x1'] > vao + 10):
            col = 'F'
        else:
            col = 'L' if (it['x0'] + it['x1']) / 2 < vao else 'R'
        grupos.setdefault((it['pagina'], col), []).append(it)
    # se na mesma página as "colunas" se sobrepõem na altura, é uma página de 1 coluna só: junta tudo num recorte inteiro
    for pag in {p for p, _ in grupos}:
        partes = {c: grupos[(pag, c)] for c in 'LRF' if (pag, c) in grupos}
        if 'L' in partes and 'R' in partes:
            faixa = lambda its: (min(i['top'] for i in its), max(i['bottom'] for i in its))
            (a0, a1), (b0, b1) = faixa(partes['L']), faixa(partes['R'])
            if a0 < b1 and b0 < a1:
                juntos = sum(partes.values(), [])
                for c in partes:
                    del grupos[(pag, c)]
                grupos[(pag, 'F')] = juntos
    # rodapé da página ("4 Cursos técnicos ... Edital nº ...") que grudou na questão não vira recorte
    rodape = re.compile(r'(Edital n|Processo seletivo para ingresso|Instituto Federal de Educa|Cursos t[ée]cnicos)', re.I)
    for chave in [k for k in grupos if k[1] == 'F']:
        if all(rodape.search(i.get('texto') or '') for i in grupos[chave]):
            del grupos[chave]

    # ordem de leitura: na mesma página, faixa inteira de cima, depois coluna esquerda, direita e faixa de baixo
    def ordem(kv):
        (pag, col), its = kv
        topo = min(i['top'] for i in its)
        colunas = [min(i['top'] for i in g) for (p, c), g in grupos.items() if p == pag and c != 'F']
        if col == 'F':
            return (pag, 0 if not colunas or topo < min(colunas) else 3, topo)
        return (pag, 1 if col == 'L' else 2, topo)

    imagens = []
    for (pag, col), its in sorted(grupos.items(), key=ordem):
        pagina = paginas_pdf[pag]
        vao = its[0].get('vao') or pagina.width / 2
        x0 = 20 if col in 'LF' else vao - 4
        x1 = pagina.width - 20 if col in 'RF' else vao + 4
        topo = max(0, min(i['top'] for i in its) - 6)
        base = min(pagina.height, max(i['bottom'] for i in its) + 6)
        nome = f"{codigo}-q{q['numero']:02d}-inteira-{pag:02d}{col.lower()}.png"
        pagina.crop((x0, topo, x1, base)).to_image(resolution=160).save(FIGURAS / nome)
        imagens.append({'arquivo': nome, 'largura': round(x1 - x0), 'altura': round(base - topo)})
    return {'modo': 'imagem', 'enunciado': '', 'figuras': imagens, 'alternativas': {l: '' for l in letras}}


def montar(itens, tipo, codigo, paginas_pdf):
    letras = 'ABCDE' if tipo == 'etec' else 'ABCD'
    questoes, apoios = [], []
    esperado, atual, apoio_atual = 1, None, None
    FIGURAS.mkdir(parents=True, exist_ok=True)

    def salvar_figura(f, dono):
        pagina = paginas_pdf[f['pagina']]
        caixa = (max(0, f['x0'] - 4), max(0, f['top'] - 4), min(pagina.width, f['x1'] + 4), min(pagina.height, f['bottom'] + 4))
        nome = f"{codigo}-{dono}-{f['pagina']:02d}-{int(f['top']):04d}.png"
        pagina.crop(caixa).to_image(resolution=150).save(FIGURAS / nome)
        return {'arquivo': nome, 'largura': round(caixa[2] - caixa[0]), 'altura': round(caixa[3] - caixa[1])}

    pular = 0
    pendentes = []
    for k, item in enumerate(itens):
        if pular:                                    # linha que já entrou na chamada do texto de apoio
            pular -= 1
            if apoio_atual is not None:
                apoio_atual['chamada'] += ' ' + item['texto']
            continue
        if questoes and item['tipo_item'] == 'linha' and FIM.match(item['texto']):
            break                                    # acabaram as questões (folha de respostas, rascunho final)
        n = numero_questao(item, tipo)
        if n == esperado or n == 'proxima':
            atual = {'numero': esperado, '_linhas_enun': [], '_alts': {}, '_letra': None, 'figuras': [], 'apoio': None, 'paginas': {item['pagina']}, '_itens': [item]}
            if apoio_atual and apoio_atual['de'] <= esperado <= apoio_atual['ate']:
                atual['apoio'] = apoio_atual['id']
            for f in pendentes:                     # figuras que ficaram "no meio do caminho" entre duas questões
                atual['figuras'].append(salvar_figura(f, f"q{esperado:02d}"))
                atual['paginas'].add(f['pagina'])
            pendentes = []
            questoes.append(atual)
            esperado += 1
            continue
        if item['tipo_item'] == 'linha':
            m_apoio = APOIO.match(item['texto'])
            junta = 0
            if not m_apoio and re.match(r'^(Leia|Observe|Analise|Considere|Examine)\b', item['texto']):
                # a chamada pode ocupar 2 ou 3 linhas ("...e responda às questões 34 e 35.")
                seguintes = []
                for x in itens[k + 1:k + 3]:
                    if x['tipo_item'] != 'linha' or numero_questao(x, tipo) is not None or ALT.match(x['texto']):
                        break                        # nunca engolir título de questão, alternativa ou figura
                    seguintes.append(x)
                for n_juntar in (1, 2):
                    texto_junto = ' '.join([item['texto']] + [x['texto'] for x in seguintes[:n_juntar]])
                    m_apoio = APOIO.match(texto_junto)
                    if m_apoio:
                        junta = n_juntar
                        break
            if m_apoio and (atual is None or atual['_letra'] in ('D', 'E')):
                de = int(m_apoio.group(2)); ate = int(m_apoio.group(3) or de)
                apoio_atual = {'id': f'texto-{de:02d}', 'de': de, 'ate': ate, 'chamada': item['texto'], '_linhas': [], 'figuras': []}
                apoios.append(apoio_atual)
                atual = None                         # o que vem agora é do texto de apoio
                pular = junta
                continue
        if atual is None:
            if apoio_atual is not None:
                if item['tipo_item'] == 'linha':
                    apoio_atual['_linhas'].append(item)
                else:
                    apoio_atual['figuras'].append(salvar_figura(item, apoio_atual['id']))
            continue
        if item['tipo_item'] == 'figura' and atual['_letra'] == ('E' if tipo == 'etec' else 'Z'):
            # figura depois da última alternativa: é da próxima questão (ex: cartaz das questões 26 a 28)
            pendentes.append(item)
            continue
        atual['paginas'].add(item['pagina'])
        atual['_itens'].append(item)
        if item['tipo_item'] == 'figura':
            atual['figuras'].append(salvar_figura(item, f"q{atual['numero']:02d}"))
            continue
        m = ALT.match(item['texto'])
        letra_m = (m.group(1) or m.group(2)).upper() if m else None
        if m and letra_m in 'ABCDE' and (atual['_letra'] is None or letra_m > atual['_letra']):
            letra = letra_m
            atual['_letra'] = letra
            primeira = dict(item, partes=item['partes'][:])
            # tira o "(A)" do começo
            resto = ALT.match(item['texto']).group(3)
            while primeira['partes'] and not resto.startswith(primeira['partes'][0]['t']) and len(primeira['partes']) > 1:
                primeira['partes'].pop(0)
            if primeira['partes'] and re.match(r'^\(?\s*[A-Ea-e]?\s*\)$', primeira['partes'][0]['t']):
                primeira['partes'].pop(0)
            atual['_alts'][letra] = [primeira]
        elif atual['_letra'] is None:
            atual['_linhas_enun'].append(item)
        else:
            atual['_alts'][atual['_letra']].append(item)

    forcar = AJUSTES.get(codigo, {})
    # quantas alternativas a prova tem: a maioria das questões decide (IFSP antigo 4; ETEC e IFSP 2027, 5)
    contagem = sorted(len(q['_alts']) for q in questoes) or [4]
    letras = 'ABCDE'[:max(4, contagem[len(contagem) // 2])]
    saida_q = []
    for q in questoes:
        alternativas = {}
        for letra, ls in q['_alts'].items():
            texto = paragrafos(ls).replace('\n\n', ' ')
            alternativas[letra] = texto
        saida = {'numero': q['numero'], 'apoio': q['apoio'], 'enunciado': paragrafos(q['_linhas_enun']),
                 'alternativas': alternativas, 'figuras': q['figuras'], 'paginas': sorted(q['paginas']), 'resposta': None}
        # plano B: questão que não virou texto direito (frações, fórmulas, alternativas faltando) vai como imagem inteira
        regra = forcar.get(str(q['numero']), '')
        if regra.startswith('recorte:'):
            # recorte manual "recorte:pag,x0,topo,x1,base;pag,..." (em pontos do PDF), para páginas difíceis
            imagens = []
            for k, ret in enumerate(regra[len('recorte:'):].split(';')):
                pag, x0, topo, x1, base = (float(v) for v in ret.split(','))
                pagina = paginas_pdf[int(pag)]
                nome = f"{codigo}-q{q['numero']:02d}-inteira-{int(pag):02d}m{k}.png"
                pagina.crop((x0, topo, x1, base)).to_image(resolution=160).save(FIGURAS / nome)
                imagens.append({'arquivo': nome, 'largura': round(x1 - x0), 'altura': round(base - topo)})
            saida.update({'modo': 'imagem', 'enunciado': '', 'figuras': imagens, 'alternativas': {l: '' for l in letras}})
        elif regra.startswith('extra:'):
            # figura extra recortada à mão (ex: texto de apoio que ficou numa imagem), a questão continua em texto
            pag, x0, topo, x1, base = (float(v) for v in regra[len('extra:'):].split(','))
            pagina = paginas_pdf[int(pag)]
            nome = f"{codigo}-q{q['numero']:02d}-extra-{int(pag):02d}.png"
            pagina.crop((x0, topo, x1, base)).to_image(resolution=160).save(FIGURAS / nome)
            saida['figuras'] = [{'arquivo': nome, 'largura': round(x1 - x0), 'altura': round(base - topo)}] + saida['figuras']
        elif regra == 'imagem' or questao_quebrada(alternativas, letras):
            saida.update(questao_em_imagem(q, codigo, paginas_pdf, letras))
        saida_q.append(saida)
    # ajuste "figuras-da-28": a questão usa as mesmas figuras de outra (gráfico que vale para duas questões)
    for s in saida_q:
        regra = forcar.get(str(s['numero']), '')
        if regra.startswith('figuras-da-'):
            outra = next((x for x in saida_q if x['numero'] == int(regra.split('-')[-1])), None)
            if outra:
                s['figuras'] = outra['figuras'] + s['figuras']
    saida_a = [{'id': a['id'], 'de': a['de'], 'ate': a['ate'], 'chamada': a['chamada'], 'texto': paragrafos(a['_linhas']), 'figuras': a['figuras']} for a in apoios]
    return saida_q, saida_a


def avisos(questoes, apoios, tipo):
    letras = 'ABCDE' if tipo == 'etec' else 'ABCD'
    saida = []
    total = 50 if tipo == 'etec' else 30
    if len(questoes) != total:
        saida.append(f'achei {len(questoes)} questões (esperava {total})')
    for q in questoes:
        if ''.join(sorted(q['alternativas'])) != letras:
            saida.append(f"q{q['numero']}: alternativas {''.join(sorted(q['alternativas']))}")
        if not q['enunciado'] and not q['figuras']:
            saida.append(f"q{q['numero']}: sem enunciado")
        fala_de = re.search(r'\b(no texto|do texto|o texto|na figura|no gráfico|na tabela|na imagem|no quadrinho|na tirinha|na charge|ilustra)', q['enunciado'], re.I)
        if fala_de and not q['apoio'] and not q['figuras'] and len(q['enunciado']) < 250:
            saida.append(f"q{q['numero']}: cita '{fala_de.group(1)}' mas não tem texto nem figura")
        for letra, t in q['alternativas'].items():
            if len(t) > 400:
                saida.append(f"q{q['numero']}{letra}: alternativa muito longa ({len(t)})")
    return saida


def main():
    tipo, caminho, codigo = sys.argv[1], sys.argv[2], sys.argv[3]
    PASTA.mkdir(parents=True, exist_ok=True)
    with pdfplumber.open(caminho) as pdf:
        itens, paginas = [], {}
        for n, pagina in enumerate(pdf.pages, start=1):
            seq, pag = ler_pagina(pagina, n, tipo)
            paginas[n] = pag
            itens += seq
        itens = limpar(itens, tipo)
        questoes, apoios = montar(itens, tipo, codigo, paginas)
    dados = {'codigo': codigo, 'tipo': tipo, 'arquivo': pathlib.Path(caminho).name, 'textos': apoios, 'questoes': questoes}
    (PASTA / f'{codigo}.json').write_text(json.dumps(dados, ensure_ascii=False, indent=1), encoding='utf-8')
    figs = sum(len(q['figuras']) for q in questoes) + sum(len(a['figuras']) for a in apoios)
    print(f'{codigo}: {len(questoes)} questões, {len(apoios)} textos de apoio, {figs} figuras')
    for a in avisos(questoes, apoios, tipo):
        print('   AVISO', a)


if __name__ == '__main__':
    main()
