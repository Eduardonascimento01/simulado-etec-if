"""Ajuda a achar por que uma prova não foi lida: mostra as linhas que parecem início de questão.

Uso: python diagnostico.py etec "D:/Nova pasta/ETEC Provas/Prova2-2023.pdf" [paginas 3,4]
"""
import re
import sys

import pdfplumber

import tirar_questoes as t

tipo, caminho = sys.argv[1], sys.argv[2]
paginas = [int(x) for x in sys.argv[3].split(',')] if len(sys.argv) > 3 else None
with pdfplumber.open(caminho) as pdf:
    for n, pagina in enumerate(pdf.pages, start=1):
        if paginas and n not in paginas:
            continue
        itens, _ = t.ler_pagina(pagina, n, tipo)
        itens = t.limpar(itens, tipo)
        for i in itens:
            if i['tipo_item'] == 'figura':
                if paginas:
                    print(f'  pág {n} FIGURA {round(i["x0"])},{round(i["top"])} {round(i["x1"]-i["x0"])}x{round(i["bottom"]-i["top"])} n={i["n"]}')
                continue
            txt = i['texto']
            if paginas or re.match(r'^(Quest|QUEST|\d{1,2}\b|\(\s*[A-E])', txt):
                print(f'  pág {n} top {round(i["top"]):4} x {round(i["x0"]):3}-{round(i["x1"]):3} | {txt[:90]}')
