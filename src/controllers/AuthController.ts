import { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-key';

export class AuthController {
    constructor(private prisma: PrismaClient) {}

    // Регистрация
    async register(req: Request, res: Response): Promise<void> {
        try {
            const { email, username, password } = req.body;

            // Валидация
            if (!email || !username || !password) {
                res.status(400).json({ error: 'Все поля обязательны' });
                return;
            }

            if (password.length < 6) {
                res.status(400).json({ error: 'Пароль минимум 6 символов' });
                return;
            }

            // Проверка существования
            const existing = await this.prisma.user.findFirst({
                where: {
                    OR: [{ email }, { username }]
                }
            });

            if (existing) {
                res.status(400).json({ error: 'Email или username уже занят' });
                return;
            }

            // Хеширование пароля
            const hashedPassword = await bcrypt.hash(password, 10);

            // Создание пользователя
            const user = await this.prisma.user.create({
                data: {
                    email,
                    username,
                    password: hashedPassword
                }
            });

            // JWT токен
            const token = jwt.sign(
                { userId: user.id, email: user.email, role: user.role },
                JWT_SECRET,
                { expiresIn: '7d' }
            );

            // Ответ без пароля
            const { password: _, ...userWithoutPassword } = user;

            res.status(201).json({
                message: 'Регистрация успешна',
                token,
                user: userWithoutPassword
            });

        } catch (error) {
            console.error('Register error:', error);
            res.status(500).json({ error: 'Ошибка регистрации' });
        }
    }

    // Авторизация
    async login(req: Request, res: Response): Promise<void> {
        try {
            const { email, password } = req.body;

            if (!email || !password) {
                res.status(400).json({ error: 'Email и пароль обязательны' });
                return;
            }

            // Поиск пользователя
            const user = await this.prisma.user.findUnique({
                where: { email }
            });

            if (!user) {
                res.status(401).json({ error: 'Неверный email или пароль' });
                return;
            }

            // Проверка пароля
            const isValid = await bcrypt.compare(password, user.password);

            if (!isValid) {
                res.status(401).json({ error: 'Неверный email или пароль' });
                return;
            }

            // Проверка бана
            if (user.isBanned) {
                const now = new Date();
                if (user.bannedUntil && user.bannedUntil < now) {
                    // Снимаем истекший бан
                    await this.prisma.user.update({
                        where: { id: user.id },
                        data: { isBanned: false, bannedUntil: null, banReason: null }
                    });
                } else {
                    res.status(403).json({ 
                        error: 'Аккаунт заблокирован',
                        reason: user.banReason,
                        until: user.bannedUntil
                    });
                    return;
                }
            }

            // Обновление статуса
            await this.prisma.user.update({
                where: { id: user.id },
                data: { isOnline: true, lastSeen: new Date() }
            });

            // JWT токен
            const token = jwt.sign(
                { userId: user.id, email: user.email, role: user.role },
                JWT_SECRET,
                { expiresIn: '7d' }
            );

            // Ответ без пароля
            const { password: _, ...userWithoutPassword } = user;

            res.status(200).json({
                message: 'Вход выполнен',
                token,
                user: userWithoutPassword
            });

        } catch (error) {
            console.error('Login error:', error);
            res.status(500).json({ error: 'Ошибка входа' });
        }
    }

    // Middleware проверки токена
    async authenticate(req: Request, res: Response, next: any): Promise<void> {
        try {
            const token = req.headers.authorization?.replace('Bearer ', '');

            if (!token) {
                res.status(401).json({ error: 'Токен не предоставлен' });
                return;
            }

            const decoded = jwt.verify(token, JWT_SECRET) as any;

            const user = await this.prisma.user.findUnique({
                where: { id: decoded.userId }
            });

            if (!user || user.isBanned) {
                res.status(401).json({ error: 'Неавторизован' });
                return;
            }

            (req as any).user = { id: user.id, email: user.email, role: user.role };
            next();

        } catch (error) {
            res.status(401).json({ error: 'Невалидный токен' });
        }
    }

    // Получение профиля
    async getProfile(req: Request, res: Response): Promise<void> {
        try {
            const userId = (req as any).user.id;

            const user = await this.prisma.user.findUnique({
                where: { id: userId },
                select: {
                    id: true,
                    email: true,
                    username: true,
                    role: true,
                    isOnline: true,
                    lastSeen: true,
                    createdAt: true
                }
            });

            res.status(200).json({ user });

        } catch (error) {
            res.status(500).json({ error: 'Ошибка получения профиля' });
        }
    }
}
