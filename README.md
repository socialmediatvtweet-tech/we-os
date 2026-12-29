# WE OS™ 1.0

© 2026 Jakub Fríbl

Linux postaveny na Debianu 13: GNOME s vlastnim vzhledem ve stylu prohlizece, vlastni barvy a tapeta.
Jen pro 64bit PC (Intel/AMD).

## Jak vyrobit ISO

**A) Pres GitHub (nic neinstalujes):** vytvor repozitar, nahraj obsah teto slozky
(vcetne skryte slozky `.github`), otevri Actions > Build WE OS > Run workflow.
Hotove ISO stahnes z vysledku behu.

**B) Na vlastnim Linuxu s Dockerem:**

    docker run --privileged -v "$PWD:/src" debian:trixie bash -c 'apt-get update && apt-get install -y live-build && cp -r /src /build && cd /build && bash build.sh && cp *.iso /src/'

## Vyzkouseni a instalace
1. ISO nejdriv spust ve VirtualBoxu nebo GNOME Boxes.
2. Na USB ho nahraj pres balenaEtcher nebo Ventoy.
3. Live uzivatel: `user`, heslo: `live`.
4. Instalace: program "Install Debian" (Calamares), mej pripojeny internet.
   Zaskrtni **sifrovani disku**. Instalace na cely disk smaze data, predem zalohuj.

## Aplikace
| Odkud | Jak | Poznamka |
|---|---|---|
| Linux | obchod Software (Debian + Flathub) | nejlepsi podpora |
| Windows | dvojklik na .exe nebo .msi | bezi pres Wine na pozadi; ne vse funguje |
| Android | dvojklik na .apk | Android se po instalaci systemu sam stahne (chce internet); s NVIDIA byva problem |
| Jine distribuce | `distrobox create -i fedora:latest` | |
| BSD / Unix | virtualni stroj v Boxes (FreeBSD, OpenBSD) | |
| Windows naplno | virtualni stroj v Boxes | potrebuje licenci |
| macOS | **nativne nejde** | projekt Darling je experimentalni a neni zahrnut; Apple dovoluje macOS virtualizovat jen na svem hardwaru |

## Zabezpeceni
Firewall ufw, AppArmor, automaticke bezpecnostni aktualizace, zamceny root,
zamykani obrazovky po 5 minutach, zprisnene nastaveni jadra, sandbox Flatpak,
volitelne sifrovani disku, Secure Boot pres podepsany zavadec Debianu.
Programy pro Windows spustene pres Wine maji pristup k tvym souborum:
nespoustej neznama .exe.

## Dualboot (vedle Windows nebo jineho Linuxu)
1. Zalohuj data.
2. Ve Windows: uloz si obnovovaci klic BitLockeru a BitLocker pozastav,
   vypni "Rychle spusteni" a pak pocitac uplne vypni.
3. Nabootuj z USB, spust "Install Debian" a zvol **Instalovat vedle**.
   Posuvnikem urci, kolik mista dostane WE OS (aspon 40 GB).
4. Po restartu se zobrazi nabidka se systemy. Kdyz tam druhy chybi,
   spust ve WE OS `sudo update-grub`.

Pokud volba "Instalovat vedle" chybi, zmensi nejdriv oddil ve Windows
(Sprava disku) a instaluj do volneho mista. Na Macu s cipem Apple to nejde.

## Linuxove balicky (dvojklik)
- `.deb`: nainstaluje se primo (chce heslo).
- `.rpm`: nainstaluje se do kontejneru Fedora a program pribude v nabidce.
  Poprve se stahuje Fedora, chce to internet.
- `.AppImage`: rovnou se spusti.
- Arch a dalsi: `distrobox create -i <obraz>` a instalace uvnitr.

Balicek z neznameho zdroje muze poskodit system nebo cist tva data.
Kontejner neni ochrana: vidi tvou domovskou slozku.

## Aktualizace bez noveho ISO
Uprav soubory ve svem repozitari na GitHubu a ve WE OS spust **Aktualizovat WE OS**.
- novy program: pridej radek do `config/package-lists/we.list.chroot`
- nastaveni a soubory: `config/includes.chroot/`
- vlastni prikazy: soubor `update.sh` v korenu repozitare (spousti se jako root,
  pri kazde aktualizaci, takze musi jit spustit opakovane)

Smazani radku nebo souboru z repozitare ho z pocitace neodstrani.
Repozitar musi byt verejny. Kdo ovladne tvuj GitHub ucet, ovladne i pocitac:
zapni si dvoufazove prihlaseni.

## Vzhled prohlizece
- Nahore karty, pod nimi sipky a adresni radek. Vpravo hodiny, Wi-Fi a baterie.
- **Plocha** je prvni karta. **+** otevre vsechny aplikace. Windows klavesa: prehled karet.
- Sipky prepinaji na predchozi a dalsi kartu.
- Do radku napis nazev aplikace, adresu nebo hledany vyraz. Esc psani ukonci.
- **◫** da dve naposledy pouzite karty vedle sebe, **❐** udela plovouci okno.

Google Chrome se stahne sam po instalaci systemu; prihlasis se v nem ke Googlu.
Do te doby (a v live rezimu) se weby otviraji ve Firefoxu.

## Zkratky
Ctrl+Tab dalsi karta, Ctrl+Shift+Tab predchozi, Super+W zavrit, Super+K adresni radek.
Ctrl+Tab plati pro karty systemu, v aplikacich uz ho nepouzijes.

## Jazyky a preklady
V live rezimu z USB se jazyk vybira v boot menu (Language / Jazyk).
Po instalaci: jazyk se vybira v instalatoru nebo v Nastaveni > System > Region a jazyk.
Preklady WE OS: 70 jazyku + anglictina (seznam ve slozce `po/`). Texty jsou ve slozce `po/` (vzor `we-os.pot`). Novy jazyk: zkopiruj vzor
jako `po/xx.po` (xx = kod jazyka) a dopln radky `msgstr`. Bez prekladu se ukaze anglictina.
Slozku `po/` lze pripojit na Weblate (hosted.weblate.org, pro open source
projekty byva zdarma po schvaleni).

## Plocha
Ikony, soubory a widgety presouvas mysi. Pravym tlacitkem na plochu pridas
aplikaci nebo widget (hodiny, kalendar, poznamka), pravym na polozku ji odeberes.

## Karty a plovouci okna
Kartu presunes tazenim. Vytazenim dolu (nebo tlacitkem u adresy) z ni udelas plovouci
okno. Sedou listu okna pretahni zpet nahoru mezi karty, nebo klikni na sipku.
