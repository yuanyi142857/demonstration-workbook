#!/bin/zsh
# Double-click in Finder to start the Demonstration workbook.
cd "$(dirname "$0")" && exec python3 demonstration_workbook.py "$@"
