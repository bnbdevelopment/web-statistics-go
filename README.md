# Web Statisztikák Go

Ez a projekt egy webstatisztikai alkalmazás, amely a Go nyelven íródott backendből és egy Next.js frontendből áll. Lehetővé teszi a webhely forgalmának nyomon követését, beleértve az egyedi látogatókat, a munkameneteket, a földrajzi helyzetet és egyebeket.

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

A lista kivételével minden művelethez kötelező a `site` pontos értéke. Az időszakos lekérdezések alapból az utolsó 24 órát használják. A `from` és `to` paramétert együtt add meg RFC 3339 formátumban, legfeljebb 90 napra. A kezdőpont beleszámít, a végpont kimarad. Például egy teljes januári hét összevetéséhez hívd a `compare_periods` eszközt a következő bemenettel.

```json
{"site":"example.hu","from":"2026-01-12T00:00:00+01:00","to":"2026-01-19T00:00:00+01:00"}
```

A munkamenetek száma nem azonos a személyek számával. A rangsor az URL paraméterei és töredéke nélkül készül, de maga az útvonal tartalmazhat érzékeny adatot. Csak megfelelő webhelyeket engedélyezz. A szerver nem ad vissza IP-címmezőt, munkamenet-azonosítót vagy egyedi eseménysort.

A PostgreSQL-integrációs tesztekhez állítsd a `TEST_DATABASE_URL` értékét egy tesztadatbázis kapcsolati címére, majd futtasd a `go test ./...` parancsot a backend könyvtárában. A tesztek ideiglenes táblával dolgoznak. Kapcsolati cím nélkül az adatbázist igénylő tesztek kimaradnak.

## API Végpontok

Minden API végpont a `.env` fájlban definiált `PREFIX` alatt érhető el (alapértelmezetten `/api`).

### `GET /put-traffic`

Rögzít egy felhasználói látogatást.

**Query paraméterek:**

-   `sessionId` (opcionális): A felhasználó egyedi azonosítója. Ha nem adjuk meg, a rendszer generál egy újat, és visszaküldi a válaszban.
-   `page`: A meglátogatott oldal URL-címe.
-   `site`: A meglátogatott webhely domainje.

**Példa kérés:**

```
GET /api/put-traffic?sessionId=9069c164-d8f5-4734-bb8c-72d12f6e788e&page=/&site=example.com
```

**Válasz:**

A válasz a `sessionId`-t tartalmazza.

### `POST /traffic`

Visszaadja az egyedi látogatók számát a megadott időintervallumban.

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

Visszaadja a különböző oldalak egyedi látogatóinak számát.

**Query paraméterek:**

-   `from`: A kezdő dátum (formátum: `YYYY-MM-DD`).
-   `to`: A záró dátum (formátum: `YYYY-MM-DD`).
-   `page`: A nyomon követett webhely.

**Válasz:**

```json
[
    {
        "page": "/",
        "users": 100
    },
    {
        "page": "/about",
        "users": 50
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
        "totalRequests": 25
    },
    ...
]
```

### `POST /active`

Visszaadja az aktív felhasználók számát valós időben.

**Válasz:**

```json
{
    "count": 12
}
```

### `POST /time`

Visszaadja a felhasználók által az oldalon átlagosan eltöltött időt.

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

Visszaadja a felhasználók földrajzi helyzetét.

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

### `GET /health`

Egészség-ellenőrző végpont.

**Válasz:**

```json
{
    "status": "healthy"
}
```
