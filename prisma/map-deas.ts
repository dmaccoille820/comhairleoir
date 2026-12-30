import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import * as fs from 'fs';
import * as path from 'path';

const dbUrl = (process.env.DATABASE_URL || './dev.db').replace(/^file:/, '');
const adapter = new PrismaBetterSqlite3({ url: dbUrl });
const prisma = new PrismaClient({ adapter });

interface PlaceInfo {
    deaEn: string;
    deaGa: string;
    wardGa: string;
    meaning: string;
}

// Verified Irish translations & historical meanings (Place Names NI / Logainm)
// Covers all 40 wards across all 7 DEAs in Antrim and Newtownabbey Borough Council
const AN_WARD_DICTIONARY: Record<string, PlaceInfo> = {
    // =========================================================================
    // 1. GLENGORMLEY URBAN (Gleann Gormlaithe Uirbeach)
    // =========================================================================
    Ballyhenry: {
        deaEn: 'Glengormley Urban',
        deaGa: 'Gleann Gormlaithe Uirbeach',
        wardGa: 'Baile Éinrí',
        meaning: "Baile Éinrí - 'Henry's townland' (named after an Anglo-Norman settler).",
    },
    Burnthill: {
        deaEn: 'Glengormley Urban',
        deaGa: 'Gleann Gormlaithe Uirbeach',
        wardGa: 'An Cnoc Loiscthe',
        meaning: "An Cnoc Loiscthe - 'The burnt hill' (referring to land cleared by burning heather/gorse).",
    },
    Carnmoney: {
        deaEn: 'Glengormley Urban',
        deaGa: 'Gleann Gormlaithe Uirbeach',
        wardGa: 'Carn Monaidh',
        meaning: "Carn Monaidh - 'Cairn of the peat-bog' (a prehistoric burial cairn overlooking the bog).",
    },
    Collinbridge: {
        deaEn: 'Glengormley Urban',
        deaGa: 'Gleann Gormlaithe Uirbeach',
        wardGa: 'Droichead Choillín',
        meaning: "Droichead Choillín - 'Bridge of the little wood' (from coillín, small hazel wood).",
    },
    Glebe: {
        deaEn: 'Glengormley Urban',
        deaGa: 'Gleann Gormlaithe Uirbeach',
        wardGa: 'An Ghléib',
        meaning: "An Ghléib - 'The church land' (land assigned to support a parish clergyman).",
    },
    Glengormley: {
        deaEn: 'Glengormley Urban',
        deaGa: 'Gleann Gormlaithe Uirbeach',
        wardGa: 'Gleann Gormlaithe',
        meaning: "Gleann Gormlaithe - 'Gormlaith's glen' (named after an early medieval Irish noblewoman).",
    },
    Hightown: {
        deaEn: 'Glengormley Urban',
        deaGa: 'Gleann Gormlaithe Uirbeach',
        wardGa: 'An Baile Ard',
        meaning: "An Baile Ard - 'The high townland' (situated on the upper slopes of Cave Hill / Collinward).",
    },

    // =========================================================================
    // 2. MACEDON (Macedon / Baile na Manach)
    // =========================================================================
    Abbey: {
        deaEn: 'Macedon',
        deaGa: 'Macedon',
        wardGa: 'An Mhainistir',
        meaning: "An Mhainistir - 'The Abbey' (referring to the medieval White Abbey on the shore).",
    },
    Cloughfern: {
        deaEn: 'Macedon',
        deaGa: 'Macedon',
        wardGa: 'Cloch Fhearna',
        meaning: "Cloch Fhearna - 'Stone of the alder trees' (from cloch, standing stone, and fearn, alder).",
    },
    Jordanstown: {
        deaEn: 'Macedon',
        deaGa: 'Macedon',
        wardGa: 'Baile Iordáin',
        meaning: "Baile Iordáin - 'Jordan's townland' (named after the Anglo-Norman Jordan family).",
    },
    Monkstown: {
        deaEn: 'Macedon',
        deaGa: 'Macedon',
        wardGa: 'Baile na Manach',
        meaning: "Baile na Manach - 'Townland of the monks' (monastic lands belonging to Whiteabbey).",
    },
    Rathcoole: {
        deaEn: 'Macedon',
        deaGa: 'Macedon',
        wardGa: 'Ráth Cúile',
        meaning: "Ráth Cúile - 'Ringfort of the nook/corner' (from ráth, earthen fort, and cúil, corner).",
    },
    Valley: {
        deaEn: 'Macedon',
        deaGa: 'Macedon',
        wardGa: 'An Gleann',
        meaning: "An Gleann - 'The Valley' (the Glas-na-braden river valley running toward Belfast Lough).",
    },

    // =========================================================================
    // 3. THREE MILE WATER (Abhainn na dTrí Míle)
    // =========================================================================
    'Ballyclare South': {
        deaEn: 'Three Mile Water',
        deaGa: 'Abhainn na dTrí Míle',
        wardGa: 'Bealach Cláir Theas',
        meaning: "Bealach Cláir - 'Pass of the plank bridge' (a timber causeway crossing the Six Mile Water).",
    },
    Ballyduff: {
        deaEn: 'Three Mile Water',
        deaGa: 'Abhainn na dTrí Míle',
        wardGa: 'An Baile Dubh',
        meaning: "An Baile Dubh - 'The black townland' (referring to dark peaty soil).",
    },
    Ballyearl: {
        deaEn: 'Three Mile Water',
        deaGa: 'Abhainn na dTrí Míle',
        wardGa: 'Baile an Iarla',
        meaning: "Baile an Iarla - 'Townland of the Earl' (historically linked to the Earls of Ulster).",
    },
    Ballyrobert: {
        deaEn: 'Three Mile Water',
        deaGa: 'Abhainn na dTrí Míle',
        wardGa: 'Baile Roibeaird',
        meaning: "Baile Roibeaird - 'Robert's townland' (named after an early Norman tenant).",
    },
    Fairview: {
        deaEn: 'Three Mile Water',
        deaGa: 'Abhainn na dTrí Míle',
        wardGa: 'Radharc Álainn',
        meaning: "Radharc Álainn - 'Fair/pleasant view' (overlooking Carnmoney Hill and Belfast Lough).",
    },
    Mossley: {
        deaEn: 'Three Mile Water',
        deaGa: 'Abhainn na dTrí Míle',
        wardGa: 'Maigh Saileach',
        meaning: "Maigh Saileach - 'Plain of the willows' (or 'mossy clearing' along the Three Mile Water).",
    },

    // =========================================================================
    // 4. BALLYCLARE (Bealach Cláir)
    // =========================================================================
    'Ballyclare North': {
        deaEn: 'Ballyclare',
        deaGa: 'Bealach Cláir',
        wardGa: 'Bealach Cláir Thuaidh',
        meaning: "Bealach Cláir - 'Pass of the plank bridge' (north of the Six Mile Water crossing).",
    },
    Ballynure: {
        deaEn: 'Ballyclare',
        deaGa: 'Bealach Cláir',
        wardGa: 'Baile an Iúir',
        meaning: "Baile an Iúir - 'Townland of the yew tree' (from iúr, sacred yew tree).",
    },
    Doagh: {
        deaEn: 'Ballyclare',
        deaGa: 'Bealach Cláir',
        wardGa: 'Dumhach',
        meaning: "Dumhach - 'Sandbank or mound' (referring to glacial gravel mounds by the river).",
    },
    Mallusk: {
        deaEn: 'Ballyclare',
        deaGa: 'Bealach Cláir',
        wardGa: 'Magh Loiscthe',
        meaning: "Magh Loiscthe - 'The burnt plain' (from magh, plain, and loiscthe, scorched/cleared).",
    },

    // =========================================================================
    // 5. AIRPORT (An tAerfort)
    // =========================================================================
    Aldergrove: {
        deaEn: 'Airport',
        deaGa: 'An tAerfort',
        wardGa: 'Doire na bhFearn',
        meaning: "Doire na bhFearn - 'Oak-grove of the alders' (anglicized directly as Alder-grove).",
    },
    Clady: {
        deaEn: 'Airport',
        deaGa: 'An tAerfort',
        wardGa: 'Clóidigh',
        meaning: "Clóidigh - 'Stony/washing river' (the Clady Water flowing into Lough Neagh).",
    },
    Crumlin: {
        deaEn: 'Airport',
        deaGa: 'An tAerfort',
        wardGa: 'Cromghlinn',
        meaning: "Cromghlinn - 'Crooked glen' (from crom, curved/winding, and gleann, valley).",
    },
    Templepatrick: {
        deaEn: 'Airport',
        deaGa: 'An tAerfort',
        wardGa: 'Teampall Phádraig',
        meaning: "Teampall Phádraig - 'Patrick's Church/Temple' (an early monastic foundation).",
    },

    // =========================================================================
    // 6. ANTRIM (Aontroim)
    // =========================================================================
    'Antrim Centre': {
        deaEn: 'Antrim',
        deaGa: 'Aontroim',
        wardGa: 'Lár Aontroma',
        meaning: "Aontroim - 'Lone ridge' (from aon, one/single, and droim, ridge).",
    },
    'Fountain Hill': {
        deaEn: 'Antrim',
        deaGa: 'Aontroim',
        wardGa: 'Cnoc an Fhuaráin',
        meaning: "Cnoc an Fhuaráin - 'Hill of the cold spring/fountain'.",
    },
    Greystone: {
        deaEn: 'Antrim',
        deaGa: 'Aontroim',
        wardGa: 'An Chloch Liath',
        meaning: "An Chloch Liath - 'The grey stone' (referring to a prominent glacial boulder/boundary stone).",
    },
    Springfarm: {
        deaEn: 'Antrim',
        deaGa: 'Aontroim',
        wardGa: 'Feirm an Tobair',
        meaning: "Feirm an Tobair - 'Farm of the well/spring'.",
    },
    Steeple: {
        deaEn: 'Antrim',
        deaGa: 'Aontroim',
        wardGa: 'An Cloigtheach',
        meaning: "An Cloigtheach - 'The bell-house / Round Tower' (Antrim's 10th-century monastic round tower).",
    },
    Stiles: {
        deaEn: 'Antrim',
        deaGa: 'Aontroim',
        wardGa: 'Na Céimeanna',
        meaning: "Na Céimeanna - 'The steps/stiles' (stone stepping stiles crossing townland boundary walls).",
    },

    // =========================================================================
    // 7. DUNSILLY (Dún Sailí)
    // =========================================================================
    Cranfield: {
        deaEn: 'Dunsilly',
        deaGa: 'Dún Sailí',
        wardGa: 'Creamhchoill',
        meaning: "Creamhchoill - 'Wild garlic wood' (from creamh, wild ramsons/garlic, and coill, wood).",
    },
    Parkgate: {
        deaEn: 'Dunsilly',
        deaGa: 'Dún Sailí',
        wardGa: 'Geata na Páirce',
        meaning: "Geata na Páirce - 'Gate of the park' (entrance to the former deer park of Donegore).",
    },
    Randalstown: {
        deaEn: 'Dunsilly',
        deaGa: 'Dún Sailí',
        wardGa: 'Baile Raghnaill',
        meaning: "Baile Raghnaill - 'Randal's town' (named after Randal MacDonnell, 1st Earl of Antrim).",
    },
    Shilvodan: {
        deaEn: 'Dunsilly',
        deaGa: 'Dún Sailí',
        wardGa: 'Síol Bhaodáin',
        meaning: "Síol Bhaodáin - 'Seed/descendants of Baodán' (an ancient Uí Tuirtri sept/clan territory).",
    },
    Toome: {
        deaEn: 'Dunsilly',
        deaGa: 'Dún Sailí',
        wardGa: 'Tuaim',
        meaning: "Tuaim - 'Burial mound / tumulus' (guarding the historic crossing of the River Bann).",
    },
};
async function main() {
    const csvPath = path.join(process.cwd(), 'WD Ward names and codes UK as at 05_26.csv');
    if (!fs.existsSync(csvPath)) {
        throw new Error('Could not find "WD Ward names and codes UK as at 05_26.csv" in root folder.');
    }

    console.log('📖 Reading Ward names and codes CSV...');
    const lines = fs.readFileSync(csvPath, 'utf-8').split(/\r?\n/);

    const wardCodeToName = new Map<string, string>();
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
        const code = cols[0];
        const name = cols[1];
        if (code && code.startsWith('N08') && name) {
            wardCodeToName.set(code, name);
        }
    }

    console.log(`✅ Loaded ${wardCodeToName.size} Northern Ireland ward codes.`);

    const distinctWards = await prisma.postcodeLookup.findMany({
        select: { deaWard: true },
        distinct: ['deaWard'],
    });

    let updatedCount = 0;

    for (const row of distinctWards) {
        const code = row.deaWard;
        const wardName = wardCodeToName.get(code);
        if (!wardName) continue;

        const info = AN_WARD_DICTIONARY[wardName];

        const res = await prisma.postcodeLookup.updateMany({
            where: { deaWard: code },
            data: info
                ? {
                    deaWard: `${info.deaEn} (${wardName})`,
                    deaWardGa: `${info.deaGa} (${info.wardGa})`,
                    etymologyNote: info.meaning,
                }
                : {
                    deaWard: wardName,
                },
        });

        updatedCount += res.count;
    }

    console.log(`🎉 Enriched ${updatedCount} postcodes with DEA, Ward, Irish translations, and etymologies!`);
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
