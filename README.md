# Televize

Aplikace pro počítač s Windows 10/11, která z televize připojené přes HDMI udělá něco jako Android TV: velká domovská obrazovka s YouTube, Netflixem, iVysíláním a dalšími, ovládaná mobilem.

Není to opravdový Android, takže nejdou instalovat aplikace z Obchodu Play. Jde ale přidat jakýkoli web a jakýkoli program z počítače.

## Instalace

1. Na GitHubu otevři záložku **Actions**, klikni na poslední běh se zelenou fajfkou a dole stáhni **Televize-Instalace**.
2. Rozbal zip a spusť `Televize-Instalace.exe`. Windows ukáže modré okno, protože aplikace není podepsaná (certifikát se platí). Klikni na **Další informace** a **Přesto spustit**.
3. Až se Windows zeptá na bránu firewall, povol **privátní sítě**. Bez toho se mobil nepřipojí.
4. Naskenuj mobilem QR kód na televizi. Stránku si ulož na plochu mobilu a máš ovladač.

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
```
