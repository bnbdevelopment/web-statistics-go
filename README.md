# Web Statisztikák Go

A Go backend és a Next.js felület a webhelyek forgalmát kérések és egyedi munkamenetek alapján összesíti. Egy emberhez több munkamenet is tartozhat.

## Kubernetes és kiadások

A production Helm chart dokumentációja: [`charts/web-statistics/README.md`](charts/web-statistics/README.md).
A kiadási folyamat és a szükséges repository beállítások: [`docs/releases.md`](docs/releases.md).

A `main` ágra történő push csak a módosított komponenseket adja ki. A backend és frontend külön SemVer verziót kap, a chart pedig akkor frissül, amikor maga a chart vagy valamelyik általa telepített image változik. A kiadási workflow a verziófájlokat visszacommitolja, az image-eket és az OCI chartot a Google Artifact Registry-be tölti, majd komponensenként GitHub Release-t készít automatikus release note-okkal.

## Telepítés

A projektet Docker és Docker Compose segítségével lehet a legegyszerűbben futtatni.

### Előfeltételek

-   [Docker](https://docs.docker.com/get-docker/)
-   [Docker Compose](https://docs.docker.com/compose/install/)

### Telepítési lépések

1.  **Klónozza a repository-t:**

    ```bash
    git clone https://github.com/gemini-testing/statistics_go.git
    cd statistics_go
    ```

2.  **Hozzon létre egy `.env` fájlt:**

    Másolja át a `.env.example` fájlt `.env` néven, és állítsa be a környezeti változókat.

    ```bash
    cp .env.example .env
    ```

    A `.env` fájlban a következő változókat kell beállítani:

    ```bash
    # Backend
    BACKEND_PORT=3001
    GIN_MODE=release
    PREFIX=/api

    # TimescaleDB
    POSTGRES_DB=timescaledb
    POSTGRES_USER=root
    POSTGRES_PASSWORD=12345
    ```

3.  **Indítsa el az alkalmazást a Docker Compose segítségével:**

    ```bash
    docker compose up -d --build --wait
    ```

    A Compose megvárja, hogy a TimescaleDB fogadja a kapcsolatokat. A backend induláskor lefuttatja a beépített migrációt, majd elindítja a szervert. A frontend a backend sikeres állapotellenőrzése után indul. A konténerek a belső hálózaton a `timescaledb:5432` és a `backend:3001` címeken érik el egymást. Az adatbázis nevét és a hozzáférést a `POSTGRES_DB`, `POSTGRES_USER` és `POSTGRES_PASSWORD` határozza meg.

    Új TimescaleDB-adatbázisban a `web_metrics` tábla idő szerint particionált hypertable lesz. Az elsődleges kulcs az `id` és a `timestamp` együtt. Meglévő táblánál az indítás nem cseréli le az elsődleges kulcsot, és nem alakítja át a már tárolt eseményeket.

4.  **Ellenőrizze, hogy az alkalmazás fut-e:**

    -   A frontend a `http://localhost:3000` címen érhető el.
    -   A backend a `http://localhost:3001` címen érhető el.

## Forgalmi elemzés

Dátumválasztás nélkül a fő grafikon az utolsó 24 órát hasonlítja az azt megelőző 24 órához. A dátumválasztó mindkét napot teljes egészében beszámítja budapesti idő szerint. A szaggatott vonalak és az elköteleződési riasztások az előző, ugyanannyi naptári napot tartalmazó időszakot használják. A grafikon az azonos sorszámú szakaszokat illeszti egymásra.

A **Forgalmi elemzés** a meglévő eseményekből készül. A `GET /api/v1/statistics/insights?site=example.hu&from=2026-03-23&to=2026-03-29` ugyanazokat az összesítéseket adja vissza. A végpont legfeljebb 366 napot fogad. A dátumok mellett RFC 3339 időpontokat is megadhatsz, ilyenkor a `to` időpont már a következő időszakhoz tartozik.

- **Eltérések.** A lezárt órák kérésszámát az előző négy hét azonos hétköznapján, azonos helyi órában mért értékek mediánjához viszonyítjuk. Legalább három korábbi héten kell lennie kérésnek az adott órában. A küszöb az 5 kérés, a medián négyzetgyökének háromszorosa és a skálázott medián abszolút eltérés háromszorosa közül a legnagyobb. A `comparedHours` az értékelhető órák számát mutatja. Legfeljebb 24 eltérést listázunk.
- **Hőtérkép.** A hétfőtől vasárnapig tartó sorokban a kérések száma látható óránként. Az őszi óraátállításkor mindkét ismétlődő óra ugyanabba a cellába kerül.
- **Oldalak.** A lista a munkamenetszám 100 legnagyobb abszolút változását mutatja. A kilépési arány az oldalt érintő munkamenetek közül az itt végződők aránya. A különálló Kilépési oldalak táblázat az összes kilépésből való részesedést mutatja.
- **Útvonalak.** A 100 leggyakoribb lépés között szűrhetsz kilépésre, azonos oldal ismétlésére és azonnali visszalépésre (A → B → A). A kilépés a munkamenet időszakon belüli utolsó megfigyelt oldala. Nyitott munkamenetnél ez még változhat. Az ismétlés önmagában nem bizonyít elakadást.

A TimescaleDB-migráció a `web_metrics` hypertable mellé létrehozza a `web_metrics_hourly` folyamatos összesítést. Az órát, a webhelyet és a kérések számát tárolja. A hőtérkép és az eltérések ebből olvassák a teljes órákat, a tört órákat az eredeti eseményekből számolják. Az ütemezett frissítés 15 percenként fut az egy óránál régebben lezárt órákra. Az új forgalmat a valós idejű nézet tartalmazza. A már összesített órákba utólag betöltött események a következő sikeres frissítés után jelennek meg.

Hagyományos PostgreSQL-tábla, hiányzó jogosultság vagy nem használható valós idejű nézet esetén a lekérdezés az eredeti eseményekből számol. A migráció a korábbi normál táblákat változatlanul hagyja. Az egyedi munkamenetek számát minden esetben az eseményekből számoljuk, webhelyenként elkülönítve.

## Hitelesítési Proxy

Ajánlott egy hitelesítési proxyt (pl. Nginx, Traefik, Caddy) elé helyezni az alkalmazásnak, különösen éles környezetben. Ez a következő előnyökkel jár:

-   **Biztonság:** A proxy képes kezelni a HTTPS-t, a hitelesítést és más biztonsági funkciókat.
-   **Terheléselosztás:** Több backend példány esetén a proxy eloszthatja a terhelést.
-   **Egységes hozzáférés:** A frontend és a backend egyetlen domainen keresztül érhető el.

## Elemzés helyi MCP-kliensből

A Go backend opcionális, csak olvasásra használható MCP-szervere a meglévő adatokat összesíti. Alapból ki van kapcsolva. A [Kubernetes-beállítás és a VPN-es elérés](charts/web-statistics/README.md#private-mcp-access) a meglévő backend Service-t használja.

Compose esetén a futtató környezetben add meg a `MCP_ENABLED=true`, `MCP_ALLOWED_SITES=example.hu,shop.example.hu` és `MCP_TOKEN` változókat, majd futtasd a `docker compose up -d --build backend` parancsot. A tokenhez használj legalább 32 véletlen bájtot, például az `openssl rand -hex 32` kimenetét. A `.env` fájlt a Git követi, ezért a tokent tartsd azon kívül. A frontend a Compose-tól csak a belső backendcímet, az API-előtagot és a saját hálózati kötését kapja meg. A Compose alapbeállítása minden hálózati interfészen közzéteszi a backend portját. Kizárólag helyi használathoz a portkötést állítsd `127.0.0.1:3001:3001` értékre.

A kliensben válaszd a Streamable HTTP protokollt, Compose esetén a `http://127.0.0.1:3001/mcp` címet, és a kliens titoktárolójából add hozzá az `Authorization: Bearer <token>` fejlécet. Böngészőből küldött, `Origin` fejlécet tartalmazó kéréseket a szerver elutasít. A fejlécek automatikus beállítását támogató kliens szükséges. Ha a kliens felhős modellt használ, az összesítéseket elküldheti a szolgáltatónak.

| Eszköz | Eredmény |
|---|---|
| `list_sites` | Az engedélyezett webhelyek listája |
| `traffic_summary` | Egyedi munkamenetek, kérések és az egyetlen kérést tartalmazó munkamenetek aránya százalékban |
| `compare_periods` | Összehasonlítás az előző, azonos hosszúságú időszakkal. Nulla bázisnál a százalékos eltérés `null`. Az arány változását százalékpontban kapod meg. |
| `traffic_series` | Idősor, alapból 24 egyenlő szakasszal (`intervals` 1–100) |
| `top_pages` | Útvonalanként az egyedi munkamenetek száma (`limit` 1–50, alapból 10) |
| `active_sessions` | Az elmúlt öt percben aktív munkamenetek |
| `traffic_insights` | Óránkénti eltérések, hőtérkép, oldalteljesítmény és útvonalak |
| `weekly_summary` | Az utolsó lezárt hét és az azt megelőző hét összehasonlítása, a legfontosabb változások és lehetséges magyarázatok |

Bekapcsolt MCP esetén a backend induláskor és hétfőnként 00:05-kor, budapesti idő szerint elkészíti az engedélyezett webhelyek hétfőtől vasárnapig tartó jelentését. Minden példány a saját memóriájában tartja a legutóbbi jelentést. Ha még nincs kész, a `weekly_summary` kéréskor kiszámolja. A jelentést a kliens kérheti le, a szerver nem küldi el külső szolgáltatásnak. A `possibleExplanations` mező feltételezéseket tartalmaz. A mért adatokból a változások oka nem állapítható meg biztosan.

A heti jelentéshez elegendő a `{"site":"example.hu"}` bemenet. A lista kivételével minden művelethez kötelező a `site` pontos értéke. Az időszakos lekérdezések alapból az utolsó 24 órát használják. A `from` és `to` paramétert együtt add meg RFC 3339 formátumban, legfeljebb 90 napra. A kezdőpont beleszámít, a végpont kimarad. Például egy teljes januári hét összevetéséhez hívd a `compare_periods` eszközt a következő bemenettel.

```json
{"site":"example.hu","from":"2026-01-12T00:00:00+01:00","to":"2026-01-19T00:00:00+01:00"}
```

A munkamenetek száma nem azonos a személyek számával. A rangsor az URL paraméterei és töredéke nélkül készül, de maga az útvonal tartalmazhat érzékeny adatot. Csak megfelelő webhelyeket engedélyezz. A szerver nem ad vissza IP-címmezőt, munkamenet-azonosítót vagy egyedi eseménysort.

A PostgreSQL-integrációs tesztekhez állítsd a `TEST_DATABASE_URL` értékét egy tesztadatbázis kapcsolati címére, majd futtasd a `go test ./...` parancsot a backend könyvtárában. A tesztek ideiglenes táblákat és elkülönített tesztsémákat használnak. Kapcsolati cím nélkül az adatbázist igénylő tesztek kimaradnak.

## API Végpontok

Minden API végpont a `.env` fájlban definiált `PREFIX` alatt érhető el (alapértelmezetten `/api`).

### `GET /put-traffic`

Rögzít egy felhasználói látogatást.

**Query paraméterek:**

-   `sessionId` (opcionális): A munkamenet egyedi azonosítója. Ha nem adjuk meg, a rendszer generál egy újat, és visszaküldi a válaszban.
-   `page`: A meglátogatott oldal URL-címe.
-   `site`: A meglátogatott webhely domainje.

**Példa kérés:**

```
GET /api/put-traffic?sessionId=9069c164-d8f5-4734-bb8c-72d12f6e788e&page=/&site=example.com
```

**Válasz:**

A válasz a `sessionId`-t tartalmazza.

### `POST /traffic`

Visszaadja az egyedi munkamenetek számát a megadott időintervallumban.

**Query paraméterek:**

-   `from`: A kezdő dátum (formátum: `YYYY-MM-DD`).
-   `to`: A záró dátum (formátum: `YYYY-MM-DD`).
-   `page`: A nyomon követett webhely.

**Válasz:**

```json
{
    "traffic": 123
}
```

### `POST /sites`

Visszaadja oldalanként az egyedi munkamenetek számát.

**Query paraméterek:**

-   `from`: A kezdő dátum (formátum: `YYYY-MM-DD`).
-   `to`: A záró dátum (formátum: `YYYY-MM-DD`).
-   `page`: A nyomon követett webhely.

**Válasz:**

```json
[
    {
        "page": "/",
        "count": 100
    },
    {
        "page": "/about",
        "count": 50
    }
]
```

### `POST /graph`

Visszaadja a forgalmi statisztikákat a megadott időintervallumban, `intervals` számú részre bontva.

**Query paraméterek:**

-   `from`: A kezdő dátum (formátum: `YYYY-MM-DD`).
-   `to`: A záró dátum (formátum: `YYYY-MM-DD`).
-   `page`: A nyomon követett webhely.
-   `intervals`: A szakaszok száma.

**Válasz:**

```json
[
    {
        "interval": 0,
        "uniqueSessions": 10,
        "totalRequests": 25,
        "activeUsers": 4,
        "peakActiveAt": "2026-03-29T12:15:00Z"
    },
    ...
]
```

### `POST /active`

Visszaadja az utolsó öt percben legalább egy kérést küldő munkamenetek számát. Az aktív csúcs számítása is ezt az ötperces ablakot használja. A [mérőkód bekötési útmutatója](docs/tracking-integration-manual.md) bemutatja, hogyan szüneteltethető a mért webhely időzített küldése tétlen vagy háttérben lévő böngészőfülnél.

**Válasz:**

```json
{
    "count": 12
}
```

### `POST /time`

Visszaadja a munkamenetek átlagos aktív idejét percben.

**Query paraméterek:**

-   `from`: A kezdő dátum (formátum: `YYYY-MM-DD`).
-   `to`: A záró dátum (formátum: `YYYY-MM-DD`).
-   `page`: A nyomon követett webhely.

**Válasz:**

```json
{
    "count": 120 // másodpercben
}
```

### `POST /get-sites`

Visszaadja az összes nyomon követett webhely listáját.

**Válasz:**

```json
{
    "sites": [
        "example.com",
        "another-site.com"
    ]
}
```

### `POST /get-locations`

Visszaadja a munkamenetek földrajzi eloszlását.

**Query paraméterek:**

-   `from`: A kezdő dátum (formátum: `YYYY-MM-DD`).
-   `to`: A záró dátum (formátum: `YYYY-MM-DD`).
-   `page`: A nyomon követett webhely.

**Válasz:**

```json
{
    "locations": [
        {
            "latitude": 47.4979,
            "longitude": 19.0402,
            "count": 5
        },
        ...
    ]
}
```

### `GET /favicon`

Biztonságosan, memóriában cache-elve lekéri a `web_metrics`-ben szereplő publikus webhely faviconját (`site` query paraméter). SSRF-védelem miatt elutasítja a privát IP-ket, a belső/localhost neveket és az ismeretlen domaineket. Hiányzó vagy elérhetetlen ikon esetén `404` választ ad.

### `GET /health`

Egészség-ellenőrző végpont.

**Válasz:**

```json
{
    "status": "healthy"
}
```
