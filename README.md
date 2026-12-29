# Televize

Aplikace pro počítač s Windows 10/11, která na televizi připojenou přes HDMI pustí **opravdový Google TV 13** i s Obchodem Play. Běží vedle Windows, takže počítač můžeš dál používat, a ovládá se mobilem.

K tomu má vlastní přehled služeb (YouTube, Netflix, iVysílání…), které se otevírají v Microsoft Edge. Hodí se na ty, které v Google TV na počítači nejdou.

## Instalace

1. Na GitHubu otevři záložku **Actions**, klikni na poslední běh se zelenou fajfkou a dole stáhni **Televize-Instalace**.
2. Rozbal zip a spusť `Televize-Instalace.exe`. Windows ukáže modré okno, protože aplikace není podepsaná (certifikát se platí). Klikni na **Další informace** a **Přesto spustit**.
3. Až se Windows zeptá na bránu firewall, povol **privátní sítě**. Bez toho se mobil nepřipojí.
4. Na televizi se objeví nabídka Google TV. Potvrď ji klávesou Enter a nech ho stáhnout (1,3 GB).
5. Naskenuj mobilem QR kód na televizi. Stránku si ulož na plochu mobilu a máš ovladač. Kód najdeš i pravým tlačítkem na ikoně u hodin → **Připojit mobil**.
6. V Google TV se přihlas ke Google účtu a stáhni si aplikace z Obchodu Play.

## Google TV

- Je to oficiální emulátor od Googlu. Aplikace ho stáhne přímo od Googlu, v instalátoru není. Google ho vydává pro vývojáře a jeho [licence](https://developer.android.com/studio/terms) ho povoluje jen k vývoji aplikací, ne k běžnému sledování.
- Potřebuje 14 GB místa na disku, aspoň 8 GB paměti (z toho si vezme 2 až 4 GB) a zapnutou virtualizaci. Když virtualizace chybí, aplikace ji nabídne zapnout.
- Placené služby v něm kvůli ochraně videa nemusí jít nebo hrají v horší kvalitě. Ty si pusť z přehledu aplikací, kde běží v Edge.
- Psaní z mobilu do Google TV neumí háčky a čárky, takže z „kůň“ bude „kun“. Vyhledávání to nevadí.
- Na přehled aplikací se dostaneš v mobilu: Aplikace → Přehled aplikací. Co se ukáže jako první, změníš v **Nastavení → Po zapnutí ukázat**.
- Odstraníš ho pravým tlačítkem na ikoně u hodin → **Odstranit Google TV z počítače**. Udělej to před odinstalováním aplikace, jinak na disku zůstane.

## Vlastní ISO s Android TV

Místo emulátoru od Googlu jde pustit vlastní ISO typu Android‑x86. Vyzkoušené je `Nexus-Player-16-GTV.iso` (Android 16).

- Pravým tlačítkem na ikonu u hodin → **Použít vlastní ISO s Android TV**. Běží v programu QEMU, který aplikace nabídne nainstalovat.
- Paměť: Android dostane 3 GB, na počítači s méně než 8 GB jen 2 GB. Mění se v `nastaveni.json` položkou `isoRam`. S 1536 MB se po přihlášení ke Googlu zasekával, s 512 MB nenaběhl.
- Video jde nejvýš v 1080p30 nebo 720p60, dekóduje ho procesor. Vyšší rozlišení by nestíhal, tak ho aplikacím ani nenabízí.
- **Na jiný počítač:** `npm run balicek -- <iso> <složka s QEMU>` udělá složku `dist/Televize-prenosna` (2,3 GB) se vším potřebným. Zkopíruj ji na flashku a na druhém počítači spusť `SPUSTIT.cmd`. Tvoje přihlášení v ní není. Postup krok za krokem je v [NAVOD.md](NAVOD.md).
- ISO se nemění a není součástí repozitáře. Aplikace při startu vynechá dva jeho skripty: jeden odpojuje disk s daty, druhý instaluje root.
- **Tohle ISO nespouštěj přímo na počítači** (z flashky). Jeho skript `mount.sh` připojí k zápisu všechny disky s Windows, které najde. V QEMU na ně nevidí.

## Zapnutí po výběru HDMI

- Aplikace se spouští s Windows a čeká na televizi. Jakmile se televize objeví na HDMI, roztáhne se na ni přes celou obrazovku.
- Pak na televizi zůstává, takže stačí přepnout na vstup HDMI a je tam. Na monitoru můžeš dál normálně pracovat.
- V nastavení Windows (Win + P) zvol **Rozšířit**, ne Duplikovat.
- Počítač musí být zapnutý. Vypnutý nebo uspaný ho přepnutí vstupu neprobudí.
- Když se televize nepozná sama, vyber ji v **Nastavení → Obrazovka**.

## Ovládání

| Čím | Co je potřeba |
| --- | --- |
| Mobil | Nic navíc, jen stejná Wi‑Fi. Šipky, myš, psaní textu, hlasitost. |
| Ovladač k počítači (air mouse) | USB přijímač do počítače. Chová se jako klávesnice, funguje hned. |
| Původní ovladač Blaupunkt | Adaptér Pulse‑Eight USB‑CEC mezi počítač a televizi, jeho program libCEC a zapnuté HDMI‑CEC v televizi. Grafické karty v PC signál z ovladače samy nepřenášejí. |
| Klávesnice | Šipky, Enter, Esc. Domů je Ctrl + Alt + H. |

Hlasitost v mobilu mění hlasitost počítače, ne televize. Když zvuk hraje z počítače, přepni ve Windows výstup zvuku na televizi.

YouTube běží v televizní verzi a jde celé na šipky. Ostatní služby jsou běžné weby: šipky skáčou po odkazech a kde nestačí, pomůže v mobilu záložka **Myš**. Do každé služby se přihlásíš jednou.

## Přidání aplikací

- **Web:** v mobilu Aplikace → Přidat web.
- **Program z počítače** (VLC, Kodi, Steam…): pravým tlačítkem na ikonu u hodin → Přidat program z počítače.
- **Skrytí toho, co nepoužíváš:** v mobilu Aplikace → Upravit seznam.

## Bezpečnost

Počítač ovládá jen mobil, který naskenoval QR kód. Kód nikomu neposílej: kdo ho má a je na tvé Wi‑Fi, může na počítači psát a klikat. Spojení v domácí síti není šifrované, takže přes mobil nepiš hesla na cizí nebo veřejné Wi‑Fi. Všechny mobily odpojíš v **Nastavení → Odpojit mobily**.

## Pro vývoj

```
npm install
npm start          # spustí aplikaci
npm test           # testy logiky a ovladače
npm run dist       # instalátor do dist/ (na Windows)
npm run test:windows   # zkouška sestavené aplikace na Windows
node test/googletv-windows.js   # zkouška s opravdovým Google TV (stáhne 1,3 GB)
```
