import { PrismaClient } from '@prisma/client';

export class MessageController {
    constructor(private prisma: PrismaClient) {}

    // Отправка сообщения
    async sendMessage(senderId: string, receiverId: string, content: string, mediaUrl?: string, mediaType?: string) {
        const message = await this.prisma.message.create({
            data: {
                senderId,
                receiverId,
                content,
                mediaUrl,
                mediaType
            },
            include: {
                sender: {
                    select: {
                        id: true,
                        username: true,
                        isOnline: true,
                        hideOnlineStatus: true
                    }
                }
            }
        });

        return message;
    }

    // Получение истории сообщений
    async getMessages(userId: string, otherUserId: string, limit: number = 50) {
        const messages = await this.prisma.message.findMany({
            where: {
                OR: [
                    { senderId: userId, receiverId: otherUserId },
                    { senderId: otherUserId, receiverId: userId }
                ]
            },
            orderBy: { createdAt: 'desc' },
            take: limit,
            include: {
                sender: {
                    select: {
                        id: true,
                        username: true
                    }
                }
            }
        });

        return messages.reverse();
    }

    // Редактирование сообщения (только последние 5)
    async editMessage(messageId: string, userId: string, newContent: string) {
        // Проверка что сообщение принадлежит пользователю
        const message = await this.prisma.message.findUnique({
            where: { id: messageId }
        });

        if (!message || message.senderId !== userId) {
            throw new Error('Нет прав на редактирование');
        }

        // Проверка что это одно из последних 5 сообщений
        const lastMessages = await this.prisma.message.findMany({
            where: { senderId: userId },
            orderBy: { createdAt: 'desc' },
            take: 5
        });

        const canEdit = lastMessages.some((m: { id: string }) => m.id === messageId);

        if (!canEdit) {
            throw new Error('Можно редактировать только последние 5 сообщений');
        }

        // Обновление сообщения
        const updated = await this.prisma.message.update({
            where: { id: messageId },
            data: {
                content: newContent,
                isEdited: true,
                editedAt: new Date(),
                editCount: { increment: 1 }
            }
        });

        return updated;
    }

    // Отметка сообщения как прочитанного
    async markAsRead(messageId: string, userId: string) {
        const message = await this.prisma.message.findUnique({
            where: { id: messageId }
        });

        if (message && message.receiverId === userId) {
            await this.prisma.message.update({
                where: { id: messageId },
                data: {
                    isRead: true,
                    readAt: new Date()
                }
            });
        }
    }
}

