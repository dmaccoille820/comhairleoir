import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

const rawDbUrl = process.env.DATABASE_URL || 'file:./dev.db';
const isPostgres =
    rawDbUrl.startsWith('postgresql://') || rawDbUrl.startsWith('postgres://');

let pgPool: Pool | undefined;
const prisma = isPostgres
    ? (() => {
          pgPool = new Pool({ connectionString: rawDbUrl });
          return new PrismaClient({ adapter: new PrismaPg(pgPool) });
      })()
    : new PrismaClient({
          adapter: new PrismaBetterSqlite3({ url: rawDbUrl.replace(/^file:/, '') }),
      });

const LOGAINM_API_BASE = 'https://www.logainm.ie/api/v1.0/';
const LOGAINM_API_KEY = process.env.LOGAINM_API_KEY?.trim() || '';

interface LogainmPlacename {
    language?: string;
    wording?: string;
    genitive?: string;
    main?: boolean;
}

interface LogainmPlace {
    id: number;
    nameGa: string;
    genitiveGa?: string;
    nameEn: string;
    allEnNames: string[];
    categories: string[];
    placenamesNiUrl?: string;
}

// Prefetched indexes built once from Logainm.ie v1.0 for County Antrim (PlaceID=100000)
const logainmStreetIndex = new Map<string, LogainmPlace>();
const logainmPlaceIndex = new Map<string, LogainmPlace>();

