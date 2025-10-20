import { PrismaClient } from '@prisma/client';

export class UserController {
    constructor(private prisma: PrismaClient) {}

    // Смена темы
    async changeTheme(userId: string, theme: 'LIGHT' | 'DARK' | 'CUSTOM', customTheme?: string) {
        const user = await this.prisma.user.update({
            where: { id: userId },
            data: {
                theme,
                customTheme: theme === 'CUSTOM' ? customTheme : null
            },
            select: {
                id: true,
                theme: true,
                customTheme: true
            }
        });

        return user;
    }

    // Переключение приватности
    async togglePrivacy(userId: string, hideOnlineStatus?: boolean, hideLastSeen?: boolean) {
        const updates: any = {};
        
        if (hideOnlineStatus !== undefined) {
            updates.hideOnlineStatus = hideOnlineStatus;
        }
        
        if (hideLastSeen !== undefined) {
            updates.hideLastSeen = hideLastSeen;
        }

        const user = await this.prisma.user.update({
            where: { id: userId },
            data: updates,
            select: {
                id: true,
                hideOnlineStatus: true,
                hideLastSeen: true
            }
        });

        return user;
    }

    // Получение списка пользователей
    async getUsers(currentUserId: string) {
        const users = await this.prisma.user.findMany({
            where: {
                id: { not: currentUserId },
                isBanned: false
            },
            select: {
                id: true,
                username: true,
                isOnline: true,
                lastSeen: true,
                hideOnlineStatus: true,
                hideLastSeen: true
            }
        });

        // Скрываем данные согласно настройкам приватности
        return users.map((user: typeof users[0]) => ({
            id: user.id,
            username: user.username,
            isOnline: user.hideOnlineStatus ? false : user.isOnline,
            lastSeen: user.hideLastSeen ? null : user.lastSeen
        }));
    }
}

