#!/usr/bin/env bash
# Combines the labels of the pull requests merged since the last release into one list for next-version.sh.
#
#   release-labels.sh < lines
#
# Reads one pull request per line: "#<number> <label> <label> ...". Prints every label on one line.
#
# A pull request with none of major, minor, patch or skip-release counts as a patch, the same as it does
# on its own. Without that, one skip-release pull request would hold back every unlabelled one merged
# after it: its label stays in the list until the next release, and nothing would ever outrank it.
#
# A pull request left out of a release on purpose does not hold back the ones that came with it: when
# anything in the list asks for a version, skip-release is dropped.
set -euo pipefail

all=""
while read -r pr rest || [ -n "${pr:-}" ]; do
  [ -z "${pr:-}" ] && continue
  labels=" ${rest:-} "
  case "$labels" in
    *" major "* | *" minor "* | *" patch "* | *" skip-release "*) ;;
    *) labels="$labels patch " ;;
  esac
  all="$all $labels"
done

case " $all " in
  *" major "* | *" minor "* | *" patch "*)
    kept=""
    for label in $all; do
      [ "$label" = "skip-release" ] || kept="$kept $label"
    done
    all="$kept"
    ;;
esac

# Unquoted on purpose: collapses the spacing.
# shellcheck disable=SC2086
echo $all
