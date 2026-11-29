"""Lê o gabarito oficial (PDF) e grava a resposta de cada questão no JSON da prova.

Uso:
    python juntar_gabarito.py etec-2026-1 "D:/Nova pasta/ETEC Gabaritos/gabarito-2026-1sem.pdf"
    python juntar_gabarito.py ifsp-2025-1-b "D:/Nova pasta/IF SP Oficial/2025-1-gabarito-B.pdf"
    python juntar_gabarito.py ifsp-2024-1-a manual "D:/.../respostas.txt"   (texto "1 A, 2 C, ..." quando o PDF não dá para ler)

ETEC: cada linha tem "001 C C1" (questão, alternativa, competência). IFSP: "1 A 11 D 21 A" ou "Língua Portuguesa 1 D".
Resposta "anulada": a questão não conta (nem acerto nem erro).
"""
import json
import pathlib
import re
import sys

import pdfplumber

PASTA = pathlib.Path(__file__).resolve().parent.parent / 'dados'

COMPETENCIAS_ETEC = {   # nomes oficiais (critérios de desempate do gabarito); se o PDF trouxer outro, vale o do PDF
    'C1': 'Interpretar diferentes tipos de textos como crônicas, poesias, charges, tabelas, gráficos, mapas, imagens e outras formas de representação',
    'C2': 'Aplicar conhecimentos desenvolvidos no ensino fundamental para a compreensão da realidade e para a resolução de problemas',
    'C3': 'Analisar criticamente argumentos apresentados nas questões',
    'C4': 'Reconhecer e relacionar diferentes formas de linguagens, abordagens e técnicas de comunicação e expressão',
    'C5': 'Raciocínio lógico e matemático',
}


def ler_pdf(caminho):
    with pdfplumber.open(caminho) as pdf:
        return '\n'.join((p.extract_text() or '') for p in pdf.pages)


def respostas_etec(texto):
    saida, nomes = {}, {}
    for m in re.finditer(r'(?<!\d)0*(\d{1,2})\s+([A-E])(?:\s*-\s*Retificada)?\s+(C\d|-)', texto):
        saida[int(m.group(1))] = {'resposta': m.group(2), 'competencia': None if m.group(3) == '-' else m.group(3)}
    criterios = texto.split('DESEMPATE')[-1].replace('\n', ' ')     # só a parte de baixo, com os nomes
    for m in re.finditer(r'\d\.\s+(C\d)\s+(.+?)(?=;|\s+\d\.\s+C\d|\.?\s*$)', criterios):
        nomes[m.group(1)] = m.group(2).strip().rstrip('.;')
    for m in re.finditer(r'(?<!\d)0*(\d{1,2})\s+Anulada', texto, re.I):
        saida[int(m.group(1))] = {'resposta': 'anulada', 'competencia': None}
    return saida, nomes


def respostas_ifsp(texto):
    saida = {}
    plano = re.sub(r'\s+', ' ', texto)
    # formato com disciplina: "Língua Portuguesa 1 D"
    for m in re.finditer(r'([A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]+(?: [A-Za-záéíóúâêôãõç]+){0,3}) (\d{1,2}) ([A-E]|Anulada)\b', plano):
        disc = m.group(1).strip()
        if disc.lower().startswith(('gabarito', 'prova', 'questão', 'edital')):
            continue
        saida[int(m.group(2))] = {'resposta': 'anulada' if m.group(3) == 'Anulada' else m.group(3), 'disciplina': disc}
    if len(saida) >= 20:
        return saida
    saida = {}
    corpo = re.split(r'GABARITO FINAL|Observação', plano, flags=re.I)
    alvo = max(corpo, key=lambda c: len(re.findall(r'\b\d{1,2} (?:[A-E]|Anulada)\b', c)))
    for m in re.finditer(r'(?<![\d/.])(\d{1,2}) ([A-E]|Anulada)\b', alvo):
        n = int(m.group(1))
        if 1 <= n <= 60 and n not in saida:
            saida[n] = {'resposta': 'anulada' if m.group(2) == 'Anulada' else m.group(2)}
    return saida


def main():
    codigo, fonte = sys.argv[1], sys.argv[2]
    arq = PASTA / f'{codigo}.json'
    dados = json.loads(arq.read_text(encoding='utf-8'))
    if fonte == 'manual':
        texto = pathlib.Path(sys.argv[3]).read_text(encoding='utf-8')
        respostas = {int(n): {'resposta': 'anulada' if r.lower().startswith('anul') else r.upper()} for n, r in re.findall(r'(\d{1,2})\s*[:=-]?\s*([A-Ea-e]|anulada)\b', texto, re.I)}
        nomes = {}
    else:
        texto = ler_pdf(fonte)
        if dados['tipo'] == 'etec':
            respostas, nomes = respostas_etec(texto)
        else:
            respostas, nomes = respostas_ifsp(texto), {}
    faltam = []
    letras = None
    for q in dados['questoes']:
        r = respostas.get(q['numero'])
        if not r:
            faltam.append(q['numero'])
            continue
        q['resposta'] = r['resposta']
        if r.get('competencia'):
            q['competencia'] = r['competencia']
        if r.get('disciplina'):
            q['disciplina'] = r['disciplina']
        if r['resposta'] != 'anulada' and r['resposta'] not in q['alternativas']:
            faltam.append(f"{q['numero']}(resposta {r['resposta']} não existe nas alternativas)")
    if dados['tipo'] == 'etec':
        dados['competencias'] = {**COMPETENCIAS_ETEC, **nomes}
    dados['gabarito'] = 'manual' if fonte == 'manual' else pathlib.Path(fonte).name
    arq.write_text(json.dumps(dados, ensure_ascii=False, indent=1), encoding='utf-8')
    anuladas = [q['numero'] for q in dados['questoes'] if q.get('resposta') == 'anulada']
    print(f'{codigo}: {len(dados["questoes"]) - len(faltam)}/{len(dados["questoes"])} com resposta; anuladas {anuladas}; sem resposta {faltam}; gabarito tinha {len(respostas)}')


if __name__ == '__main__':
    main()
