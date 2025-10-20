import express, { Application } from 'express';
import http, { Server } from 'http';
import { Server as IOServer, Socket } from 'socket.io';
import cors from 'cors';
import { PrismaClient } from '@prisma/client';
import { AuthController } from './controllers/AuthController';
import { MessageController } from './controllers/MessageController';
import { UserController } from './controllers/UserController';
import { AdminController } from './controllers/AdminController';
import { GroupController } from './controllers/GroupController';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-key';

class ChatServer {
    private app: Application;
    private httpServer: Server;
    private io: IOServer;
    private prisma: PrismaClient;
    private port: number;
    private authController: AuthController;
    private messageController: MessageController;
    private userController: UserController;
    private adminController: AdminController;
    private groupController: GroupController;

    constructor() {
        this.port = Number(process.env.PORT) || 3000;
        this.app = express();
        this.httpServer = http.createServer(this.app);
        this.prisma = new PrismaClient();
        this.authController = new AuthController(this.prisma);
        this.messageController = new MessageController(this.prisma);
        this.userController = new UserController(this.prisma);
        this.adminController = new AdminController(this.prisma);
        this.groupController = new GroupController(this.prisma);

        this.io = new IOServer(this.httpServer, {
            cors: {
                origin: '*',
                methods: ['GET', 'POST']
            }
        });

        this.setupMiddleware();
        this.setupRoutes();
        this.setupSocketIO();
    }

    private setupMiddleware(): void {
        this.app.use(cors());
        this.app.use(express.json());
        this.app.use(express.urlencoded({ extended: true }));
    }

    private setupRoutes(): void {
        // Health check
        this.app.get('/', (req, res) => {
            res.json({ message: 'Chat Server Running', status: 'OK' });
        });

        // Auth routes
        this.app.post('/api/auth/register', (req, res) => this.authController.register(req, res));
        this.app.post('/api/auth/login', (req, res) => this.authController.login(req, res));
        
        // Protected routes
        this.app.get('/api/auth/profile', 
            (req, res, next) => this.authController.authenticate(req, res, next),
            (req, res) => this.authController.getProfile(req, res)
        );

        // Messages routes
        this.app.get('/api/messages/:userId',
            (req, res, next) => this.authController.authenticate(req, res, next),
            async (req, res) => {
                try {
                    const currentUserId = (req as any).user.id;
                    const otherUserId = req.params.userId;
                    const messages = await this.messageController.getMessages(currentUserId, otherUserId);
                    res.json({ messages });
                } catch (error) {
                    res.status(500).json({ error: 'Ошибка получения сообщений' });
                }
            }
        );

        // Users routes
        this.app.get('/api/users',
            (req, res, next) => this.authController.authenticate(req, res, next),
            async (req, res) => {
                try {
                    const userId = (req as any).user.id;
                    const users = await this.userController.getUsers(userId);
                    res.json({ users });
                } catch (error) {
                    res.status(500).json({ error: 'Ошибка получения пользователей' });
                }
            }
        );

        // Admin routes
        this.app.get('/api/admin/users',
            (req, res, next) => this.authController.authenticate(req, res, next),
            (req, res, next) => this.adminController.checkAdmin(req, res, next),
            (req, res) => this.adminController.getAllUsers(req, res)
        );

        this.app.post('/api/admin/ban',
            (req, res, next) => this.authController.authenticate(req, res, next),
            (req, res, next) => this.adminController.checkAdmin(req, res, next),
            (req, res) => this.adminController.banUser(req, res)
        );

        this.app.post('/api/admin/unban',
            (req, res, next) => this.authController.authenticate(req, res, next),
            (req, res, next) => this.adminController.checkAdmin(req, res, next),
            (req, res) => this.adminController.unbanUser(req, res)
        );

        this.app.post('/api/admin/make-admin',
            (req, res, next) => this.authController.authenticate(req, res, next),
            (req, res, next) => this.adminController.checkAdmin(req, res, next),
            (req, res) => this.adminController.makeAdmin(req, res)
        );

        this.app.get('/api/admin/logs',
            (req, res, next) => this.authController.authenticate(req, res, next),
            (req, res, next) => this.adminController.checkAdmin(req, res, next),
            (req, res) => this.adminController.getLogs(req, res)
        );

        // Group routes
        this.app.post('/api/groups',
            (req, res, next) => this.authController.authenticate(req, res, next),
            (req, res) => this.groupController.createGroup(req, res)
        );

        this.app.post('/api/groups/join',
            (req, res, next) => this.authController.authenticate(req, res, next),
            (req, res) => this.groupController.joinGroup(req, res)
        );

        this.app.get('/api/groups',
            (req, res, next) => this.authController.authenticate(req, res, next),
            (req, res) => this.groupController.getMyGroups(req, res)
        );

        this.app.get('/api/groups/:groupId/messages',
            (req, res, next) => this.authController.authenticate(req, res, next),
            (req, res) => this.groupController.getGroupMessages(req, res)
        );

        this.app.delete('/api/groups/:groupId/leave',
            (req, res, next) => this.authController.authenticate(req, res, next),
            (req, res) => this.groupController.leaveGroup(req, res)
        );
    }

