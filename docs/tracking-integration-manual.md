# A böngészős forgalommérés bekötése

A [traffic-timer.mjs](../frontend/public/traffic-timer.mjs) azokon a webhelyeken használható, amelyek eddig ötpercenként ismételték a `/put-traffic` kérést. Másold a mért webhely saját kódjába. A statisztikai felület frissítése önmagában nem változtatja meg a küldést a többi webhelyen.

Ha az oldal csak betöltéskor és navigációkor küld kérést, az időzítő nélkül is kiesik az aktívak közül az utolsó kérés után öt perccel. Ilyenkor a következő oldalmegtekintéskor válik újra aktívvá.

## Mit lát a szerver?

A meglévő kérés mezői változatlanok. A `site` a webhely, a `page` az útvonal, a `sessionId` a meglévő munkamenet azonosítója. A szerver továbbra is tárolja a kérés idejét, az IP-címet és a rendelkezésre álló földrajzi adatokat. Üres azonosító esetén a válaszban adja vissza az új azonosítót.

Az időzítő csak a böngésző memóriájában tartja nyilván az utolsó interakció időpontját. A billentyű, a mutató helye, a görgetés, a fül láthatósága és az aktivitás állapota nem kerül a kérésbe. A modul nem ír sütit és nem hoz létre azonosítót.

Minden elküldött `/put-traffic` kérés beleszámít a forgalomba, az időzített ismétlés és a visszatérés is. Ez befolyásolhatja a visszafordulási arányt, az útvonalakat és az oldalon töltött idő becslését. Ha kizárólag valódi oldalmegtekintéseket szeretnél mérni, hagyd el az időzítőt.

## Mikor küld?

- Látható oldal megnyitásakor azonnal. Háttérben megnyitott oldalnál az első láthatóvá váláskor.
- Öt perc elteltével akkor ismétel, ha a fül látható, és az utolsó két percben volt interakció. A kattintás, billentyűleütés, görgetés, érintés és egérmozgás helyben frissíti az időpontot.
- Rejtett fülnél szünetel. A fülre visszatérés is aktivitásnak számít. Ha az öt perc már lejárt, visszatéréskor vagy az első új interakciókor azonnal elküldi a következő kérést. Korábbi visszatéréskor megmarad az eredeti ütemezés.
- Az aktív számláló és a grafikon egyidejű csúcsa webhelyenként az előző öt percben kérést küldő különböző munkamenetekre épül. A kétperces küszöb a következő küldést szabályozza. Az „Aktív most” számláló 30 másodpercenként frissül.

Például 10:00-kor betöltődik az oldal, majd a látogató magára hagyja. A 10:05-ös kérés kimarad. Ha 10:08-kor újra görget, azonnal elmegy egy kérés a meglévő azonosítóval. A következő időzített küldés legkorábban 10:13-kor esedékes.

## JavaScript

A meglévő első hívást és a feltétel nélküli `setInterval` ciklust együtt cseréld le. A `putTraffic` a webhely saját küldőfüggvénye, amely a válaszban kapott azonosítót a már használt módon őrzi meg. A kéréshibákat is ebben a függvényben kezeld.

```js
import { startTrafficTimer } from "./traffic-timer.mjs";

let stop;
function updateTracking(analyticsAllowed, pathname) {
  stop?.();
  stop = undefined;
  if (!analyticsAllowed || !pathname) return;
  stop = startTrafficTimer(() => putTraffic(pathname));
}
```

Az `updateTracking` a hozzájárulás vagy az útvonal tényleges megváltozásakor fusson. A munkamenet-azonosító mentésekor ne indítsd újra. Visszavont hozzájáruláskor állítsd le a mérést, és a webhely sütikezelési szabályai szerint töröld az azonosítót.

## React és Next.js

A klienskomponensben a meglévő küldőfüggvény legyen stabil, például `useCallback` segítségével. Mindig a legfrissebb azonosítót olvassa. A modul által visszaadott függvény leállítja az időzítőt és eltávolítja az eseményfigyelőket.

```jsx
useEffect(() => {
  if (!analyticsAllowed || !pathname) return;
  return startTrafficTimer(() => putTraffic(pathname));
}, [analyticsAllowed, pathname, putTraffic]);
```

## Ellenőrzés

A böngésző hálózati paneljén szűrj a `put-traffic` kérésekre. Próbáld ki az öt percnél hosszabb tétlenséget, a visszatérést, a gyors fülváltást és a hozzájárulás visszavonását. Ellenőrizd, hogy a visszatérő kérésben változatlan a `sessionId`, és nincs második időzítő.
