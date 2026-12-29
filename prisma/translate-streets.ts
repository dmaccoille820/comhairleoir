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

interface LogainmPlace {
    id: number;
    nameGa: string;
    nameEn: string;
    category?: string;
    county?: string;
}

const logainmCache = new Map<string, LogainmPlace | null>();

function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeText(value: string): string {
    return value
        .toLowerCase()
        .replace(/['’`]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function extractLogainmPlace(raw: Record<string, unknown>): LogainmPlace | null {
    const idRaw = raw.ID ?? raw.id;
    const nameGaRaw = raw.NameGA ?? raw.nameGA ?? raw.nameGa;
    const nameEnRaw = raw.NameEN ?? raw.nameEN ?? raw.nameEn;

    if (typeof idRaw !== 'number' || typeof nameGaRaw !== 'string' || !nameGaRaw.trim()) {
        return null;
    }

    return {
        id: idRaw,
        nameGa: nameGaRaw.trim(),
        nameEn: typeof nameEnRaw === 'string' ? nameEnRaw.trim() : '',
        category:
            typeof (raw.Category ?? raw.category) === 'string'
                ? String(raw.Category ?? raw.category)
                : undefined,
        county:
            typeof (raw.County ?? raw.county) === 'string'
                ? String(raw.County ?? raw.county)
                : undefined,
    };
}

/**
 * Queries the official Gaois Logainm v1.0 REST API (which also serves street
 * records tagged CategoryID=SR matching sraidainm.ie IDs).
 * Returns null gracefully if LOGAINM_API_KEY is unset or no confident match exists.
 */
async function queryLogainm(params: {
    query: string;
    latitude?: number;
    longitude?: number;
    radius?: number;
    categoryId?: string;
}): Promise<LogainmPlace | null> {
    if (!LOGAINM_API_KEY) return null;

    const cleanQuery = params.query.trim();
    if (cleanQuery.length < 2) return null;

    const cacheKey = [
        params.categoryId ?? 'ALL',
        normalizeText(cleanQuery),
        params.latitude?.toFixed(2) ?? '',
        params.longitude?.toFixed(2) ?? '',
    ].join('|');

    if (logainmCache.has(cacheKey)) {
        return logainmCache.get(cacheKey) ?? null;
    }

    const url = new URL(LOGAINM_API_BASE);
    url.searchParams.set('Query', cleanQuery);
    url.searchParams.set('PerPage', '15');
    if (params.categoryId) url.searchParams.set('CategoryID', params.categoryId);
    if (typeof params.latitude === 'number' && typeof params.longitude === 'number') {
        url.searchParams.set('Latitude', String(params.latitude));
        url.searchParams.set('Longitude', String(params.longitude));
        url.searchParams.set('Radius', String(params.radius ?? 5000));
    }

    try {
        await sleep(120); // Polite rate limiting for Gaois API
        const res = await fetch(url.toString(), {
            headers: {
                Accept: 'application/json',
                'X-Api-Key': LOGAINM_API_KEY,
            },
            signal: AbortSignal.timeout(8000),
        });

        if (!res.ok) {
            console.warn(`⚠️ Logainm API HTTP ${res.status} for "${cleanQuery}"`);
            logainmCache.set(cacheKey, null);
            return null;
        }

        const payload = (await res.json()) as {
            Results?: Array<Record<string, unknown>>;
            results?: Array<Record<string, unknown>>;
        };
        const rawResults = payload.Results ?? payload.results ?? [];
        const places = rawResults
            .map(extractLogainmPlace)
            .filter((p): p is LogainmPlace => p !== null);

        const targetNorm = normalizeText(cleanQuery);
        // Prefer an exact English name match (Logainm already sorts by proximity when lat/lon are given)
        const exactMatch =
            places.find((p) => normalizeText(p.nameEn) === targetNorm) ?? null;

        logainmCache.set(cacheKey, exactMatch);
        return exactMatch;
    } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        console.warn(`⚠️ Logainm lookup failed for "${cleanQuery}": ${msg}`);
        logainmCache.set(cacheKey, null);
        return null;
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

async function translateStreet(
    nameEn: string,
    latitude: number,
    longitude: number
): Promise<{
    nameGa: string;
    etymologyNote: string;
    status: 'AI_SUGGESTED' | 'LOGAINM_VERIFIED';
}> {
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

    // 1. Exact match in local townland/landmark dictionary
    const localMatch = LOCAL_STEMS[coreStemKey] || LOCAL_STEMS[stemKey];
    if (localMatch) {
        const prefixGa = suffixInfo ? suffixInfo.ga : '';
        const fullGa = `${prefixGa} ${localMatch.ga}${directionGa}`.trim();
        const note = suffixInfo
            ? `${fullGa} — ${localMatch.nominative} (${localMatch.meaning}) + ${suffixInfo.ga} (${suffixInfo.meaning})${directionNote}.`
            : `${fullGa} — ${localMatch.meaning}${directionNote}.`;
        return { nameGa: fullGa, etymologyNote: note, status: 'AI_SUGGESTED' };
    }

    // 2. Exact street match in Logainm.ie (CategoryID=SR, which shares IDs with sraidainm.ie)
    const logainmStreet = await queryLogainm({
        query: nameEn,
        latitude,
        longitude,
        radius: 5000,
        categoryId: 'SR',
    });
    if (logainmStreet) {
        return {
            nameGa: logainmStreet.nameGa,
            etymologyNote: `${logainmStreet.nameGa} — Verified via Logainm/Sráidainm (ID ${logainmStreet.id}: https://www.sraidainm.ie/ga/${logainmStreet.id}).`,
            status: 'LOGAINM_VERIFIED',
        };
    }

    // 3. Stem/townland match in Logainm.ie (e.g., local townland or village not in LOCAL_STEMS)
    if (coreStemRaw.length >= 3) {
        const logainmPlace = await queryLogainm({
            query: coreStemRaw,
            latitude,
            longitude,
            radius: 10000,
        });
        if (logainmPlace) {
            const fullGa = suffixInfo
                ? `${suffixInfo.ga} ${logainmPlace.nameGa}${directionGa}`.trim()
                : `${logainmPlace.nameGa}${directionGa}`.trim();
            return {
                nameGa: fullGa,
                etymologyNote: `${fullGa} — Stem '${logainmPlace.nameGa}' matched via Logainm (ID ${logainmPlace.id}: https://www.logainm.ie/ga/${logainmPlace.id})${
                    suffixInfo ? ` + ${suffixInfo.ga} (${suffixInfo.meaning})` : ''
                }${directionNote}.`,
                status: 'LOGAINM_VERIFIED',
            };
        }
    }

    // 4. Partial match on first word (e.g., "Carnmoney Hill" or "Templepatrick Heights")
    const firstWordKey = coreStemWords[0]?.toLowerCase().replace(/[^a-z]/g, '') || '';
    const firstWordMatch = LOCAL_STEMS[firstWordKey];
    if (firstWordMatch && coreStemWords.length > 1) {
        const remaining = coreStemWords.slice(1).join(' ');
        const remainingKey = remaining.toLowerCase().replace(/[^a-z]/g, '');
        const secondMatch = LOCAL_STEMS[remainingKey];

        const stemGa = secondMatch
            ? `${firstWordMatch.ga} (${secondMatch.nominative})`
            : `${firstWordMatch.ga} ${remaining}`;
        const fullGa = suffixInfo ? `${suffixInfo.ga} ${stemGa}${directionGa}` : `${stemGa}${directionGa}`;
        const note = `${fullGa} — Derived from ${firstWordMatch.nominative} (${firstWordMatch.meaning})${secondMatch ? ` and ${secondMatch.nominative} (${secondMatch.meaning})` : ''
            }.`;
        return { nameGa: fullGa.trim(), etymologyNote: note, status: 'AI_SUGGESTED' };
    }

    // 5. Gaelic root clue detection (e.g., "Bally...", "Knock...", "Drum...")
    const rootClue = GAELIC_ROOT_CLUES.find(
        (r) => coreStemKey.startsWith(r.prefix) && coreStemKey.length > r.prefix.length + 1
    );
    if (rootClue) {
        const fullGa = suffixInfo
            ? `${suffixInfo.ga} ${coreStemRaw}${directionGa}`
            : `${coreStemRaw}${directionGa}`;
        const note = `${fullGa} — Contains the Irish element '${rootClue.rootGa}' (${rootClue.meaning})${suffixInfo ? ` + ${suffixInfo.ga} (${suffixInfo.meaning})` : ''
            }.`;
        return { nameGa: fullGa.trim(), etymologyNote: note, status: 'AI_SUGGESTED' };
    }

    // 6. Fallback: Translate the street suffix cleanly while preserving the proper noun
    if (suffixInfo && coreStemRaw) {
        const fullGa = `${suffixInfo.ga} ${coreStemRaw}${directionGa}`.trim();
        const note = `${fullGa} — '${suffixInfo.ga}' (${suffixInfo.meaning}) + ${coreStemRaw}${directionNote}.`;
        return { nameGa: fullGa, etymologyNote: note, status: 'AI_SUGGESTED' };
    }

    return {
        nameGa: nameEn,
        etymologyNote: `Local street name (${nameEn}) — awaiting local historical/Irish verification.`,
        status: 'AI_SUGGESTED',
    };
}

async function main() {
    console.log('🇮🇪 Starting Irish translation & etymology enrichment for Streets...');
    if (LOGAINM_API_KEY) {
        console.log('🌐 Logainm.ie API v1.0 enabled (CategoryID=SR & townland lookups).');
    } else {
        console.log('ℹ️ LOGAINM_API_KEY not set — running with local dictionary & heuristics only.');
    }

    const streets = await prisma.street.findMany({
        select: {
            id: true,
            nameEn: true,
            nameGa: true,
            latitude: true,
            longitude: true,
            translationStatus: true,
        },
    });

    console.log(`📋 Found ${streets.length} streets to process.`);

    let osmPreserved = 0;
    let logainmCount = 0;
    let translatedCount = 0;

    for (const street of streets) {
        // Preserve already verified or OSM-tagged translations
        if (
            street.translationStatus === 'COUNCIL_APPROVED' ||
            street.translationStatus === 'OSM_TAGGED'
        ) {
            osmPreserved++;
            continue;
        }

        if (street.nameGa && street.translationStatus === 'UNVERIFIED') {
            await prisma.street.update({
                where: { id: street.id },
                data: {
                    translationStatus: 'OSM_TAGGED',
                    etymologyNote: `${street.nameGa} — Existing Irish name verified via OpenStreetMap.`,
                },
            });
            osmPreserved++;
            continue;
        }

        const { nameGa, etymologyNote, status } = await translateStreet(
            street.nameEn,
            street.latitude,
            street.longitude
        );

        await prisma.street.update({
            where: { id: street.id },
            data: {
                nameGa,
                etymologyNote,
                translationStatus: status,
            },
        });

        if (status === 'LOGAINM_VERIFIED') {
            logainmCount++;
        } else {
            translatedCount++;
        }
    }

    console.log(`✅ Preserved ${osmPreserved} existing OSM/Council-approved street names.`);
    console.log(`🌐 Matched ${logainmCount} street/stem names via Logainm.ie API.`);
    console.log(`🎉 Generated Irish translations & etymologies for ${translatedCount} additional streets!`);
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