    private setupSocketIO(): void {
        // Middleware для аутентификации Socket.IO
        this.io.use(async (socket: Socket, next) => {
            try {
                const token = socket.handshake.auth.token;
                if (!token) {
                    return next(new Error('Не авторизован'));
                }

                const decoded = jwt.verify(token, JWT_SECRET) as any;
                const user = await this.prisma.user.findUnique({
                    where: { id: decoded.userId }
                });

                if (!user || user.isBanned) {
                    return next(new Error('Не авторизован'));
                }

                (socket as any).userId = user.id;
                next();
            } catch (error) {
                next(new Error('Невалидный токен'));
            }
        });

        this.io.on('connection', async (socket: Socket) => {
            const userId = (socket as any).userId;
            console.log(`✅ Пользователь подключен: ${userId}`);

            // Присоединяемся к личной комнате
            socket.join(`user:${userId}`);

            // Присоединяемся ко всем группам пользователя
            const userGroups = await this.prisma.groupMember.findMany({
                where: { userId },
                select: { groupId: true }
            });
            userGroups.forEach(({ groupId }: { groupId: string }) => {
                socket.join(`group:${groupId}`);
            });

            // Обновляем статус онлайн
            this.prisma.user.update({
                where: { id: userId },
                data: { isOnline: true }
            }).then(() => {
                this.io.emit('userStatusChanged', { userId, isOnline: true });
            });

            // Отправка сообщения
            socket.on('sendMessage', async (data: { receiverId: string, content: string, mediaUrl?: string, mediaType?: string }) => {
                try {
                    const message = await this.messageController.sendMessage(
                        userId,
                        data.receiverId,
                        data.content,
                        data.mediaUrl,
                        data.mediaType
                    );

                    // Отправляем сообщение отправителю и получателю
                    this.io.to(`user:${userId}`).emit('newMessage', message);
                    this.io.to(`user:${data.receiverId}`).emit('newMessage', message);

                } catch (error) {
                    socket.emit('error', { message: 'Ошибка отправки сообщения' });
                }
            });

            // Редактирование сообщения
            socket.on('editMessage', async (data: { messageId: string, newContent: string }) => {
                try {
                    const updated = await this.messageController.editMessage(
                        data.messageId,
                        userId,
                        data.newContent
                    );

                    // Получаем receiverId из базы
                    const message = await this.prisma.message.findUnique({
                        where: { id: data.messageId }
                    });

                    if (message) {
                        // Уведомляем обоих участников
                        this.io.to(`user:${userId}`).emit('messageEdited', updated);
                        this.io.to(`user:${message.receiverId}`).emit('messageEdited', updated);
                    }

                } catch (error: any) {
                    socket.emit('error', { message: error.message });
                }
            });

            // Смена темы
            socket.on('changeTheme', async (data: { theme: 'LIGHT' | 'DARK' | 'CUSTOM', customTheme?: string }) => {
                try {
                    const user = await this.userController.changeTheme(userId, data.theme, data.customTheme);
                    socket.emit('themeChanged', user);
                } catch (error) {
                    socket.emit('error', { message: 'Ошибка смены темы' });
                }
            });

            // Переключение приватности
            socket.on('togglePrivacy', async (data: { hideOnlineStatus?: boolean, hideLastSeen?: boolean }) => {
                try {
                    const user = await this.userController.togglePrivacy(
                        userId,
                        data.hideOnlineStatus,
                        data.hideLastSeen
                    );
                    socket.emit('privacyChanged', user);
                    
                    // Обновляем статус для других пользователей
                    this.io.emit('userStatusChanged', { 
                        userId, 
                        hideOnlineStatus: user.hideOnlineStatus 
                    });
                } catch (error) {
                    socket.emit('error', { message: 'Ошибка изменения приватности' });
                }
            });

            // Отметка сообщения как прочитанного
            socket.on('markAsRead', async (data: { messageId: string }) => {
                try {
                    await this.messageController.markAsRead(data.messageId, userId);
                } catch (error) {
                    console.error('Ошибка отметки прочитанного:', error);
                }
            });

            // Отправка сообщения в группу
            socket.on('sendGroupMessage', async (data: { groupId: string, content: string, mediaUrl?: string, mediaType?: string }) => {
                try {
                    // Проверка членства в группе
                    const member = await this.prisma.groupMember.findUnique({
                        where: {
                            groupId_userId: {
                                groupId: data.groupId,
                                userId
                            }
                        }
                    });

                    if (!member) {
                        socket.emit('error', { message: 'Вы не состоите в этой группе' });
                        return;
                    }

                    const message = await this.groupController.sendGroupMessage(
                        data.groupId,
                        userId,
                        data.content,
                        data.mediaUrl,
                        data.mediaType
                    );

                    // Отправляем всем участникам группы
                    this.io.to(`group:${data.groupId}`).emit('newGroupMessage', message);

                } catch (error) {
                    socket.emit('error', { message: 'Ошибка отправки сообщения' });
                }
            });

            // Редактирование группового сообщения
            socket.on('editGroupMessage', async (data: { messageId: string, newContent: string }) => {
                try {
                    const updated = await this.groupController.editGroupMessage(
                        data.messageId,
                        userId,
                        data.newContent
                    );

                    const message = await this.prisma.groupMessage.findUnique({
                        where: { id: data.messageId }
                    });

                    if (message) {
                        this.io.to(`group:${message.groupId}`).emit('groupMessageEdited', updated);
                    }

                } catch (error: any) {
                    socket.emit('error', { message: error.message });
                }
            });

            // Присоединение к группе обновление
            socket.on('joinedGroup', async (data: { groupId: string }) => {
                socket.join(`group:${data.groupId}`);
                this.io.to(`group:${data.groupId}`).emit('userJoinedGroup', {
                    groupId: data.groupId,
                    userId,
                    username: (await this.prisma.user.findUnique({ where: { id: userId } }))?.username
                });
            });

            // Отключение
            socket.on('disconnect', async () => {
                console.log(`❌ Пользователь отключен: ${userId}`);
                
                await this.prisma.user.update({
                    where: { id: userId },
                    data: {
                        isOnline: false,
                        lastSeen: new Date()
                    }
                });

                this.io.emit('userStatusChanged', { userId, isOnline: false });
            });
        });

        // Сохраняем io для доступа из других мест
        (global as any).io = this.io;
    }

    async start(): Promise<void> {
        try {
            await this.prisma.$connect();
            console.log('✅ База данных подключена');

            this.httpServer.listen(this.port, () => {
                console.log(`🚀 Сервер запущен на порту ${this.port}`);
            });

        } catch (error) {
            console.error('❌ Ошибка запуска:', error);
            process.exit(1);
        }
    }

    async stop(): Promise<void> {
        await this.prisma.$disconnect();
        this.httpServer.close();
    }
}

const server = new ChatServer();
server.start();

