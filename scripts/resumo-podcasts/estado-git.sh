#!/bin/sh
# Lê e grava o estado do Resumo Podcasts num branch próprio, sem tocar na árvore de trabalho.
#   estado-git.sh ler ARQUIVO      copia o estado para ARQUIVO (na estreia, cria vazio)
#   estado-git.sh gravar ARQUIVO   publica ARQUIVO como novo estado
# Um terceiro argumento opcional (ex.: br) separa o estado de cada edição.
set -eu
BRANCH=claude/estado-resumo-podcasts${3:+-$3}
acao=${1:-}
arquivo=${2:-}
[ -n "$arquivo" ] || { echo "uso: estado-git.sh ler|gravar ARQUIVO" >&2; exit 1; }

# ls-remote sai com 2 quando o branch não existe; qualquer outro erro é falha de verdade.
codigo=0
git ls-remote --exit-code origin "refs/heads/$BRANCH" >/dev/null || codigo=$?
case $codigo in
  0) git fetch -q origin "refs/heads/$BRANCH"; pai=$(git rev-parse FETCH_HEAD) ;;
  2) pai= ;;
  *) echo "ERRO: não consegui consultar o branch de estado" >&2; exit 1 ;;
esac

case $acao in
  ler)
    if [ -z "$pai" ]; then : > "$arquivo"; echo "ESTREIA: ainda não há estado"; exit 0; fi
    git show "$pai:estado.json" > "$arquivo"
    echo "estado lido"
    ;;
  gravar)
    blob=$(git hash-object -w "$arquivo")
    arvore=$(printf '100644 blob %s\testado.json\n' "$blob" | git mktree)
    commit=$(git -c user.name=resumo-podcasts -c user.email=resumo-podcasts@users.noreply.github.com \
      commit-tree "$arvore" ${pai:+-p "$pai"} -m "chore(resumo-podcasts): estado da rodada")
    git push -q origin "$commit:refs/heads/$BRANCH"
    echo "estado gravado"
    ;;
  *) echo "uso: estado-git.sh ler|gravar ARQUIVO" >&2; exit 1 ;;
esac
