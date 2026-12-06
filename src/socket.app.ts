import type { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import type { JwtPayload } from 'jsonwebtoken';
import config from '@app/config/index.js';
import prisma from '@app/shared/prisma.js';

type Ack = (result: { success: true; data: unknown } | { success: false; message: string }) => void;

const initiateSocketServer = (server: HttpServer) => {
  const io = new Server(server, { cors: { origin: true, credentials: true } });
  globalThis.socketio = io;

  const socketCounts = new Map<string, Set<string>>();

  io.use((socket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ??
      socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) return next(new Error('Authentication required'));
    try {
      const decoded = jwt.verify(token, config.jwt_access_secret as string) as JwtPayload;
      if (!decoded.userId) return next(new Error('Invalid token'));
      socket.data.userId = decoded.userId as string;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  const membership = (groupId: string, userId: string) =>
    prisma.groupMember.findFirst({ where: { groupId, userId } });

  const addSystemMessage = (groupId: string, content: string) =>
    prisma.message.create({ data: { groupId, senderId: 'SYSTEM', content, type: 'SYSTEM' } });

  io.on('connection', socket => {
    const userId = socket.data.userId as string;
    const sockets = socketCounts.get(userId) ?? new Set<string>();
    const isFirstConnection = sockets.size === 0;
    sockets.add(socket.id);
    socketCounts.set(userId, sockets);

    void (async () => {
      const memberships = await prisma.groupMember.findMany({ where: { userId } });
      for (const member of memberships) {
        if (!socket.connected) return;
        await socket.join(member.groupId);
      }

      if (isFirstConnection && socket.connected) {
        const lastSeen = new Date();
        await prisma.user.update({ where: { id: userId }, data: { lastSeen } });
        for (const member of memberships) {
          io.to(member.groupId).emit('presence:update', {
            userId,
            isOnline: true,
            lastSeen: lastSeen.toISOString(),
          });
        }
      }
    })().catch(error => {
      console.error(`Socket initialization failed for user ${userId}:`, error);
      socket.disconnect(true);
    });

    socket.on('group:join', async (groupId: unknown, ack?: Ack) => {
      try {
        if (typeof groupId !== 'string' || !groupId) throw new Error('groupId is required');
        if (!(await membership(groupId, userId))) {
          throw new Error('You are not a member of this group');
        }
        await socket.join(groupId);
        ack?.({ success: true, data: {} });
      } catch (error) {
        ack?.({ success: false, message: error instanceof Error ? error.message : 'Unable to join group' });
      }
    });

    socket.on('group:leave', async (groupId: unknown, ack?: Ack) => {
      try {
        if (typeof groupId !== 'string' || !groupId) throw new Error('groupId is required');
        if (!(await membership(groupId, userId))) {
          throw new Error('You are not a member of this group');
        }
        await socket.leave(groupId);
        ack?.({ success: true, data: {} });
      } catch (error) {
        ack?.({ success: false, message: error instanceof Error ? error.message : 'Unable to leave group' });
      }
    });

    socket.on('message:send', async (payload: unknown, ack?: Ack) => {
      try {
        if (!payload || typeof payload !== 'object') throw new Error('Invalid payload');
        const data = payload as { groupId?: unknown; content?: unknown };
        const groupId = typeof data.groupId === 'string' ? data.groupId : '';
        const content = typeof data.content === 'string' ? data.content.trim() : '';
        if (!groupId) throw new Error('groupId is required');
        if (!content) throw new Error('Message cannot be empty');
        if (content.length > 1000) throw new Error('Message cannot exceed 1,000 characters');
        if (!(await membership(groupId, userId))) {
          throw new Error('You are not a member of this group');
        }

        const message = await prisma.message.create({
          data: { groupId, senderId: userId, content, type: 'TEXT' },
        });
        const sender = await prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, name: true, email: true },
        });
        const dataWithSender = { ...message, sender };
        io.to(groupId).emit('message:new', dataWithSender);
        ack?.({ success: true, data: dataWithSender });
      } catch (error) {
        ack?.({ success: false, message: error instanceof Error ? error.message : 'Unable to send message' });
      }
    });

    socket.on('typing:start', async (groupId: unknown, ack?: Ack) => {
      try {
        if (typeof groupId !== 'string' || !(await membership(groupId, userId))) {
          throw new Error('You are not a member of this group');
        }
        socket.to(groupId).emit('typing:update', { groupId, userId, isTyping: true });
        ack?.({ success: true, data: {} });
      } catch (error) {
        ack?.({ success: false, message: error instanceof Error ? error.message : 'Unable to update typing' });
      }
    });

    socket.on('typing:stop', async (groupId: unknown, ack?: Ack) => {
      try {
        if (typeof groupId !== 'string' || !(await membership(groupId, userId))) {
          throw new Error('You are not a member of this group');
        }
        socket.to(groupId).emit('typing:update', { groupId, userId, isTyping: false });
        ack?.({ success: true, data: {} });
      } catch (error) {
        ack?.({ success: false, message: error instanceof Error ? error.message : 'Unable to update typing' });
      }
    });

    socket.on('disconnect', async () => {
      const activeSockets = socketCounts.get(userId);
      activeSockets?.delete(socket.id);

      if (!activeSockets || activeSockets.size === 0) {
        socketCounts.delete(userId);
        const lastSeen = new Date();
        try {
          await prisma.user.update({ where: { id: userId }, data: { lastSeen } });
          const memberships = await prisma.groupMember.findMany({
            where: { userId },
            select: { groupId: true },
          });
          for (const { groupId } of memberships) {
            io.to(groupId).emit('presence:update', {
              userId,
              isOnline: false,
              lastSeen: lastSeen.toISOString(),
            });
          }
        } catch (error) {
          console.error(`Failed to update presence for user ${userId}:`, error);
        }
      }
    });
  });

  return io;
};

export default initiateSocketServer;
