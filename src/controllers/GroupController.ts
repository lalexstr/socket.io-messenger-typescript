import { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';

export class GroupController {
    constructor(private prisma: PrismaClient) {}

    // Создание группы
    async createGroup(req: Request, res: Response): Promise<void> {
        try {
            const { name } = req.body;
            const userId = (req as any).user.id;

            if (!name) {
                res.status(400).json({ error: 'Название группы обязательно' });
                return;
            }

            // Генерация 10-значного кода
            const inviteCode = Math.random().toString().slice(2, 12);

            const group = await this.prisma.group.create({
                data: {
                    name,
                    inviteCode,
                    creatorId: userId,
                    members: {
                        create: {
                            userId,
                            isAdmin: true
                        }
                    }
                },
                include: {
                    members: {
                        include: {
                            user: {
                                select: {
                                    id: true,
                                    username: true
                                }
                            }
                        }
                    }
                }
            });

            res.status(201).json({
                message: 'Группа создана',
                group
            });
        } catch (error) {
            res.status(500).json({ error: 'Ошибка создания группы' });
        }
    }

    // Присоединение к группе по коду
    async joinGroup(req: Request, res: Response): Promise<void> {
        try {
            const { inviteCode } = req.body;
            const userId = (req as any).user.id;

            if (!inviteCode) {
                res.status(400).json({ error: 'Код приглашения обязателен' });
                return;
            }

            const group = await this.prisma.group.findUnique({
                where: { inviteCode }
            });

            if (!group) {
                res.status(404).json({ error: 'Группа не найдена' });
                return;
            }

            // Проверка, не состоит ли уже в группе
            const existing = await this.prisma.groupMember.findUnique({
                where: {
                    groupId_userId: {
                        groupId: group.id,
                        userId
                    }
                }
            });

            if (existing) {
                res.status(400).json({ error: 'Вы уже в этой группе' });
                return;
            }

            await this.prisma.groupMember.create({
                data: {
                    groupId: group.id,
                    userId
                }
            });

            const updatedGroup = await this.prisma.group.findUnique({
                where: { id: group.id },
                include: {
                    members: {
                        include: {
                            user: {
                                select: {
                                    id: true,
                                    username: true
                                }
                            }
                        }
                    }
                }
            });

            res.json({
                message: 'Вы присоединились к группе',
                group: updatedGroup
            });
        } catch (error) {
            res.status(500).json({ error: 'Ошибка присоединения к группе' });
        }
    }

    // Получение групп пользователя
    async getMyGroups(req: Request, res: Response): Promise<void> {
        try {
            const userId = (req as any).user.id;

            const groups = await this.prisma.group.findMany({
                where: {
                    members: {
                        some: { userId }
                    }
                },
                include: {
                    members: {
                        include: {
                            user: {
                                select: {
                                    id: true,
                                    username: true
                                }
                            }
                        }
                    },
                    _count: {
                        select: { members: true }
                    }
                },
                orderBy: { createdAt: 'desc' }
            });

            res.json({ groups });
        } catch (error) {
            res.status(500).json({ error: 'Ошибка получения групп' });
        }
    }

    // Получение сообщений группы
    async getGroupMessages(req: Request, res: Response): Promise<void> {
        try {
            const { groupId } = req.params;
            const userId = (req as any).user.id;

            // Проверка членства
            const member = await this.prisma.groupMember.findUnique({
                where: {
                    groupId_userId: {
                        groupId,
                        userId
                    }
                }
            });

            if (!member) {
                res.status(403).json({ error: 'Вы не состоите в этой группе' });
                return;
            }

            const messages = await this.prisma.groupMessage.findMany({
                where: { groupId },
                include: {
                    sender: {
                        select: {
                            id: true,
                            username: true
                        }
                    }
                },
                orderBy: { createdAt: 'asc' },
                take: 100
            });

            res.json({ messages });
        } catch (error) {
            res.status(500).json({ error: 'Ошибка получения сообщений' });
        }
    }

    // Отправка сообщения в группу
    async sendGroupMessage(groupId: string, senderId: string, content: string, mediaUrl?: string, mediaType?: string) {
        const message = await this.prisma.groupMessage.create({
            data: {
                groupId,
                senderId,
                content,
                mediaUrl,
                mediaType
            },
            include: {
                sender: {
                    select: {
                        id: true,
                        username: true
                    }
                }
            }
        });

        return message;
    }

    // Редактирование группового сообщения
    async editGroupMessage(messageId: string, userId: string, newContent: string) {
        const message = await this.prisma.groupMessage.findUnique({
            where: { id: messageId }
        });

        if (!message || message.senderId !== userId) {
            throw new Error('Нет прав на редактирование');
        }

        const updated = await this.prisma.groupMessage.update({
            where: { id: messageId },
            data: {
                content: newContent,
                isEdited: true,
                editedAt: new Date()
            }
        });

        return updated;
    }

    // Покинуть группу
    async leaveGroup(req: Request, res: Response): Promise<void> {
        try {
            const { groupId } = req.params;
            const userId = (req as any).user.id;

            await this.prisma.groupMember.delete({
                where: {
                    groupId_userId: {
                        groupId,
                        userId
                    }
                }
            });

            res.json({ message: 'Вы покинули группу' });
        } catch (error) {
            res.status(500).json({ error: 'Ошибка при выходе из группы' });
        }
    }
}

