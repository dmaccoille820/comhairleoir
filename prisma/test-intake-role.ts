import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const intakeUrl = process.env.INTAKE_DATABASE_URL;
if (!intakeUrl) {
    throw new Error('Missing INTAKE_DATABASE_URL in .env');
}

const adapter = new PrismaPg({ connectionString: intakeUrl });
const prisma = new PrismaClient({ adapter });

async function main() {
    console.log('🔐 Testing restricted intake_user permissions on Neon...\n');

    // TEST 1: Allowed - Read PostcodeLookup (e.g., BT36 4AA in Glengormley)
    try {
        const pc = await prisma.postcodeLookup.findUnique({
            where: { postcode: 'BT364AA' },
            select: { postcode: true, deaWard: true, deaWardGa: true, etymologyNote: true },
        });
        console.log('✅ TEST 1 PASSED (Read PostcodeLookup):', pc);
    } catch (err: any) {
        console.error('❌ TEST 1 FAILED (Should be allowed):', err.message);
    }

    // TEST 2: Allowed - Read Street list & Irish translations
    try {
        const street = await prisma.street.findFirst({
            where: { councilArea: 'Antrim and Newtownabbey' },
            select: { id: true, nameEn: true, nameGa: true, etymologyNote: true },
        });
        console.log('✅ TEST 2 PASSED (Read Street):', street);
    } catch (err: any) {
        console.error('❌ TEST 2 FAILED (Should be allowed):', err.message);
    }

    // TEST 3: Blocked - Attempt to read full Constituent PII
    try {
        await prisma.constituent.findMany({ take: 1 });
        console.error('❌ TEST 3 SECURITY ALERT: intake_user WAS ABLE TO READ Constituent PII!');
    } catch (err: any) {
        if (err.message.includes('permission denied')) {
            console.log('✅ TEST 3 PASSED (Blocked from reading Constituent PII): permission denied');
        } else {
            console.error('⚠️ TEST 3 Unexpected error:', err.message);
        }
    }

    // TEST 4: Blocked - Attempt to read confidential Councillor Casework
    try {
        await prisma.casework.findMany({ take: 1 });
        console.error('❌ TEST 4 SECURITY ALERT: intake_user WAS ABLE TO READ Casework!');
    } catch (err: any) {
        if (err.message.includes('permission denied')) {
            console.log('✅ TEST 4 PASSED (Blocked from reading Casework): permission denied');
        } else {
            console.error('⚠️ TEST 4 Unexpected error:', err.message);
        }
    }

    // TEST 5: Blocked - Attempt to delete or overwrite Street records
    try {
        await prisma.street.deleteMany({});
        console.error('❌ TEST 5 SECURITY ALERT: intake_user WAS ABLE TO DELETE Streets!');
    } catch (err: any) {
        if (err.message.includes('permission denied')) {
            console.log('✅ TEST 5 PASSED (Blocked from deleting Streets): permission denied');
        } else {
            console.error('⚠️ TEST 5 Unexpected error:', err.message);
        }
    }

    console.log('\n🎉 Permission audit complete!');
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
