#!/bin/bash
# Sestaveni WE OS. Spoustet jako root na Debianu 13 (trixie), balicek live-build.
set -euo pipefail
cd "$(dirname "$0")"
chmod +x config/hooks/normal/*.hook.chroot

# Adresa repozitare pro aktualizace (na GitHubu se doplni sama)
echo "REPO=${GITHUB_REPOSITORY:-}" > config/includes.chroot/etc/we-update.conf

lb clean
lb config \
  --distribution trixie \
  --architectures amd64 \
  --binary-images iso-hybrid \
  --archive-areas "main contrib non-free-firmware" \
  --debian-installer none \
  --uefi-secure-boot enable \
  --iso-volume "WE_OS" \
  --bootappend-live "boot=live components quiet splash hostname=weos locales=cs_CZ.UTF-8 keyboard-layouts=cz timezone=Europe/Prague"
lb build
