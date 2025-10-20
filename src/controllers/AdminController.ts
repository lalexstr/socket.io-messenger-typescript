import { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';

export class AdminController {
    constructor(private prisma: PrismaClient) {}

    // Middleware проверки роли админа
    async checkAdmin(req: Request, res: Response, next: any): Promise<void> {
        try {
            const userId = (req as any).user?.id;
            const user = await this.prisma.user.findUnique({
                where: { id: userId }
            });

            if (!user || (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN')) {
                res.status(403).json({ error: 'Доступ запрещен. Требуются права администратора' });
                return;
            }

            (req as any).adminUser = user;
            next();
        } catch (error) {
            res.status(500).json({ error: 'Ошибка проверки прав' });
        }
    }

    // Получение всех пользователей (для админа)
    async getAllUsers(req: Request, res: Response): Promise<void> {
        try {
            const users = await this.prisma.user.findMany({
                select: {
                    id: true,
                    email: true,
                    username: true,
                    role: true,
                    isOnline: true,
                    lastSeen: true,
                    isBanned: true,
                    bannedUntil: true,
                    banReason: true,
                    createdAt: true
                },
                orderBy: { createdAt: 'desc' }
            });

            res.json({ users });
        } catch (error) {
            res.status(500).json({ error: 'Ошибка получения пользователей' });
        }
    }

    // Бан пользователя
    async banUser(req: Request, res: Response): Promise<void> {
        try {
            const { userId, reason, duration } = req.body; // duration в минутах
            const adminId = (req as any).user.id;

            if (!userId || !reason) {
                res.status(400).json({ error: 'userId и reason обязательны' });
                return;
            }

            const bannedUntil = duration ? new Date(Date.now() + duration * 60000) : null;

            const user = await this.prisma.user.update({
                where: { id: userId },
                data: {
                    isBanned: true,
                    bannedUntil,
                    banReason: reason
                }
            });

            // Лог действия
            await this.prisma.auditLog.create({
                data: {
                    userId: adminId,
                    action: 'BAN_USER',
                    details: JSON.stringify({ targetUserId: userId, reason, duration }),
                    isDangerous: false
                }
            });

            // Socket.IO уведомление пользователю о бане
            const io = (global as any).io;
            if (io) {
                io.to(`user:${userId}`).emit('banned', {
                    reason,
                    until: bannedUntil,
                    message: `Вы заблокированы. Причина: ${reason}${bannedUntil ? `. До: ${bannedUntil.toLocaleString()}` : '. Навсегда'}`
                });
            }

            res.json({ 
                message: 'Пользователь заблокирован',
                user: {
                    id: user.id,
                    username: user.username,
                    isBanned: user.isBanned,
                    bannedUntil: user.bannedUntil,
                    banReason: user.banReason
                }
            });
        } catch (error) {
            res.status(500).json({ error: 'Ошибка блокировки пользователя' });
        }
    }

    // Разбан пользователя
    async unbanUser(req: Request, res: Response): Promise<void> {
        try {
            const { userId } = req.body;
            const adminId = (req as any).user.id;

            if (!userId) {
                res.status(400).json({ error: 'userId обязателен' });
                return;
            }

            const user = await this.prisma.user.update({
                where: { id: userId },
                data: {
                    isBanned: false,
                    bannedUntil: null,
                    banReason: null
                }
            });

            // Лог действия
            await this.prisma.auditLog.create({
                data: {
                    userId: adminId,
                    action: 'UNBAN_USER',
                    details: JSON.stringify({ targetUserId: userId }),
                    isDangerous: false
                }
            });

            res.json({ message: 'Пользователь разблокирован', user });
        } catch (error) {
            res.status(500).json({ error: 'Ошибка разблокировки пользователя' });
        }
    }

    // Назначение админом
    async makeAdmin(req: Request, res: Response): Promise<void> {
        try {
            const { userId } = req.body;
            const adminUser = (req as any).adminUser;

            if (adminUser.role !== 'SUPER_ADMIN') {
                res.status(403).json({ error: 'Только супер-админ может назначать админов' });
                return;
            }

            if (!userId) {
                res.status(400).json({ error: 'userId обязателен' });
                return;
            }

            const user = await this.prisma.user.update({
                where: { id: userId },
                data: { role: 'ADMIN' }
            });

            // Лог действия
            await this.prisma.auditLog.create({
                data: {
                    userId: adminUser.id,
                    action: 'MAKE_ADMIN',
                    details: JSON.stringify({ targetUserId: userId }),
                    isDangerous: false
                }
            });

            res.json({ message: 'Пользователь назначен админом', user });
        } catch (error) {
            res.status(500).json({ error: 'Ошибка назначения админа' });
        }
    }

    // Получение логов (опасные в приоритете)
    async getLogs(req: Request, res: Response): Promise<void> {
        try {
            const { dangerousOnly, limit = 100 } = req.query;

            const logs = await this.prisma.auditLog.findMany({
                where: dangerousOnly === 'true' ? { isDangerous: true } : undefined,
                include: {
                    user: {
                        select: {
                            id: true,
                            username: true,
                            email: true
                        }
                    }
                },
                orderBy: { createdAt: 'desc' },
                take: Number(limit)
            });

            res.json({ logs });
        } catch (error) {
            res.status(500).json({ error: 'Ошибка получения логов' });
        }
    }

    // Создание лога (вспомогательная функция)
    async createLog(userId: string | null, action: string, details?: any, isDangerous = false, ipAddress?: string) {
        try {
            await this.prisma.auditLog.create({
                data: {
                    userId,
                    action,
                    details: details ? JSON.stringify(details) : null,
                    isDangerous,
                    ipAddress
                }
            });
        } catch (error) {
            console.error('Ошибка создания лога:', error);
        }
    }
}

