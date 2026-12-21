#!/bin/zsh
# Run with Wing closed on a dedicated macOS desktop. Each argument is a
# Wing.app bundle. The script opens and quits each one in turn.
set -eu
set -o pipefail
(( $# )) || { print -u2 'Usage: zsh scripts/measure-memory.zsh path/to/Wing.app ...'; exit 1; }

helpers() {
  ps -axo pid=,comm= | awk '/\/com.apple.WebKit\.(GPU|Networking|WebContent)$/ {print $1}'
}

print 'bundle core_MiB gpu_MiB networking_MiB webcontent_MiB total_MiB'
for bundle in "$@"; do
  if pgrep -f '/Wing.app/Contents/MacOS/app$' >/dev/null; then
    print -u2 'Wing already running; leaving it alone.'
    exit 1
  fi
  before=($(helpers))
  open -g "$bundle"
  # Fixed sampling point after launch; no interaction with the workspace.
  sleep 6
  core=$(pgrep -f '/Wing.app/Contents/MacOS/app$')
  [[ $(ps -p "$core" -o comm=) == "${bundle:A}/Contents/MacOS/app" ]]
  after=($(helpers))
  created=(${after:|before})
  (( $#created == 3 )) || { print -u2 'Ambiguous WebKit processes; discard this sample.'; exit 1; }
  pids=($core)
  for kind in GPU Networking WebContent; do
    pid=$(ps -p "${(j:,:)created}" -o pid=,comm= | awk -v kind="$kind" '$0 ~ ("WebKit\\." kind "$") {print $1}')
    [[ $pid == <-> ]]
    pids+=($pid)
  done
  [[ $(osascript -e "tell application \"System Events\" to tell (first application process whose unix id is $core) to get name of windows") == Wing ]]
  for pid in $pids; do
    vmmap -summary "$pid" | awk '/^Physical footprint:/ {print $3}'
  done | awk -v bundle="$bundle" '
    /^[0-9.]+[KM]$/ {n++; m=$1+0; if ($1~/K$/) m/=1024; total+=m; values=values sprintf(" %.2f",m)}
    END {if(n!=4) exit 1; printf "%s%s %.2f\n", bundle,values,total}'
  osascript -e "tell application \"System Events\" to tell (first application process whose unix id is $core) to click menu item \"Quit Wing\" of menu 1 of menu bar item 2 of menu bar 1" >/dev/null
  sleep 1
  for pid in $pids; do
    if kill -0 "$pid" 2>/dev/null; then
      print -u2 "Process $pid survived quit; discard this sample."
      exit 1
    fi
  done
done
