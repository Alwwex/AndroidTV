# Návod: Android TV z notebooku na televizi

## Co potřebuješ

- Notebook s 64bitovým Windows 10 nebo 11, 8 GB paměti a 12 GB volného místa na disku C:.
- Kabel HDMI, internet a účet Google.
- Flashku s aspoň 3 GB místa, naformátovanou jako exFAT nebo NTFS. Na FAT32 se velký soubor s Androidem nemusí vejít.

## 1. Zkopíruj to na flashku

Zkopíruj celou složku `Televize-prenosna` tak, jak je. Na tomhle počítači leží v `dist\Televize-prenosna` ve složce projektu.
Tvoje přihlášení ke Googlu v ní není.

## 2. Připoj televizi

1. Propoj notebook s televizí kabelem HDMI.
2. Na televizi přepni vstup na HDMI, do kterého vede kabel.
3. Na notebooku stiskni Win + P a zvol **Rozšířit**, ne Duplikovat.

## 3. Spusť to

1. Zapoj flashku a dvakrát klikni na `SPUSTIT.cmd`.
2. Kdyby Windows ukázal modré okno, klikni na **Další informace** a **Přesto spustit**. Aplikace není podepsaná.
3. Počkej, než se všechno zkopíruje. Z pomalé flashky to trvá i několik minut.
4. Když se Windows zeptá na bránu firewall, povol **privátní sítě**. Jinak nepůjde ovládání mobilem.
5. Když se Televize zeptá na virtualizaci, dej **Zapnout**, potvrď to a restartuj notebook.
6. Počkej, než Android poprvé naběhne. Trvá to minutu i déle.

Potom už flashku nepotřebuješ. Na ploše máš ikonu **Televize**.

## 4. První nastavení

1. Projdi úvodního průvodce šipkami a klávesou Enter.
2. Přihlas se ke svému účtu Google.
3. Pusť YouTube a zkus nějaké video.

## Ovládání klávesnicí

| Klávesa | Co udělá |
| --- | --- |
| Šipky | pohyb |
| Enter | OK |
| Esc | zpět |
| Home | domů |
| F1 | nabídka |
| Ctrl + Alt + H | ukáže televizi, když ji něco zakryje |

Klávesy fungují, jen když je Televize aktivní okno. Když nereagují, stiskni Ctrl + Alt + H.

## Ovládání mobilem

1. Připoj mobil na stejnou Wi-Fi jako notebook.
2. Vpravo dole u hodin klikni pravým tlačítkem na ikonu Televize a zvol **Připojit mobil (QR kód)**.
3. Naskenuj kód mobilem. Otevře se ovladač, žádnou aplikaci neinstaluješ.
4. Stránku si ulož na plochu mobilu, ať kód nemusíš skenovat znovu.

QR kód nikomu neposílej, dá se s ním ovládat celý notebook.

## Ovladač od televize

Původní ovladač Blaupunkt funguje jen s adaptérem Pulse-Eight USB-CEC mezi notebookem a televizí. Notebook sám signál z ovladače přes HDMI nedostane.
Levnější cesta je bezdrátový ovladač k počítači (air mouse) s USB přijímačem.

## Vypnutí a zapnutí

- Vypnutí: pravým tlačítkem na ikonu u hodin a **Ukončit**.
- Zapnutí: ikona **Televize** na ploše.
- Automatické spouštění změníš tamtéž volbou **Spouštět s Windows**.

## Když něco nejde

| Problém | Co s tím |
| --- | --- |
| Obraz je na notebooku, ne na televizi | Win + P, Rozšířit. Pak Ctrl + Alt + H. |
| Pořád se ptá na virtualizaci | Zapni v BIOSu Intel VT-x, AMD-V nebo SVM Mode. |
| Není slyšet zvuk | Klikni ve Windows na reproduktor u hodin a vyber jako výstup televizi. Zkontroluj i hlasitost v Androidu. |
| Android nenaběhne nebo zamrzne | Ukončit u hodin a spustit znovu. Když to nepomůže, restartuj notebook. |
| Video se seká | Zapoj nabíječku, zavři ostatní programy a v YouTube sniž kvalitu na 720p. |
| Mobil se nepřipojí | Musí být na stejné Wi-Fi a ve firewallu musí být povolené privátní sítě. |
| Netflix nebo jiná placená služba nehraje | Kvůli ochraně videa v tomhle Androidu nemusí jít. |

Video jde nejvýš v 1080p při 30 snímcích nebo 720p při 60 snímcích za sekundu.

**Soubor ISO nespouštěj na notebooku přímo jako systém.** Sahal by na disky s Windows. Přes `SPUSTIT.cmd` na ně nevidí.

## Odinstalace

1. U hodin vypni **Spouštět s Windows** a pak dej **Ukončit**.
2. Smaž složky `C:\ProgramData\Televize` a `%LOCALAPPDATA%\Televize-GoogleTV` a ikonu na ploše. Smaže se tím i přihlášení v Androidu.

Součástí balíčku je program QEMU (licence GPL, zdrojový kód na www.qemu.org).
