#!/usr/bin/env bash
# Kept for old instructions: the taxonomy snapshot is committed now; this refetches it (needs network).
exec "${PYTHON:-python}" "$(dirname "$0")/fetch_sources.py" off
