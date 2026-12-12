import 'dotenv/config';
import Database from 'better-sqlite3';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

// Open your finished local SQLite database read-only
const sqlite = new Database('./dev.db', { readonly: true });

async function main() {
    console.log('🚀 Transferring local SQLite data to Neon PostgreSQL...');

    // 1. CouncilPolicy
    const policies = sqlite.prepare('SELECT * FROM CouncilPolicy').all() as any[];
    if (policies.length > 0) {
        await prisma.councilPolicy.createMany({ data: policies, skipDuplicates: true });
        console.log(`✅ Transferred ${policies.length} Council Policies`);
    }

    // 2. Campaign
    const campaigns = sqlite.prepare('SELECT * FROM Campaign').all() as any[];
    for (const c of campaigns) {
        await prisma.campaign.upsert({
            where: { id: c.id },
            update: {},
            create: {
                ...c,
                createdAt: new Date(c.createdAt),
                updatedAt: new Date(c.updatedAt),
            },
        });
    }
    console.log(`✅ Transferred ${campaigns.length} Campaigns`);

    // 3. Streets (all 2,056 translated streets + GeoJSON)
    const streets = sqlite.prepare('SELECT * FROM Street').all() as any[];
    const formattedStreets = streets.map((s) => ({
        ...s,
        thresholdReachedAt: s.thresholdReachedAt ? new Date(s.thresholdReachedAt) : null,
        createdAt: new Date(s.createdAt),
        updatedAt: new Date(s.updatedAt),
    }));

    const BATCH = 250;
    for (let i = 0; i < formattedStreets.length; i += BATCH) {
        await prisma.street.createMany({
            data: formattedStreets.slice(i, i + BATCH),
            skipDuplicates: true,
        });
    }
    console.log(`✅ Transferred ${formattedStreets.length} Streets`);

    // 4. PostcodeLookup (all 49,376 enriched BT postcodes)
    const postcodes = sqlite.prepare('SELECT * FROM PostcodeLookup').all() as any[];
    const PC_BATCH = 2000;
    for (let i = 0; i < postcodes.length; i += PC_BATCH) {
        await prisma.postcodeLookup.createMany({
            data: postcodes.slice(i, i + PC_BATCH),
            skipDuplicates: true,
        });
    }
    console.log(`✅ Transferred ${postcodes.length} Postcodes`);

    console.log('🎉 Neon PostgreSQL is live and fully populated!');
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        sqlite.close();
        await prisma.$disconnect();
    });
