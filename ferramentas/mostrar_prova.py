"""Mostra as questões de uma prova em texto corrido (para escrever as explicações).

Uso: python mostrar_prova.py etec-2026-2 1 25
"""
import json
import pathlib
import sys

DADOS = pathlib.Path(__file__).resolve().parent.parent / 'dados'
codigo, de, ate = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
d = json.loads((DADOS / f'{codigo}.json').read_text(encoding='utf-8'))
textos = {t['id']: t for t in d['textos']}
mostrados = set()
for q in d['questoes']:
    if not de <= q['numero'] <= ate:
        continue
    if q['apoio'] and q['apoio'] not in mostrados:
        a = textos[q['apoio']]
        mostrados.add(q['apoio'])
        print(f"\n### TEXTO {a['id']} ({a['chamada']})\n{a['texto']}")
        if a['figuras']:
            print('  [figuras do texto:', ', '.join(f['arquivo'] for f in a['figuras']), ']')
    print(f"\n## Q{q['numero']}  resposta={q['resposta']}  {q.get('competencia') or q.get('disciplina') or ''} {'MODO IMAGEM' if q.get('modo') else ''}")
    print(q['enunciado'])
    for l, t in q['alternativas'].items():
        print(f'  ({l}) {t}')
    if q['figuras']:
        print('  [figuras:', ', '.join(f['arquivo'] for f in q['figuras']), ']')
