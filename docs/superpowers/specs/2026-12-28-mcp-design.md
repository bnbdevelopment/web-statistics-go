# Bekapcsolható MCP-szerver a webstatisztikához

**Tervezet, 2026. december 28.** A cél a Kubernetesben futó webstatisztika elemzése helyi MCP-kliensből, VPN-en keresztül. A szerver a meglévő Go backend része, külön konténer nélkül, igény szerint bekapcsolható. Az alábbi útvonal, hitelesítés és hat eszköz javaslat.

## Mire használható?

Egy MCP-kliensből megkérdezhető például, hogy „Melyik öt oldalt nézték meg a legtöbb munkamenetben az example.hu-n a múlt héten, és mennyivel változott a forgalom az előző héthez képest?” A kliens az időszakra meghívja a `top_pages` és a `compare_periods` eszközt. Az összesítéseket a Go backend számolja ki. A helyi kliens választja ki az elemzéshez használt modellt. Ha felhős modellt használ, az összesítések eljuthatnak a szolgáltatóhoz a VPN-en kívülre is.

## Elhelyezés és protokoll

A javasolt végpont **`/mcp` a meglévő Gin routeren, a backend jelenlegi portján** (alapból 3001). A chartban a backend Service alapértelmezés szerint ClusterIP típusú. A publikus ingress és a Next.js proxy mintabeállítása a `/api/v1` alatti kéréseket továbbítja a backendnek. Ezért a `${PREFIX}/mcp` útvonal az API-val együtt automatikusan elérhetővé válhatna. A külön `/mcp` útvonalat elég a belső hálózatról elérni. Külön belső port ugyanabban a folyamatban akkor indokolt, ha a hálózati szabályoknak port szerint is el kell választaniuk az MCP-t az API-tól.

### Kapcsolódás helyi gépről

- Ha a VPN-en elérhető belső ingress, a belső címen csak a pontos `/mcp` útvonalat irányítsuk a meglévő backend Service-re, például `https://stats.internal.example/mcp`. A belső név önmagában nem hozzáférés-védelem. A hálózati elérést a belső ingress vagy tűzfal korlátozza.
- Ha csak a Kubernetes API érhető el a VPN-en, megfelelő jogosultsággal használható a `kubectl -n <namespace> port-forward --address 127.0.0.1 service/<backend-service> 13001:3001` parancs. Ekkor a kliens címe `http://127.0.0.1:13001/mcp`. A parancsot a használat idejére kell futtatni. Ez az út nem igényel új ingress-szabályt.
- Aktiválás előtt ellenőrizendő az adott telepítés összes külső útvonala. Ha valamelyik a teljes backendportot publikálja, ott külön le kell tiltani a `/mcp` elérését. Az `/api/v1/mcp` sem közvetlenül, sem a frontend felől nem szolgálhat ki MCP-kéréseket.

