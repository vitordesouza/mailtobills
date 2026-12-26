# Arquivo

Abre esta pasta no Elyx. O ficheiro de referência é [flows/system.elyx](flows/system.elyx). Segue o percurso de [flows/arquivo.elyx](flows/arquivo.elyx) e experimenta leituras em [flows/extraction.elyx](flows/extraction.elyx). Os cinco ecrãs originais medem 1440 px de largura. A direção Arquivo substitui o Carimbo apenas neste projeto novo.

- Os tokens de cor, medidas e tipografia vivem em tokens/. O laranja indica a pasta selecionada ou uma ação prioritária. Reserva o bege para as pastas, a tinta para texto e a superfície branca para o papel. Mantém a densidade do índice mensal.
- Inter serve a interface e IBM Plex Mono os identificadores. As famílias internas de alguns WOFF2 incluem o peso no nome. Public Sans, Archivo e Courier Prime pertencem ao exemplo de fatura. Mantém as licenças de Fontsource e Lucide junto dos recursos.
- As quatro fotografias, as formas vetoriais, os ícones, a marca e as texturas vieram do Arquivo em mtb.pen. O acabamento do papel e as transições nas fotografias foram exportados como imagens. As pastas usam separadores, folhas, números e legendas independentes. Os shaders do Pen não são editáveis no Elyx.
- Partilha instâncias e mantém as alternativas separadas da referência. Usa a CLI para resolver a árvore antes de editar. Para implementar, começa por elyx css. Liga meta.code ao comentário @elyx na implementação. Os caminhos partem da raiz do repositório.
- Usa apenas dados fictícios em desenhos e testes. Nunca passes o corpus privado para o canvas, comentários ou ferramentas externas. Valida no fim com elyx normalize, elyx diagnostics, elyx render e pnpm test na raiz.
