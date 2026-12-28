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
  --iso-application "WE OS" \
  --iso-publisher "Jakub Fríbl" \
  --bootappend-live "boot=live components quiet splash hostname=weos locales=cs_CZ.UTF-8 keyboard-layouts=cz timezone=Europe/Prague"
# Boot menu z USB bez loga a nazvu Debianu
rm -rf config/bootloaders
cp -a /usr/share/live/build/bootloaders config/bootloaders
find config/bootloaders -type f \( -name '*.cfg' -o -name '*.svg' -o -name '*.svg.in' -o -name '*.txt' \) \
  -exec sed -i 's/Debian GNU\/Linux/WE OS/g; s/Debian/WE OS/g' {} +
find config/bootloaders -type f -name 'splash*.svg*' | while read -r f; do
  printf '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#0b1d33"/><text x="320" y="90" font-size="48" fill="#41c4ba" text-anchor="middle" font-family="sans-serif">WE OS</text></svg>\n' > "$f"
done
find config/bootloaders -type f -name 'splash*.png' -exec cp config/includes.chroot/usr/share/backgrounds/we/we.png {} \;

command -v msgfmt >/dev/null || apt-get install -y gettext
for f in po/*.po; do
  l=$(basename "$f" .po); d=config/includes.chroot/usr/share/locale/$l/LC_MESSAGES
  mkdir -p "$d" && msgfmt "$f" -o "$d/we-os.mo"
done

lb build