A [hivatalos Go SDK](https://github.com/modelcontextprotocol/go-sdk/tree/v1.9.1) Streamable HTTP kezelője állapotmentesen, JSON-válaszokkal működjön. A Helm alapból két backendpéldányt indít. Egy kérés sem függhet attól, hogy az előzőt melyik példány szolgálta ki. Az SDK kezeli az MCP protokollt, beleértve az inicializálást, az eszközök felsorolását és meghívását. A POST elegendő, a hitelesített GET és DELETE válasza 405. Nincs szükség külön folyamatra, adatbázisra, migrációra vagy új frontendfunkcióra.

## Bekapcsolás és jogosultság

| Backendbeállítás | Működés |
|---|---|
| `MCP_ENABLED` | Alapértéke `false`. Kikapcsolva az útvonal nincs regisztrálva, a POST 404-et ad. |
| `MCP_TOKEN` | Bekapcsolva kötelező, legalább 32 véletlen bájtból előállított titok. A kliens minden kéréshez `Authorization: Bearer …` fejlécet küld. |
| `MCP_ALLOWED_SITES` | Vesszővel elválasztott, kötelező webhelylista, például `example.hu,shop.example.hu`. Csak pontos egyezés érvényes. |

A kapcsolót induláskor olvassa a backend. Hibás vagy hiányos MCP-beállításnál az útvonal maradjon zárva, a napló nevezze meg a hibás mezőt, a forgalomgyűjtés működjön tovább. Módosítás és tokenforgatás után minden backendpéldányt újra kell indítani. A letiltás a régi példányok leállásával teljes.

- **Compose.** A jelenlegi `.env` fájlt a Git követi, és a frontend is megkapja. A tokent kizárólag a backendnek adjuk át a futtató környezetből a Compose `backend.environment` szakaszán keresztül. A közös fájlba ne kerüljön titok.
- **Helm.** A meglévő `backend.extraEnv` alatt adható meg a kapcsoló és a lista, a tokenhez `valueFrom.secretKeyRef` hivatkozzon egy meglévő Secret kulcsára. Az alábbi példa a chart meglévő mezőit használja.

```yaml
backend:
  extraEnv:
    - name: MCP_ENABLED
      value: "true"
    - name: MCP_ALLOWED_SITES
      value: "example.hu,shop.example.hu"
    - name: MCP_TOKEN
      valueFrom:
        secretKeyRef:
          name: web-statistics-mcp
          key: token
```

A Secretet az aktiválás előtt létre kell hozni. Hiányzó kötelező Secret esetén a Kubernetes az új podot sem tudja elindítani. A Secret meglétét ezért még a Helm-frissítés előtt ellenőrizni kell.

**Hálózat.** A belső ingressen HTTPS-t használjunk. A Gin globális, minden eredetet engedő CORS-kezelője alól ki kell venni az MCP-t. Az első változat helyi, böngészőn kívül futó klienst feltételez, ezért az `Origin` fejlécet tartalmazó kéréseket elutasítja (403). Hiányzó vagy hibás token esetén 401 jár. A Next.js proxyhoz nem adunk hozzá MCP-útvonalat.

A statikus token olyan klienshez való, amely tud egyedi hitelesítési fejlécet küldeni. Minden tokenbirtokos ugyanazokat a webhelyeket látja. OAuth-ot igénylő klienshez vagy felhasználónként eltérő jogokhoz külön hitelesítési terv szükséges. Az MCP-védelem a meglévő REST végpontokra nem terjed ki, azok hozzáférését továbbra is a telepítésnél kell szabályozni.

## Az első verzió eszközei

| Eszköz | Bemenet | Eredmény |
|---|---|---|
| `list_sites` | nincs | A konfigurációban engedélyezett webhelyek, forgalom nélkül is |
| `traffic_summary` | `site, from, to` | Egyedi munkamenetek, kérések száma, visszafordulási arány százalékban |
| `compare_periods` | `site, from, to` | A kiválasztott és a közvetlenül megelőző azonos hosszúságú időszak összesítései, az eltérésekkel együtt |
| `traffic_series` | `site, from, to, intervals` | Egyenlő hosszúságú szakaszok kezdete, egyedi munkamenetek és kérések szakaszonként, az üres szakaszokban nulla |
| `top_pages` | `site, from, to, limit` | Útvonalak az érintett egyedi munkamenetek száma szerint csökkenő sorrendben |
| `active_sessions` | `site` | Az utolsó öt percben aktív egyedi munkamenetek száma |

A `compare_periods` mindkét időszak határait visszaadja. A darabszámoknál az abszolút és százalékos eltérést is kiszámolja, nulla bázisnál a százalékos változás `null`. A visszafordulási arány változását százalékpontban adja meg, hiányzó aránynál `null` értékkel. Az időszakok hossza eltelt időben azonos. Ha óraátállítás miatt eltérő hosszúságú helyi naptári heteket kell összevetni, a kliens két külön `traffic_summary` hívást használjon a pontos határokkal.

Az egyedi munkamenet alapja a `session_id`. Egy személynek több munkamenete lehet. A visszafordulás az időszakban egyetlen kérést tartalmazó munkamenet. Nulla munkamenetnél az arány `null`. Az időszak teljes munkamenetszámát külön kell számolni, mert ugyanaz a munkamenet több szakaszban is szerepelhet.

- A `site` kötelező a lekérdezéseknél. Üres vagy nem engedélyezett értékkel adatbázis-lekérdezés sem indulhat. Egyes REST-függvények üres értéknél minden webhelyet összesítenek.
- A `from` és `to` időzónát tartalmazó RFC 3339 időpont. A kezdőpont beleszámít, a végpont kimarad. Mindkettő elhagyásakor az utolsó 24 óra érvényes. Egyetlen határ, fordított vagy üres időszak és 90 napnál hosszabb tartomány hibás. A válasz tartalmazza a tényleges UTC-határokat. Az `intervals` alapértéke 24, tartománya 1–100, a `limit` alapértéke 10, tartománya 1–50.
- Csak összesített, típusos eredmény adható vissza. A rangsorolás előtt el kell távolítani az URL paramétereit és töredékét, majd útvonalanként újraszámolni az egyedi munkameneteket. Az útvonal maga is tartalmazhat érzékeny adatot, ezért csak erre alkalmas webhelyet szabad engedélyezni. A tárolt útvonal külső adatként kezelendő.
- Nincs tetszőleges SQL, eseménybeküldés, nyers munkamenet, IP-cím vagy pontos helyadat. A token, a kérés tartalma és az SQL-hiba részletei ne kerüljenek a kliensnek szánt hibába vagy az MCP-naplóba.

## Megvalósítási sorrend és ellenőrzés

1. **Build.** A [Go SDK v1.9.1](https://proxy.golang.org/github.com/modelcontextprotocol/go-sdk/@v/v1.9.1.mod) legalább Go 1.25-öt kér. A projekt 1.24-et használ. Javasolt támogatott Go 1.26-ra váltani együtt a `backend/go.mod`, a Docker builder és a CI beállításaiban. A Go-frissítés után, majd az SDK hozzáadását követően is fusson le a meglévő tesztcsomag és a statikus build.
2. **Közös lekérdezések.** A `backend/statistics` csomagból legyenek elérhetők Gin-független, kontextust és hibát kezelő függvények. A `GetTrafficStats` és a `GetUsersByPages` jelenleg HTTP-kezelő. A közös részek kiemelésekor külön teszt őrizze a REST szerződését, beleértve a jelenlegi zárt dátumhatárokat. Az MCP a meglévő GORM-kapcsolatot használja, belső HTTP-hívás nélkül. Adatbázishiba esetén az eszköz hibát jelezzen, a nulla maradjon valódi mérési eredmény.
3. **MCP-integráció.** A `backend/mcpserver` csomag regisztrálja az eszközöket és ellenőrizze a bemenetet. A `backend/server/server.go` feltételesen csatolja a védett HTTP-kezelőt a REST CORS előtt. Kezdő korlátként 64 KiB kéréstörzs, 10 másodperces lekérdezési időkorlát és példányonként négy párhuzamos eszközhívás védi az adatgyűjtést. Túlterheléskor az új hívás kapjon újrapróbálható hibát.
4. **Átvétel.** SDK-klienssel ellenőrizendő az inicializálás, a hat eszköz listája és a hívás két váltott példányon. Tesztesetek a kikapcsolt állapot, hibás konfiguráció, rossz token, tiltott eredet, webhelyek elszigetelése, időhatárra eső esemény, ismételt munkamenet, üres eredmény, nulla összehasonlítási alap, adatbázishiba és a terhelési korlátok. Helyi kliensből VPN-en át működjön az összehasonlítás, külső hálózatról az MCP ne legyen elérhető. A Compose- és Helm-példánál ellenőrizni kell, hogy a frontend nem kap tokent, a meglévő adatgyűjtés és a dashboard bekapcsolva és kikapcsolva is működik.
