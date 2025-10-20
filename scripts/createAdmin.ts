import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import readline from 'readline';

const prisma = new PrismaClient();

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

function question(query: string): Promise<string> {
    return new Promise(resolve => rl.question(query, resolve));
}

async function createAdmin() {
    try {
        console.log('🛡️  Создание супер-администратора\n');

        const email = await question('Email: ');
        const username = await question('Username: ');
        const password = await question('Пароль: ');

        if (!email || !username || !password) {
            console.log('❌ Все поля обязательны');
            process.exit(1);
        }

        // Проверка существования
        const existing = await prisma.user.findFirst({
            where: {
                OR: [{ email }, { username }]
            }
        });

        if (existing) {
            console.log('❌ Email или username уже используется');
            process.exit(1);
        }

        // Хеширование пароля
        const hashedPassword = await bcrypt.hash(password, 10);

        // Создание супер-админа
        const admin = await prisma.user.create({
            data: {
                email,
                username,
                password: hashedPassword,
                role: 'SUPER_ADMIN'
            }
        });

        // Лог
        await prisma.auditLog.create({
            data: {
                userId: admin.id,
                action: 'SUPER_ADMIN_CREATED',
                details: JSON.stringify({ email, username }),
                isDangerous: false
            }
        });

        console.log('\n✅ Супер-админ успешно создан!');
        console.log(`📧 Email: ${admin.email}`);
        console.log(`👤 Username: ${admin.username}`);
        console.log(`🛡️  Role: ${admin.role}`);
        console.log(`🆔 ID: ${admin.id}\n`);

    } catch (error) {
        console.error('❌ Ошибка:', error);
    } finally {
        rl.close();
        await prisma.$disconnect();
        process.exit(0);
    }
}

createAdmin();