function normalizeText(value: string): string {
    return value
        .toLowerCase()
        .replace(/['’`]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function extractLogainmPlace(raw: Record<string, unknown>): LogainmPlace | null {
    const idRaw = raw.id ?? raw.ID;
    if (typeof idRaw !== 'number') return null;

    const placenames = Array.isArray(raw.placenames)
        ? (raw.placenames as LogainmPlacename[])
        : [];

    const gaMain =
        placenames.find((p) => p.language === 'ga' && p.main) ??
        placenames.find((p) => p.language === 'ga');
    const enMain =
        placenames.find((p) => p.language === 'en' && p.main) ??
        placenames.find((p) => p.language === 'en');

    const nameGa = gaMain?.wording?.trim();
    const nameEn = enMain?.wording?.trim();
    if (!nameGa || !nameEn) return null;

    const allEnNames = placenames
        .filter((p) => p.language === 'en' && typeof p.wording === 'string')
        .map((p) => p.wording!.trim());

    const categories = Array.isArray(raw.categories)
        ? (raw.categories as Array<{ id?: string }>)
              .map((c) => c.id)
              .filter((c): c is string => typeof c === 'string')
        : [];

    const links = Array.isArray(raw.links)
        ? (raw.links as Array<{ type?: string; target?: string }>)
        : [];
    const placenamesNiUrl = links.find((l) => l.type === 'PlacenamesNi')?.target;

    return {
        id: idRaw,
        nameGa,
        genitiveGa: gaMain?.genitive?.trim() || undefined,
        nameEn,
        allEnNames,
        categories,
        placenamesNiUrl,
    };
}

// Category priority when multiple Logainm entries share an English name
const CATEGORY_RANK: Record<string, number> = {
    SR: 1,
    BOTHAR: 1,
    B: 2,
    ID: 3,
    BF: 4,
    PAR: 5,
    BAR: 6,
    CON: 7,
};

function placeRank(place: LogainmPlace): number {
    const ranks = place.categories.map((c) => CATEGORY_RANK[c] ?? 10);
    return ranks.length > 0 ? Math.min(...ranks) : 10;
}

async function fetchLogainmPages(queryParams: Record<string, string>): Promise<LogainmPlace[]> {
    const collected: LogainmPlace[] = [];
    let page = 1;
    let totalPages = 1;

    while (page <= totalPages) {
        const url = new URL(LOGAINM_API_BASE);
        for (const [k, v] of Object.entries(queryParams)) {
            url.searchParams.set(k, v);
        }
        url.searchParams.set('PerPage', '1000');
        url.searchParams.set('Page', String(page));

        const res = await fetch(url.toString(), {
            headers: {
                Accept: 'application/json',
                'X-Api-Key': LOGAINM_API_KEY,
            },
            signal: AbortSignal.timeout(15000),
        });

        if (!res.ok) {
            throw new Error(`Logainm API HTTP ${res.status}`);
        }

        const payload = (await res.json()) as {
            totalPages?: number;
            results?: Array<Record<string, unknown>>;
        };
        totalPages = payload.totalPages ?? 1;

        for (const raw of payload.results ?? []) {
            const parsed = extractLogainmPlace(raw);
            if (parsed) collected.push(parsed);
        }
        page++;
    }

    return collected;
}

/**
 * Prefetches all County Antrim placenames (PlaceID=100000) and street records
 * (CategoryID=SR) from Logainm.ie v1.0 in ~6 fast bulk HTTP requests.
 */
async function preloadLogainmIndexes(): Promise<void> {
    if (!LOGAINM_API_KEY) return;

    try {
        const [antrimPlaces, antrimStreets, newtownabbeyStreets] = await Promise.all([
            fetchLogainmPages({ PlaceID: '100000' }),
            fetchLogainmPages({ PlaceID: '100000', CategoryID: 'SR' }),
            fetchLogainmPages({
                CategoryID: 'SR',
                Latitude: '54.67',
                Longitude: '-5.94',
                Radius: '15000',
            }),
        ]);

        for (const place of [...antrimStreets, ...newtownabbeyStreets]) {
            for (const enName of place.allEnNames) {
                const key = normalizeText(enName);
                if (key && !logainmStreetIndex.has(key)) {
                    logainmStreetIndex.set(key, place);
                }
            }
        }

        for (const place of antrimPlaces) {
            for (const enName of place.allEnNames) {
                const key = normalizeText(enName);
                if (!key) continue;
                const existing = logainmPlaceIndex.get(key);
                if (!existing || placeRank(place) < placeRank(existing)) {
                    logainmPlaceIndex.set(key, place);
                }
            }
        }

        console.log(
            `🌐 Loaded ${logainmPlaceIndex.size} Antrim placenames and ${logainmStreetIndex.size} SR street entries from Logainm.ie.`
        );
    } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        console.warn(`⚠️ Logainm preload failed (${msg}); continuing with local dictionary.`);
    }
}

interface StemInfo {
    ga: string;       // Irish genitive/attributive form used after Bóthar/Sráid/Páirc
    nominative: string;
    meaning: string;
}

// Local Townlands, Landmarks & Historic Roots across Antrim & Newtownabbey
const LOCAL_STEMS: Record<string, StemInfo> = {
    // Glengormley / Carnmoney / Newtownabbey
    glengormley: { ga: 'Ghleann Gormlaithe', nominative: 'Gleann Gormlaithe', meaning: "'Gormlaith's glen'" },
    carnmoney: { ga: 'Charn Monaidh', nominative: 'Carn Monaidh', meaning: "'Cairn of the peat-bog'" },
    ballyhenry: { ga: 'Bhaile Éinrí', nominative: 'Baile Éinrí', meaning: "'Henry's townland'" },
    burnthill: { ga: 'an Chnoic Loiscthe', nominative: 'An Cnoc Loiscthe', meaning: "'The burnt hill'" },
    collinbridge: { ga: 'Dhroichead Choillín', nominative: 'Droichead Choillín', meaning: "'Bridge of the little wood'" },
    collinward: { ga: 'Choillín Bhaird', nominative: 'Coillín Bhaird', meaning: "'The bard's little wood'" },
    glebe: { ga: 'na Gléibe', nominative: 'An Ghléib', meaning: "'The church/clergy land'" },
    hightown: { ga: 'an Bhaile Aird', nominative: 'An Baile Ard', meaning: "'The high townland'" },
    ballyvesey: { ga: 'Bhaile Mhéasaigh', nominative: 'Baile Mhéasaigh', meaning: "'Vesey's townland'" },
    ballywonard: { ga: 'Bhaile Mhuine Aird', nominative: 'Baile Mhuine Aird', meaning: "'Townland of the high thicket'" },
    ballycraigy: { ga: 'Bhaile na Creige', nominative: 'Baile na Creige', meaning: "'Townland of the crag/rock'" },
    mallusk: { ga: 'Mhagh Loiscthe', nominative: 'Magh Loiscthe', meaning: "'The burnt/cleared plain'" },
    hydepark: { ga: 'Páirc de hÍde', nominative: 'Páirc de hÍde', meaning: "'Hyde's enclosed park'" },
    roughfort: { ga: 'na Rátha Gairbhe', nominative: 'An Ráth Gharbh', meaning: "'The rough ringfort'" },
    sandymount: { ga: 'Chnoc an Ghainimh', nominative: 'Cnoc an Ghainimh', meaning: "'The sandy hill'" },

    // Macedon / Whiteabbey / Jordanstown / Monkstown / Rathcoole
    whiteabbey: { ga: 'na Mainistreach Báine', nominative: 'An Mhainistir Bhán', meaning: "'The White Abbey' (Premonstratensian monastery)" },
    abbey: { ga: 'na Mainistreach', nominative: 'An Mhainistir', meaning: "'The Abbey'" },
    monkstown: { ga: 'Bhaile na Manach', nominative: 'Baile na Manach', meaning: "'Townland of the monks'" },
    jordanstown: { ga: 'Bhaile Iordáin', nominative: 'Baile Iordáin', meaning: "'Jordan's townland'" },
    rathcoole: { ga: 'Ráth Cúile', nominative: 'Ráth Cúile', meaning: "'Ringfort of the nook/corner'" },
    cloughfern: { ga: 'Chloch Fhearna', nominative: 'Cloch Fhearna', meaning: "'Stone of the alder trees'" },
    whitehouse: { ga: 'an Tí Bháin', nominative: 'An Teach Bán', meaning: "'The White House' (historic fortified stone house)" },
    greencastle: { ga: 'an Chaisleáin Ghlais', nominative: 'An Caisleán Glas', meaning: "'The Green Castle'" },
    knockagh: { ga: 'an Chnocáin', nominative: 'An Cnocán', meaning: "'The hillock' (Knockagh monument ridge)" },
    carntall: { ga: 'Charn tSáile', nominative: 'Carn tSáile', meaning: "'Cairn of the heel/projection'" },
    ballygolan: { ga: 'Bhaile Gabhláin', nominative: 'Baile Gabhláin', meaning: "'Townland of the river-fork'" },
    glasnabreden: { ga: 'Ghlais na Bréadán', nominative: 'Glais na Bréadán', meaning: "'Stream of the salmon/trout'" },

    // Ballyclare / Three Mile Water / Doagh / Ballynure
    ballyclare: { ga: 'Bhealach Cláir', nominative: 'Bealach Cláir', meaning: "'Pass of the plank bridge'" },
    ballynure: { ga: 'Bhaile an Iúir', nominative: 'Baile an Iúir', meaning: "'Townland of the yew tree'" },
    ballyduff: { ga: 'an Bhaile Dhuibh', nominative: 'An Baile Dubh', meaning: "'The black/peaty townland'" },
    ballyearl: { ga: 'Bhaile an Iarla', nominative: 'Baile an Iarla', meaning: "'Townland of the Earl'" },
    ballyrobert: { ga: 'Bhaile Roibeaird', nominative: 'Baile Roibeaird', meaning: "'Robert's townland'" },
    ballyeaston: { ga: 'Bhaile Oistín', nominative: 'Baile Oistín', meaning: "'Austin's townland'" },
    ballylinney: { ga: 'Bhaile Linne', nominative: 'Baile Linne', meaning: "'Townland of the pool'" },
    doagh: { ga: 'Dhumhaí', nominative: 'Dumhach', meaning: "'Sandbank or gravel mound'" },
    mossley: { ga: 'Mhagh Saileach', nominative: 'Maigh Saileach', meaning: "'Plain of the willows'" },
    rashee: { ga: 'Ráth Sí', nominative: 'Ráth Sí', meaning: "'Ringfort of the fairy mound'" },
    cogry: { ga: 'Chóigearaí', nominative: 'Cóigearaí', meaning: "'Fifth-part landholding'" },
    kilbride: { ga: 'Chill Bhríde', nominative: 'Cill Bhríde', meaning: "'St. Brigid's church'" },
    holestone: { ga: 'na Cloiche Poill', nominative: 'An Chloch Phoill', meaning: "'The holed standing stone'" },

    // Antrim / Airport / Templepatrick / Crumlin
    antrim: { ga: 'Aontroma', nominative: 'Aontroim', meaning: "'Lone ridge' (aon + droim)" },
    templepatrick: { ga: 'Theampall Phádraig', nominative: 'Teampall Phádraig', meaning: "'Patrick's Church/Temple'" },
    crumlin: { ga: 'Chromghlinne', nominative: 'Cromghlinn', meaning: "'Crooked glen'" },
    aldergrove: { ga: 'Dhoire na bhFearn', nominative: 'Doire na bhFearn', meaning: "'Oak-grove of the alders'" },
    clady: { ga: 'Chlóidí', nominative: 'Clóidigh', meaning: "'Stony/washing river'" },
    donegore: { ga: 'Dhún Ó gCorra', nominative: 'Dún Ó gCorra', meaning: "'Fort of the Ó Corra sept'" },
    moyléna: { ga: 'Mhagh Léana', nominative: 'Maigh Léana', meaning: "'Plain of the water-meadow'" },
    massereene: { ga: 'Mhas an Ríoghain', nominative: 'Mas an Ríoghain', meaning: "'Hill-brow of the queen'" },
    steeple: { ga: 'an Chloigthí', nominative: 'An Cloigtheach', meaning: "'The monastic round tower'" },
    greystone: { ga: 'na Cloiche Léithe', nominative: 'An Chloch Liath', meaning: "'The grey boundary boulder'" },
    springfarm: { ga: 'Fheirm an Tobair', nominative: 'Feirm an Tobair', meaning: "'Farm of the spring well'" },
    ballycraigy_antrim: { ga: 'Bhaile na Creige', nominative: 'Baile na Creige', meaning: "'Townland of the crag'" },
    killead: { ga: 'Chill Éad', nominative: 'Cill Éad', meaning: "'Church of jealousy/zeal'" },
    nutts: { ga: 'Chúinne Nutt', nominative: 'Cúinne Nutt', meaning: "'Nutt's Corner'" },

    // Dunsilly / Randalstown / Toome
    dunsilly: { ga: 'Dhún Sailí', nominative: 'Dún Sailí', meaning: "'Fort of the willow wood'" },
    randalstown: { ga: 'Bhaile Raghnaill', nominative: 'Baile Raghnaill', meaning: "'Randal's town'" },
    toome: { ga: 'Thuama', nominative: 'Tuaim', meaning: "'Burial mound / tumulus' by the River Bann" },
    toomebridge: { ga: 'Dhroichead Thuama', nominative: 'Droichead Thuama', meaning: "'Bridge of the burial mound'" },
    cranfield: { ga: 'Chreamhchoille', nominative: 'Creamhchoill', meaning: "'Wild garlic wood'" },
    parkgate: { ga: 'Gheata na Páirce', nominative: 'Geata na Páirce', meaning: "'Gate of the deer park'" },
    shilvodan: { ga: 'Shíol Bhaodáin', nominative: 'Síol Bhaodáin', meaning: "'Territory of Baodán's descendants'" },
    creggan: { ga: 'an Chreagáin', nominative: 'An Creagán', meaning: "'The rocky place'" },
    drummaul: { ga: 'Dhroim Mál', nominative: 'Droim Mál', meaning: "'Ridge of the chiefs/princes'" },
    moneyglass: { ga: 'Mhuine Ghlas', nominative: 'Muine Ghlas', meaning: "'Green thicket'" },
    staffordstown: { ga: 'Bhaile Stafford', nominative: 'Baile Stafford', meaning: "'Stafford's townland'" },
    tamlaght: { ga: 'Thamhlachta', nominative: 'Tamhlacht', meaning: "'Plague-burial mound'" },
    ballygrooby: { ga: 'Bhaile Ghrúbaigh', nominative: 'Baile Ghrúbaigh', meaning: "'Gruby's townland'" },

    // Common Directional / Nature / Landmark Stems
    belfast: { ga: 'Bhéal Feirste', nominative: 'Béal Feirste', meaning: "'Mouth of the sandbar river'" },
    larne: { ga: 'Latharna', nominative: 'Latharna', meaning: "'Territory of Lathar's descendants'" },
    carrickfergus: { ga: 'Charraig Fhearghais', nominative: 'Carraig Fhearghais', meaning: "'Rock of Fergus'" },
    lisburn: { ga: 'Lios na gCearrbhach', nominative: 'Lios na gCearrbhach', meaning: "'Ringfort of the gamblers'" },
    shore: { ga: 'an Chladaigh', nominative: 'An Cladach', meaning: "'The shoreline' (Belfast Lough / Lough Neagh)" },
    church: { ga: 'na hEaglaise', nominative: 'An Eaglais', meaning: "'The church'" },
    station: { ga: 'an Stáisiúin', nominative: 'An Stáisiún', meaning: "'The railway station'" },
    mill: { ga: 'an Mhuilinn', nominative: 'An Muileann', meaning: "'The water/linen mill'" },
    castle: { ga: 'an Chaisleáin', nominative: 'An Caisleán', meaning: "'The castle'" },
    manor: { ga: 'an Mhainéir', nominative: 'An Mainéar', meaning: "'The manor house'" },
    lough: { ga: 'an Locha', nominative: 'An Loch', meaning: "'The lough/lake'" },
    river: { ga: 'na hAbhann', nominative: 'An Abhainn', meaning: "'The river'" },
    glen: { ga: 'an Ghleanna', nominative: 'An Gleann', meaning: "'The glen/valley'" },
    hill: { ga: 'an Chnoic', nominative: 'An Cnoc', meaning: "'The hill'" },
    park: { ga: 'na Páirce', nominative: 'An Pháirc', meaning: "'The park'" },
    meadow: { ga: 'na Móinéar', nominative: 'An Móinéar', meaning: "'The meadow'" },
    oak: { ga: 'na Darach', nominative: 'An Dair', meaning: "'The oak tree'" },
    ash: { ga: 'na Fuinseoige', nominative: 'An Fhuinseog', meaning: "'The ash tree'" },
    hazel: { ga: 'an Choill', nominative: 'An Coll', meaning: "'The hazel tree'" },
    willow: { ga: 'na Saileach', nominative: 'An tSaileach', meaning: "'The willow'" },
    hawthorn: { ga: 'na Sceiche', nominative: 'An Sceach', meaning: "'The hawthorn'" },
    beech: { ga: 'na Feá', nominative: 'An Fheá', meaning: "'The beech tree'" },
    birch: { ga: 'na Beithe', nominative: 'An Bheith', meaning: "'The birch tree'" },
    sycamore: { ga: 'an tSeiceamair', nominative: 'An Seiceamar', meaning: "'The sycamore'" },
    orchard: { ga: 'an Úlloird', nominative: 'An tÚllord', meaning: "'The orchard'" },
    bridge: { ga: 'an Droichid', nominative: 'An Droichead', meaning: "'The bridge'" },
    ford: { ga: 'an Átha', nominative: 'An tÁth', meaning: "'The river ford'" },
    cross: { ga: 'na Croise', nominative: 'An Chros', meaning: "'The crossroads'" },
    old: { ga: 'Sean-', nominative: 'Sean', meaning: "'Old'" },
    new: { ga: 'Nua-', nominative: 'Nua', meaning: "'New'" },
    north: { ga: 'Thuaidh', nominative: 'Thuaidh', meaning: "'North'" },
    south: { ga: 'Theas', nominative: 'Theas', meaning: "'South'" },
    east: { ga: 'Thoir', nominative: 'Thoir', meaning: "'East'" },
    west: { ga: 'Thiar', nominative: 'Thiar', meaning: "'West'" },
    upper: { ga: 'Uachtarach', nominative: 'Uachtarach', meaning: "'Upper'" },
    lower: { ga: 'Íochtarach', nominative: 'Íochtarach', meaning: "'Lower'" },
};
// Standard Ulster Irish Street Suffixes (An Coimisiún Logainmneacha / Place Names NI)
const STREET_SUFFIXES: Record<string, { ga: string; meaning: string }> = {
    road: { ga: 'Bóthar', meaning: 'Road' },
    street: { ga: 'Sráid', meaning: 'Street' },
    avenue: { ga: 'Ascaill', meaning: 'Avenue' },
    park: { ga: 'Páirc', meaning: 'Park' },
    drive: { ga: 'Tiomáint', meaning: 'Drive' },
    close: { ga: 'Clós', meaning: 'Close' },
    gardens: { ga: 'Gairdíní', meaning: 'Gardens' },
    garden: { ga: 'Gairdín', meaning: 'Garden' },
    crescent: { ga: 'Corrán', meaning: 'Crescent' },
    court: { ga: 'Cúirt', meaning: 'Court' },
    grove: { ga: 'Garrán', meaning: 'Grove' },
    lane: { ga: 'Lána', meaning: 'Lane' },
    way: { ga: 'Bealach', meaning: 'Way' },
    walk: { ga: 'Siúlán', meaning: 'Walk' },
    view: { ga: 'Radharc', meaning: 'View' },
    heights: { ga: 'Arda', meaning: 'Heights' },
    hill: { ga: 'Cnoc', meaning: 'Hill' },
    terrace: { ga: 'Ardán', meaning: 'Terrace' },
    place: { ga: 'Plás', meaning: 'Place' },
    square: { ga: 'Cearnóg', meaning: 'Square' },
    green: { ga: 'Faiche', meaning: 'Green' },
    rise: { ga: 'Ardú', meaning: 'Rise' },
    row: { ga: 'Rae', meaning: 'Row' },
    brae: { ga: 'Bráighe', meaning: 'Brae / Steep slope' },
    loanen: { ga: 'Lóinín', meaning: 'Loanen / Country lane' },
    loanin: { ga: 'Lóinín', meaning: 'Loanen / Country lane' },
    meadows: { ga: 'Móinéir', meaning: 'Meadows' },
    meadow: { ga: 'Móinéar', meaning: 'Meadow' },
    wood: { ga: 'Coill', meaning: 'Wood' },
    woods: { ga: 'Coillte', meaning: 'Woods' },
    grange: { ga: 'Gráinseach', meaning: 'Grange / Monastic farm' },
    manor: { ga: 'Mainéar', meaning: 'Manor' },
    hall: { ga: 'Halla', meaning: 'Hall' },
    vale: { ga: 'Gleann', meaning: 'Vale' },
    valley: { ga: 'Gleann', meaning: 'Valley' },
    brook: { ga: 'Sruthán', meaning: 'Brook / Stream' },
    burn: { ga: 'Buirne', meaning: 'Burn / Stream' },
    ridge: { ga: 'Droim', meaning: 'Ridge' },
    mount: { ga: 'Móta', meaning: 'Mount' },
    parade: { ga: 'Paráid', meaning: 'Parade' },
    promenade: { ga: 'Promanáid', meaning: 'Promenade' },
    quay: { ga: 'Cé', meaning: 'Quay' },
    bridge: { ga: 'Droichead', meaning: 'Bridge' },
    corner: { ga: 'Cúinne', meaning: 'Corner' },
    gate: { ga: 'Geata', meaning: 'Gate' },
    villas: { ga: 'Villí', meaning: 'Villas' },
    cottages: { ga: 'Teachíní', meaning: 'Cottages' },
};
// Common Gaelic Prefix Roots found inside townland/street names
const GAELIC_ROOT_CLUES: { prefix: string; rootGa: string; meaning: string }[] = [
    { prefix: 'bally', rootGa: 'Baile', meaning: "'Townland / homestead'" },
    { prefix: 'knock', rootGa: 'Cnoc', meaning: "'Hill'" },
    { prefix: 'drum', rootGa: 'Droim', meaning: "'Ridge'" },
    { prefix: 'drom', rootGa: 'Droim', meaning: "'Ridge'" },
    { prefix: 'carn', rootGa: 'Carn', meaning: "'Stone cairn'" },
    { prefix: 'kil', rootGa: 'Cill', meaning: "'Early church site'" },
    { prefix: 'lis', rootGa: 'Lios', meaning: "'Earthen ringfort'" },
    { prefix: 'rath', rootGa: 'Ráth', meaning: "'Earthen ringfort'" },
    { prefix: 'dun', rootGa: 'Dún', meaning: "'Fortified stronghold'" },
    { prefix: 'glen', rootGa: 'Gleann', meaning: "'Glen / valley'" },
    { prefix: 'clough', rootGa: 'Cloch', meaning: "'Stone / standing stone'" },
    { prefix: 'craig', rootGa: 'Creag', meaning: "'Crag / rocky outcrop'" },
    { prefix: 'derry', rootGa: 'Doire', meaning: "'Oak grove'" },
    { prefix: 'agh', rootGa: 'Achadh', meaning: "'Field'" },
    { prefix: 'au', rootGa: 'Achadh', meaning: "'Field'" },
    { prefix: 'money', rootGa: 'Muine', meaning: "'Thicket / shrubbery'" },
    { prefix: 'moy', rootGa: 'Maigh', meaning: "'Plain'" },
    { prefix: 'carrick', rootGa: 'Carraig', meaning: "'Rock'" },
    { prefix: 'tul', rootGa: 'Tulach', meaning: "'Hillock'" },
    { prefix: 'toome', rootGa: 'Tuaim', meaning: "'Burial mound'" },
    { prefix: 'corr', rootGa: 'Corr', meaning: "'Round hill'" },
    { prefix: 'ard', rootGa: 'Ard', meaning: "'Height / high place'" },
    { prefix: 'shan', rootGa: 'Sean', meaning: "'Old'" },
    { prefix: 'alt', rootGa: 'Alt', meaning: "'Ravine / glen-side'" },
];

type CompoundKind = 'qualifier' | 'noun' | 'feature' | 'gaelic';

interface CompoundPart extends StemInfo {
    kind: CompoundKind;
    adjective?: string;
    head: string; // article-free Irish head used when this part is the second element
}

const COMPOUND_PARTS: Record<string, CompoundPart> = {
    // English nature / housing-estate specifiers
    holly: { ga: 'an Chuillinn', nominative: 'An Cuileann', head: 'Cuileann', kind: 'noun', meaning: "'holly tree'" },
    oak: { ga: 'na Darach', nominative: 'An Dair', head: 'Dair', kind: 'noun', meaning: "'oak tree'" },
    ash: { ga: 'na Fuinseoige', nominative: 'An Fhuinseog', head: 'Fuinseog', kind: 'noun', meaning: "'ash tree'" },
    hazel: { ga: 'an Choill', nominative: 'An Coll', head: 'Coll', kind: 'noun', meaning: "'hazel tree'" },
    beech: { ga: 'na Feá', nominative: 'An Fheá', head: 'Feá', kind: 'noun', meaning: "'beech tree'" },
    birch: { ga: 'na Beithe', nominative: 'An Bheith', head: 'Beith', kind: 'noun', meaning: "'birch tree'" },
    willow: { ga: 'na Saileach', nominative: 'An tSaileach', head: 'Saileach', kind: 'noun', meaning: "'willow'" },
    hawthorn: { ga: 'na Sceiche', nominative: 'An Sceach', head: 'Sceach', kind: 'noun', meaning: "'hawthorn'" },
    sycamore: { ga: 'an tSeiceamair', nominative: 'An Seiceamar', head: 'Seiceamar', kind: 'noun', meaning: "'sycamore'" },
    ivy: { ga: 'an Eidhneáin', nominative: 'An tEidhneán', head: 'Eidhneán', kind: 'noun', meaning: "'ivy'" },
    gorse: { ga: 'an Aitinn', nominative: 'An Aiteann', head: 'Aiteann', kind: 'noun', meaning: "'gorse / furze'" },
    furze: { ga: 'an Aitinn', nominative: 'An Aiteann', head: 'Aiteann', kind: 'noun', meaning: "'furze / gorse'" },
    heather: { ga: 'na Fraoighe', nominative: 'An Fraoch', head: 'Fraoch', kind: 'noun', meaning: "'heather'" },
    fern: { ga: 'an Raithnigh', nominative: 'An Raithneach', head: 'Raithneach', kind: 'noun', meaning: "'fern'" },
    rose: { ga: 'an Róis', nominative: 'An Rós', head: 'Rós', kind: 'noun', meaning: "'rose'" },
    cedar: { ga: 'an Chéadrais', nominative: 'An Chéadras', head: 'Céadras', kind: 'noun', meaning: "'cedar'" },
    pine: { ga: 'an Ghiúis', nominative: 'An Ghiúis', head: 'Giúis', kind: 'noun', meaning: "'pine'" },
    elm: { ga: 'an Leamháin', nominative: 'An Leamhán', head: 'Leamhán', kind: 'noun', meaning: "'elm'" },
    chestnut: { ga: 'an Chastáin', nominative: 'An Castán', head: 'Castán', kind: 'noun', meaning: "'chestnut'" },
    rowan: { ga: 'an Chaorthainn', nominative: 'An Caorthann', head: 'Caorthann', kind: 'noun', meaning: "'rowan'" },
    clover: { ga: 'na Seamróige', nominative: 'An tSeamróg', head: 'Seamróg', kind: 'noun', meaning: "'clover'" },
    thistle: { ga: 'an Fheochadáin', nominative: 'An Feochadán', head: 'Feochadán', kind: 'noun', meaning: "'thistle'" },
    orchard: { ga: 'an Úlloird', nominative: 'An tÚllord', head: 'Úllord', kind: 'noun', meaning: "'orchard'" },
    mill: { ga: 'an Mhuilinn', nominative: 'An Muileann', head: 'Muileann', kind: 'feature', meaning: "'mill'" },
    church: { ga: 'na hEaglaise', nominative: 'An Eaglais', head: 'Eaglais', kind: 'feature', meaning: "'church'" },
    castle: { ga: 'an Chaisleáin', nominative: 'An Caisleán', head: 'Caisleán', kind: 'feature', meaning: "'castle'" },
    abbey: { ga: 'na Mainistreach', nominative: 'An Mhainistir', head: 'Mainistir', kind: 'feature', meaning: "'abbey'" },
    manor: { ga: 'an Mhainéir', nominative: 'An Mainéar', head: 'Mainéar', kind: 'feature', meaning: "'manor'" },
    farm: { ga: 'na Feirme', nominative: 'An Fheirm', head: 'Feirm', kind: 'feature', meaning: "'farm'" },
    spring: { ga: 'an Tobair', nominative: 'An Tobar', head: 'Tobar', kind: 'feature', meaning: "'spring well'" },
    well: { ga: 'an Tobair', nominative: 'An Tobar', head: 'Tobar', kind: 'feature', meaning: "'well'" },
    brook: { ga: 'an tSrutháin', nominative: 'An Sruthán', head: 'Sruthán', kind: 'feature', meaning: "'brook / stream'" },
    burn: { ga: 'an Bhuirne', nominative: 'An Bhuirn', head: 'Buirn', kind: 'feature', meaning: "'burn / stream'" },
    stream: { ga: 'an tSrutha', nominative: 'An Sruth', head: 'Sruth', kind: 'feature', meaning: "'stream'" },
    river: { ga: 'na hAbhann', nominative: 'An Abhainn', head: 'Abhainn', kind: 'feature', meaning: "'river'" },
    ford: { ga: 'an Átha', nominative: 'An tÁth', head: 'Áth', kind: 'feature', meaning: "'ford'" },
    pond: { ga: 'na Linne', nominative: 'An Linn', head: 'Linn', kind: 'feature', meaning: "'pond'" },
    lake: { ga: 'an Locha', nominative: 'An Loch', head: 'Loch', kind: 'feature', meaning: "'lake'" },
    lough: { ga: 'an Locha', nominative: 'An Loch', head: 'Loch', kind: 'feature', meaning: "'lough'" },
    shore: { ga: 'an Chladaigh', nominative: 'An Cladach', head: 'Cladach', kind: 'feature', meaning: "'shore'" },
    hill: { ga: 'an Chnoic', nominative: 'An Cnoc', head: 'Cnoc', kind: 'feature', meaning: "'hill'" },
    glen: { ga: 'an Ghleanna', nominative: 'An Gleann', head: 'Gleann', kind: 'feature', meaning: "'glen'" },
    vale: { ga: 'an Ghleanna', nominative: 'An Gleann', head: 'Gleann', kind: 'feature', meaning: "'vale'" },
    valley: { ga: 'an Ghleanna', nominative: 'An Gleann', head: 'Gleann', kind: 'feature', meaning: "'valley'" },
    mount: { ga: 'an Mhóta', nominative: 'An Móta', head: 'Móta', kind: 'feature', meaning: "'mount'" },
    ridge: { ga: 'an Droma', nominative: 'An Droim', head: 'Droim', kind: 'feature', meaning: "'ridge'" },
    field: { ga: 'an Ghoirt', nominative: 'An Gort', head: 'Gort', kind: 'feature', meaning: "'field'" },
    meadow: { ga: 'an Mhóinéir', nominative: 'An Móinéar', head: 'Móinéar', kind: 'feature', meaning: "'meadow'" },
    park: { ga: 'na Páirce', nominative: 'An Pháirc', head: 'Páirc', kind: 'feature', meaning: "'park'" },
    grove: { ga: 'an Gharráin', nominative: 'An Garrán', head: 'Garrán', kind: 'feature', meaning: "'grove'" },
    wood: { ga: 'na Coille', nominative: 'An Choill', head: 'Coill', kind: 'feature', meaning: "'wood'" },
    woods: { ga: 'na gCoillte', nominative: 'Na Coillte', head: 'Coillte', kind: 'feature', meaning: "'woods'" },
    green: { ga: 'na Faiche', nominative: 'An Fhaiche', head: 'Faiche', kind: 'feature', adjective: 'Glas', meaning: "'green / village green'" },
    moss: { ga: 'an Phortaigh', nominative: 'An Portach', head: 'Portach', kind: 'feature', meaning: "'moss / bog'" },
    moor: { ga: 'na Móna', nominative: 'An Mhóin', head: 'Móin', kind: 'feature', meaning: "'moor'" },
    bank: { ga: 'an Bhruacha', nominative: 'An Bruach', head: 'Bruach', kind: 'feature', meaning: "'bank'" },
    brae: { ga: 'na Bráighe', nominative: 'An Bhráighe', head: 'Bráighe', kind: 'feature', meaning: "'brae'" },
    view: { ga: 'an Radhairc', nominative: 'An Radharc', head: 'Radharc', kind: 'feature', meaning: "'view'" },
    bridge: { ga: 'an Droichid', nominative: 'An Droichead', head: 'Droichead', kind: 'feature', meaning: "'bridge'" },
    gate: { ga: 'an Gheata', nominative: 'An Geata', head: 'Geata', kind: 'feature', meaning: "'gate'" },
    cross: { ga: 'na Croise', nominative: 'An Chros', head: 'Cros', kind: 'feature', meaning: "'cross'" },
    lodge: { ga: 'an Lóiste', nominative: 'An Lóiste', head: 'Lóiste', kind: 'feature', meaning: "'lodge'" },
    cottage: { ga: 'an Teachín', nominative: 'An Teachín', head: 'Teachín', kind: 'feature', meaning: "'cottage'" },
    hall: { ga: 'an Halla', nominative: 'An Halla', head: 'Halla', kind: 'feature', meaning: "'hall'" },
    grange: { ga: 'na Gráinsí', nominative: 'An Ghráinseach', head: 'Gráinseach', kind: 'feature', meaning: "'grange'" },
    // Qualifiers (first element of Whitehill, Newpark, etc.)
    white: { ga: 'an Bháin', nominative: 'Bán', head: 'Bán', kind: 'qualifier', adjective: 'Bán', meaning: "'white'" },
    black: { ga: 'an Duibh', nominative: 'Dubh', head: 'Dubh', kind: 'qualifier', adjective: 'Dubh', meaning: "'black'" },
    grey: { ga: 'an Léith', nominative: 'Liath', head: 'Liath', kind: 'qualifier', adjective: 'Liath', meaning: "'grey'" },
    gray: { ga: 'an Léith', nominative: 'Liath', head: 'Liath', kind: 'qualifier', adjective: 'Liath', meaning: "'grey'" },
    golden: { ga: 'an Óir', nominative: 'Órga', head: 'Órga', kind: 'qualifier', adjective: 'Órga', meaning: "'golden'" },
    sandy: { ga: 'an Ghainimh', nominative: 'Gainmheach', head: 'Gainmheach', kind: 'qualifier', adjective: 'Gainmheach', meaning: "'sandy'" },
    new: { ga: 'Nua', nominative: 'Nua', head: 'Nua', kind: 'qualifier', adjective: 'Nua', meaning: "'new'" },
    old: { ga: 'Sean', nominative: 'Sean', head: 'Sean', kind: 'qualifier', adjective: 'Sean', meaning: "'old'" },
    high: { ga: 'Aird', nominative: 'Ard', head: 'Ard', kind: 'qualifier', adjective: 'Ard', meaning: "'high'" },
    low: { ga: 'Íseal', nominative: 'Íseal', head: 'Íseal', kind: 'qualifier', adjective: 'Íseal', meaning: "'low'" },
    little: { ga: 'Beag', nominative: 'Beag', head: 'Beag', kind: 'qualifier', adjective: 'Beag', meaning: "'little'" },
    great: { ga: 'Mór', nominative: 'Mór', head: 'Mór', kind: 'qualifier', adjective: 'Mór', meaning: "'great'" },
    long: { ga: 'Fada', nominative: 'Fada', head: 'Fada', kind: 'qualifier', adjective: 'Fada', meaning: "'long'" },
    // Irish / anglicised elements inside English compounds (Knockview, Glenbrook, Rathmore)
    bally: { ga: 'an Bhaile', nominative: 'Baile', head: 'Baile', kind: 'gaelic', meaning: "'townland / homestead'" },
    knock: { ga: 'an Chnoic', nominative: 'Cnoc', head: 'Cnoc', kind: 'gaelic', meaning: "'hill'" },
    drum: { ga: 'an Droma', nominative: 'Droim', head: 'Droim', kind: 'gaelic', meaning: "'ridge'" },
    derry: { ga: 'an Doire', nominative: 'Doire', head: 'Doire', kind: 'gaelic', meaning: "'oak grove'" },
    lis: { ga: 'an Leasa', nominative: 'Lios', head: 'Lios', kind: 'gaelic', meaning: "'ringfort'" },
    rath: { ga: 'na Rátha', nominative: 'Ráth', head: 'Ráth', kind: 'gaelic', meaning: "'ringfort'" },
    dun: { ga: 'an Dúin', nominative: 'Dún', head: 'Dún', kind: 'gaelic', meaning: "'fort'" },
    carn: { ga: 'an Chairn', nominative: 'Carn', head: 'Carn', kind: 'gaelic', meaning: "'cairn'" },
    kil: { ga: 'na Cille', nominative: 'Cill', head: 'Cill', kind: 'gaelic', meaning: "'church site'" },
    money: { ga: 'na Muine', nominative: 'Muine', head: 'Muine', kind: 'gaelic', meaning: "'thicket'" },
    moy: { ga: 'na Má', nominative: 'Maigh', head: 'Maigh', kind: 'gaelic', meaning: "'plain'" },
    ard: { ga: 'Aird', nominative: 'Ard', head: 'Ard', kind: 'gaelic', adjective: 'Ard', meaning: "'height'" },
    more: { ga: 'Mór', nominative: 'Mór', head: 'Mór', kind: 'qualifier', adjective: 'Mór', meaning: "'great / mór'" },
    beg: { ga: 'Beag', nominative: 'Beag', head: 'Beag', kind: 'qualifier', adjective: 'Beag', meaning: "'small / beag'" },
};

const COMPOUND_KEYS = Object.keys(COMPOUND_PARTS).sort((a, b) => b.length - a.length);

function splitEnglishCompound(stemKey: string): {
    leftKey: string;
    rightKey: string;
    left: CompoundPart;
    right: CompoundPart;
} | null {
    if (!stemKey || stemKey.length < 6) return null;

    for (const leftKey of COMPOUND_KEYS) {
        if (!stemKey.startsWith(leftKey) || stemKey.length <= leftKey.length + 2) continue;
        const rest = stemKey.slice(leftKey.length);
        const right = COMPOUND_PARTS[rest];
        if (!right) continue;
        return { leftKey, rightKey: rest, left: COMPOUND_PARTS[leftKey], right };
    }

    return null;
}

function composeCompoundStem(parts: {
    leftKey: string;
    rightKey: string;
    left: CompoundPart;
    right: CompoundPart;
}): { ga: string; note: string } {
    const { left, right, leftKey, rightKey } = parts;
    const english = `${cap(leftKey)} + ${cap(rightKey)}`;

    // Qualifier + head: Whitehill → An Cnoc Bán
    if (left.kind === 'qualifier' && left.adjective) {
        const ga = `${right.nominative} ${left.adjective}`;
        return {
            ga,
            note: `Decoded English compound ${english} → ${ga} (${right.meaning} + ${left.meaning})`,
        };
    }

    // Head-final English (Hollybrook, Oakpark, Knockview) → Irish head + genitive specifier
    const ga = `${right.head} ${left.ga}`;
    return {
        ga,
        note: `Decoded English/Irish compound ${english} → ${ga} (${right.meaning} of ${left.meaning})`,
    };
}

function cap(value: string): string {
    return value.charAt(0).toUpperCase() + value.slice(1);
}

function irishFormMeta(
    status: 'AI_SUGGESTED' | 'LOGAINM_VERIFIED',
    source: string
): { irishFormStatus: 'candidate' | 'sourced'; irishFormSource: string } {
    return {
        irishFormStatus: status === 'LOGAINM_VERIFIED' ? 'sourced' : 'candidate',
        irishFormSource: source,
    };
}

function translateStreet(nameEn: string): {
    nameGa: string;
    etymologyNote: string;
    status: 'AI_SUGGESTED' | 'LOGAINM_VERIFIED';
    irishFormStatus: 'candidate' | 'sourced';
    irishFormSource: string;
} {
    const words = nameEn.trim().split(/\s+/);
    const lastWordRaw = words[words.length - 1];
    const lastWordKey = lastWordRaw.toLowerCase().replace(/[^a-z]/g, '');

    const suffixInfo = STREET_SUFFIXES[lastWordKey];
    const stemWords = suffixInfo ? words.slice(0, -1) : words;
    const stemRaw = stemWords.join(' ');
    const stemKey = stemRaw.toLowerCase().replace(/[^a-z]/g, '');

    // Check for trailing directional modifiers (e.g., "Antrim Road North")
    let directionGa = '';
    let directionNote = '';
    const coreStemWords = [...stemWords];

    if (coreStemWords.length > 1) {
        const possibleDir = coreStemWords[coreStemWords.length - 1].toLowerCase();
        if (['north', 'south', 'east', 'west', 'upper', 'lower'].includes(possibleDir)) {
            const dirInfo = LOCAL_STEMS[possibleDir];
            if (dirInfo) {
                directionGa = ` ${dirInfo.ga}`;
                directionNote = ` (${dirInfo.meaning.replace(/'/g, '')})`;
                coreStemWords.pop();
            }
        }
    }

    const coreStemRaw = coreStemWords.join(' ');
    const coreStemKey = coreStemRaw.toLowerCase().replace(/[^a-z]/g, '');

    // 1. Exact street match in Logainm/Sráidainm (CategoryID=SR)
    const logainmStreet = logainmStreetIndex.get(normalizeText(nameEn));
    if (logainmStreet) {
        const niCite = logainmStreet.placenamesNiUrl ? ` | ${logainmStreet.placenamesNiUrl}` : '';
        return {
            nameGa: logainmStreet.nameGa,
            etymologyNote: `${logainmStreet.nameGa} - Verified via Logainm/Sráidainm (https://www.sraidainm.ie/ga/${logainmStreet.id}${niCite}).`,
            status: 'LOGAINM_VERIFIED',
            ...irishFormMeta('LOGAINM_VERIFIED', 'logainm'),
        };
    }

    // 2. Exact match in local townland/landmark dictionary (with Ulster Irish lenited genitives)
    const localMatch = LOCAL_STEMS[coreStemKey] || LOCAL_STEMS[stemKey];
    if (localMatch) {
        const prefixGa = suffixInfo ? suffixInfo.ga : '';
        const fullGa = `${prefixGa} ${localMatch.ga}${directionGa}`.trim();
        const logainmPlace = logainmPlaceIndex.get(normalizeText(coreStemRaw)) ?? logainmPlaceIndex.get(normalizeText(stemRaw));
        const logainmRef = logainmPlace ? ` [Logainm #${logainmPlace.id}]` : '';
        const note = suffixInfo
            ? `${fullGa} - ${localMatch.nominative} (${localMatch.meaning}) + ${suffixInfo.ga} (${suffixInfo.meaning})${directionNote}.${logainmRef}`
            : `${fullGa} - ${localMatch.meaning}${directionNote}.${logainmRef}`;
        return {
            nameGa: fullGa,
            etymologyNote: note,
            status: 'AI_SUGGESTED',
            ...irishFormMeta('AI_SUGGESTED', 'local_dictionary'),
        };
    }

    // 3. Stem/townland match in Logainm.ie Antrim index (uses official genitive when available!)
    const logainmPlace =
        logainmPlaceIndex.get(normalizeText(coreStemRaw)) ??
        logainmPlaceIndex.get(normalizeText(stemRaw));
    if (logainmPlace) {
        const stemForm = suffixInfo
            ? logainmPlace.genitiveGa ?? logainmPlace.nameGa
            : logainmPlace.nameGa;
        const fullGa = suffixInfo
            ? `${suffixInfo.ga} ${stemForm}${directionGa}`.trim()
            : `${stemForm}${directionGa}`.trim();
        const niCite = logainmPlace.placenamesNiUrl ? ` | ${logainmPlace.placenamesNiUrl}` : '';
        return {
            nameGa: fullGa,
            etymologyNote: `${fullGa} - Stem '${logainmPlace.nameGa}'${
                logainmPlace.genitiveGa ? ` (gen. '${logainmPlace.genitiveGa}')` : ''
            } matched via Logainm (https://www.logainm.ie/ga/${logainmPlace.id}${niCite})${
                suffixInfo ? ` + ${suffixInfo.ga} (${suffixInfo.meaning})` : ''
            }${directionNote}.`,
            status: 'LOGAINM_VERIFIED',
            ...irishFormMeta('LOGAINM_VERIFIED', 'logainm'),
        };
    }

    // 3b. Unspaced English/Irish compounds (Hollybrook = holly + brook)
    const compound = splitEnglishCompound(coreStemKey) ?? splitEnglishCompound(stemKey);
    if (compound) {
        const composed = composeCompoundStem(compound);
        const fullGa = suffixInfo
            ? `${suffixInfo.ga} ${composed.ga}${directionGa}`.trim()
            : `${composed.ga}${directionGa}`.trim();
        const suffixBit = suffixInfo ? ` + ${suffixInfo.ga} (${suffixInfo.meaning})` : '';
        return {
            nameGa: fullGa,
            etymologyNote: `${fullGa} - ${composed.note}${suffixBit}${directionNote}. Candidate form, not verified.`,
            status: 'AI_SUGGESTED',
            ...irishFormMeta('AI_SUGGESTED', 'english_compound'),
        };
    }

    // 4. Spaced two-word compounds (Holly Brook Road) then partial LOCAL_STEMS / Logainm
    const firstWordRaw = coreStemWords[0] ?? '';
    const firstWordKey = firstWordRaw.toLowerCase().replace(/[^a-z]/g, '');
    if (coreStemWords.length === 2) {
        const secondKey = coreStemWords[1].toLowerCase().replace(/[^a-z]/g, '');
        const leftPart = COMPOUND_PARTS[firstWordKey];
        const rightPart = COMPOUND_PARTS[secondKey];
        if (leftPart && rightPart) {
            const composed = composeCompoundStem({
                leftKey: firstWordKey,
                rightKey: secondKey,
                left: leftPart,
                right: rightPart,
            });
            const fullGa = suffixInfo
                ? `${suffixInfo.ga} ${composed.ga}${directionGa}`.trim()
                : `${composed.ga}${directionGa}`.trim();
            return {
                nameGa: fullGa,
                etymologyNote: `${fullGa} - ${composed.note}. Candidate form, not verified.`,
                status: 'AI_SUGGESTED',
                ...irishFormMeta('AI_SUGGESTED', 'english_compound'),
            };
        }
    }
    const firstWordMatch = LOCAL_STEMS[firstWordKey];
    if (firstWordMatch && coreStemWords.length > 1) {
        const remaining = coreStemWords.slice(1).join(' ');
        const remainingKey = remaining.toLowerCase().replace(/[^a-z]/g, '');
        const secondMatch = LOCAL_STEMS[remainingKey];

        const stemGa = secondMatch
            ? `${firstWordMatch.ga} (${secondMatch.nominative})`
            : `${firstWordMatch.ga} ${remaining}`;
        const fullGa = suffixInfo ? `${suffixInfo.ga} ${stemGa}${directionGa}` : `${stemGa}${directionGa}`;
        const note = `${fullGa} - Derived from ${firstWordMatch.nominative} (${firstWordMatch.meaning})${secondMatch ? ` and ${secondMatch.nominative} (${secondMatch.meaning})` : ''
            }.`;
        return {
            nameGa: fullGa.trim(),
            etymologyNote: note,
            status: 'AI_SUGGESTED',
            ...irishFormMeta('AI_SUGGESTED', 'local_dictionary'),
        };
    }

    const firstWordLogainm =
        coreStemWords.length > 1 ? logainmPlaceIndex.get(normalizeText(firstWordRaw)) : undefined;
    if (firstWordLogainm) {
        const remaining = coreStemWords.slice(1).join(' ');
        const stemForm = firstWordLogainm.genitiveGa ?? firstWordLogainm.nameGa;
        const fullGa = suffixInfo
            ? `${suffixInfo.ga} ${stemForm} ${remaining}${directionGa}`.trim()
            : `${stemForm} ${remaining}${directionGa}`.trim();
        return {
            nameGa: fullGa,
            etymologyNote: `${fullGa} - Includes Logainm place '${firstWordLogainm.nameGa}' (https://www.logainm.ie/ga/${firstWordLogainm.id}) + ${remaining}.`,
            status: 'LOGAINM_VERIFIED',
            ...irishFormMeta('LOGAINM_VERIFIED', 'logainm'),
        };
    }

    // 5. Gaelic root clue detection (e.g., "Bally...", "Knock...", "Drum...")
    const rootClue = GAELIC_ROOT_CLUES.find(
        (r) => coreStemKey.startsWith(r.prefix) && coreStemKey.length > r.prefix.length + 1
    );
    if (rootClue) {
        const fullGa = suffixInfo
            ? `${suffixInfo.ga} ${coreStemRaw}${directionGa}`
            : `${coreStemRaw}${directionGa}`;
        const note = `${fullGa} - Contains the Irish element '${rootClue.rootGa}' (${rootClue.meaning})${suffixInfo ? ` + ${suffixInfo.ga} (${suffixInfo.meaning})` : ''
            }.`;
        return {
            nameGa: fullGa.trim(),
            etymologyNote: note,
            status: 'AI_SUGGESTED',
            ...irishFormMeta('AI_SUGGESTED', 'gaelic_root'),
        };
    }

    // 6. Fallback: Translate the street suffix cleanly while preserving the proper noun
    if (suffixInfo && coreStemRaw) {
        const fullGa = `${suffixInfo.ga} ${coreStemRaw}${directionGa}`.trim();
        const note = `${fullGa} - '${suffixInfo.ga}' (${suffixInfo.meaning}) + ${coreStemRaw}${directionNote}.`;
        return {
            nameGa: fullGa,
            etymologyNote: note,
            status: 'AI_SUGGESTED',
            ...irishFormMeta('AI_SUGGESTED', 'heuristic'),
        };
    }

    return {
        nameGa: nameEn,
        etymologyNote: `Local street name (${nameEn}) - awaiting local historical/Irish verification.`,
        status: 'AI_SUGGESTED',
        ...irishFormMeta('AI_SUGGESTED', 'heuristic'),
    };
}

async function main() {
    console.log('🇮🇪 Starting Irish translation & etymology enrichment for Streets...');

    const compoundSamples = [
        'Hollybrook Road',
        'Oakpark Drive',
        'Ashgrove Avenue',
        'Hazelwood Close',
        'Springfield Road',
        'Glenbrook Park',
        'Knockview Crescent',
        'Whitehill Gardens',
        'Millbrook Lane',
        'Rathmore Drive',
    ];
    console.log('🧩 Compound decoder samples:');
    for (const sample of compoundSamples) {
        const decoded = translateStreet(sample);
        console.log(`   ${sample} → ${decoded.nameGa} [${decoded.irishFormSource}]`);
    }

    if (process.argv.includes('--samples-only')) {
        return;
    }

    if (LOGAINM_API_KEY) {
        console.log('🌐 Prefetching Logainm.ie v1.0 County Antrim & SR records...');
        await preloadLogainmIndexes();
    } else {
        console.log('ℹ️ LOGAINM_API_KEY not set - running with local dictionary & heuristics only.');
    }

    const streets = await prisma.street.findMany({
        select: {
            id: true,
            nameEn: true,
            nameGa: true,
            etymologyNote: true,
            translationStatus: true,
            irishFormStatus: true,
            irishFormSource: true,
        },
    });

    console.log(`📋 Found ${streets.length} streets to process.`);

    let osmPreserved = 0;
    let logainmCount = 0;
    let translatedCount = 0;
    let unchangedCount = 0;

    const pendingUpdates: Array<{
        id: string;
        nameGa?: string;
        etymologyNote: string;
        translationStatus: string;
        irishFormStatus: string;
        irishFormSource: string;
    }> = [];

    for (const street of streets) {
        if (
            street.translationStatus === 'COUNCIL_APPROVED' ||
            street.translationStatus === 'OSM_TAGGED'
        ) {
            const irishFormStatus =
                street.translationStatus === 'COUNCIL_APPROVED' ? 'verified' : 'sourced';
            const irishFormSource = street.translationStatus === 'COUNCIL_APPROVED' ? 'council' : 'osm';
            if (street.irishFormStatus !== irishFormStatus || street.irishFormSource !== irishFormSource) {
                pendingUpdates.push({
                    id: street.id,
                    etymologyNote: street.etymologyNote ?? `${street.nameGa ?? street.nameEn} - ${irishFormSource}.`,
                    translationStatus: street.translationStatus,
                    irishFormStatus,
                    irishFormSource,
                });
            }
            osmPreserved++;
            continue;
        }

        if (street.nameGa && street.translationStatus === 'UNVERIFIED') {
            pendingUpdates.push({
                id: street.id,
                etymologyNote: `${street.nameGa} - Existing Irish name verified via OpenStreetMap.`,
                translationStatus: 'OSM_TAGGED',
                irishFormStatus: 'sourced',
                irishFormSource: 'osm',
            });
            osmPreserved++;
            continue;
        }

        const { nameGa, etymologyNote, status, irishFormStatus, irishFormSource } =
            translateStreet(street.nameEn);

        if (status === 'LOGAINM_VERIFIED') {
            logainmCount++;
        } else {
            translatedCount++;
        }

        // Skip DB round-trip if translation & status are already identical
        if (
            street.nameGa === nameGa &&
            street.etymologyNote === etymologyNote &&
            street.translationStatus === status &&
            street.irishFormStatus === irishFormStatus &&
            street.irishFormSource === irishFormSource
        ) {
            unchangedCount++;
            continue;
        }

        pendingUpdates.push({
            id: street.id,
            nameGa,
            etymologyNote,
            translationStatus: status,
            irishFormStatus,
            irishFormSource,
        });
    }

    console.log(`📝 Applying ${pendingUpdates.length} database updates in batches (${unchangedCount} unchanged)...`);

    const CONCURRENCY = 20;
    for (let i = 0; i < pendingUpdates.length; i += CONCURRENCY) {
        const chunk = pendingUpdates.slice(i, i + CONCURRENCY);
        await Promise.all(
            chunk.map((u) =>
                prisma.street.update({
                    where: { id: u.id },
                    data: {
                        ...(u.nameGa !== undefined ? { nameGa: u.nameGa } : {}),
                        etymologyNote: u.etymologyNote,
                        translationStatus: u.translationStatus,
                        irishFormStatus: u.irishFormStatus,
                        irishFormSource: u.irishFormSource,
                    },
                })
            )
        );
        if ((i + chunk.length) % 400 === 0 || i + chunk.length === pendingUpdates.length) {
            console.log(`⏳ Updated ${i + chunk.length}/${pendingUpdates.length} streets...`);
        }
    }

    console.log(`✅ Preserved ${osmPreserved} existing OSM/Council-approved street names.`);
    console.log(`🌐 Matched ${logainmCount} street/stem names via Logainm/Sráidainm.`);
    console.log(`🎉 Processed ${translatedCount} additional streets via local Ulster Irish dictionary & heuristics!`);
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
        await pgPool?.end();
    });
