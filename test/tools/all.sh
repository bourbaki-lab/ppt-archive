#!/bin/zsh
# Round-trip a list of decks in three processes (or PARTS). usage: all.sh <out folder> <list file>
cd "${0:h}/../.."
out=$1; list=("${(@f)$(<$2)}"); mkdir -p $out; rm -f $out/log*.txt(N)
parts=${PARTS:-3}
for ((i = 0; i < parts; i++)); do
  part=(); for ((n = i + 1; n <= $#list; n += parts)); do part+=($list[n]); done
  TABS=4 bun test/tools/roundtrip.ts $out $part > $out/log$i.txt 2>&1 &
done
wait
sort -n $out/log*.txt
