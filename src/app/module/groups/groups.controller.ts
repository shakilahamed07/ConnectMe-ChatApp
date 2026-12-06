import type { Request, Response } from 'express';
import httpStatus from 'http-status';
import crypto from 'crypto';
import catchAsync from '@app/utils/catchAsync.js';
import sendResponse from '@app/utils/sendResponse.js';
import AppError from '@app/error/AppError.js';
import prisma from '@app/shared/prisma.js';

const requireText = (value: unknown, field: string, max = 255) => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError(httpStatus.BAD_REQUEST, `${field} is required`);
  }
  if (value.trim().length > max) {
    throw new AppError(httpStatus.BAD_REQUEST, `${field} is too long`);
  }
  return value.trim();
};

const requireMembership = async (groupId: string, userId: string) => {
  if (!groupId) throw new AppError(httpStatus.BAD_REQUEST, 'groupId is required');
  const member = await prisma.groupMember.findFirst({ where: { groupId, userId } });
  if (!member) throw new AppError(httpStatus.FORBIDDEN, 'You are not a member of this group');
  return member;
};

const requireAdmin = async (groupId: string, userId: string) => {
  const member = await requireMembership(groupId, userId);
  if (member.role !== 'ADMIN') throw new AppError(httpStatus.FORBIDDEN, 'Only the admin can perform this action');
  return member;
};

const getGroupUsers = async (groupId: string) => {
  const members = await prisma.groupMember.findMany({ where: { groupId }, orderBy: { joinedAt: 'asc' } });
  const users = await prisma.user.findMany({
    where: { id: { in: members.map(member => member.userId) } },
    select: { id: true, name: true, email: true, lastSeen: true },
  });
  const userMap = new Map(users.map(user => [user.id, user]));
  return members.map(member => ({ ...member, user: userMap.get(member.userId) }));
};

const addSystemMessage = (groupId: string, content: string) =>
  prisma.message.create({
    data: { groupId, senderId: 'SYSTEM', content, type: 'SYSTEM' },
  });

export const createGroup = catchAsync(async (req: Request, res: Response) => {
  const name = requireText(req.body?.name, 'name');
  const userId = req.user.userId as string;
  let inviteCode = '';

  for (let attempt = 0; attempt < 5; attempt += 1) {
    inviteCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const existing = await prisma.group.findUnique({ where: { inviteCode } });
    if (!existing) break;
  }

  const group = await prisma.group.create({ data: { name, inviteCode, createdBy: userId } });
  await prisma.groupMember.create({
    data: { groupId: group.id, userId, role: 'ADMIN' },
  });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: 'Group created successfully',
    data: group,
  });
});

export const listGroups = catchAsync(async (req: Request, res: Response) => {
  const memberships = await prisma.groupMember.findMany({
    where: { userId: req.user.userId as string },
  });
  const groups = await prisma.group.findMany({
    where: { id: { in: memberships.map(member => member.groupId) } },
  });
  const roleByGroup = new Map(memberships.map(member => [member.groupId, member.role]));
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Groups fetched successfully',
    data: groups.map(group => ({ ...group, role: roleByGroup.get(group.id) })),
  });
});

export const getGroup = catchAsync(async (req: Request, res: Response) => {
  const groupId = req.params.groupId as string;
  await requireMembership(groupId, req.user.userId as string);
  const group = await prisma.group.findUnique({ where: { id: groupId } });
  if (!group) throw new AppError(httpStatus.NOT_FOUND, 'Group not found');
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Group fetched successfully',
    data: { ...group, members: await getGroupUsers(groupId) },
  });
});

export const joinGroup = catchAsync(async (req: Request, res: Response) => {
  const inviteCode = requireText(req.body?.inviteCode, 'inviteCode', 100).toUpperCase();
  const group = await prisma.group.findUnique({ where: { inviteCode } });
  if (!group) throw new AppError(httpStatus.NOT_FOUND, 'Invalid invite code');
  const userId = req.user.userId as string;
  const existing = await prisma.groupMember.findFirst({ where: { groupId: group.id, userId } });
  if (!existing) {
    await prisma.groupMember.create({ data: { groupId: group.id, userId, role: 'MEMBER' } });
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    await addSystemMessage(group.id, `${user?.name ?? 'A member'} joined the group`);
  }
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: existing ? 'You are already a member' : 'Joined group successfully',
    data: group,
  });
});

export const renameGroup = catchAsync(async (req: Request, res: Response) => {
  const groupId = req.params.groupId as string;
  await requireAdmin(groupId, req.user.userId as string);
  const name = requireText(req.body?.name, 'name');
  const group = await prisma.group.update({ where: { id: groupId }, data: { name } });
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: 'Group renamed successfully', data: group });
});

export const deleteGroup = catchAsync(async (req: Request, res: Response) => {
  const groupId = req.params.groupId as string;
  await requireAdmin(groupId, req.user.userId as string);
  await prisma.$transaction([
    prisma.message.deleteMany({ where: { groupId } }),
    prisma.groupMember.deleteMany({ where: { groupId } }),
    prisma.group.delete({ where: { id: groupId } }),
  ]);
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: 'Group deleted successfully', data: {} });
});

export const leaveGroup = catchAsync(async (req: Request, res: Response) => {
  const groupId = req.params.groupId as string;
  const userId = req.user.userId as string;
  const member = await requireMembership(groupId, userId);
  if (member.role === 'ADMIN') {
    throw new AppError(httpStatus.BAD_REQUEST, 'Admin must transfer the role or delete the group');
  }
  await prisma.groupMember.delete({ where: { id: member.id } });
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  await addSystemMessage(groupId, `${user?.name ?? 'A member'} left the group`);
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: 'Left group successfully', data: {} });
});

export const transferAdmin = catchAsync(async (req: Request, res: Response) => {
  const groupId = req.params.groupId as string;
  const userId = req.user.userId as string;
  await requireAdmin(groupId, userId);
  const targetId = typeof req.body?.userId === 'string' ? req.body.userId : '';
  if (!targetId) throw new AppError(httpStatus.BAD_REQUEST, 'userId is required');
  const target = await prisma.groupMember.findFirst({ where: { groupId, userId: targetId } });
  if (!target) throw new AppError(httpStatus.NOT_FOUND, 'Target user is not a member');
  await prisma.$transaction([
    prisma.groupMember.update({ where: { id: target.id }, data: { role: 'ADMIN' } }),
    prisma.groupMember.updateMany({ where: { groupId, userId, role: 'ADMIN' }, data: { role: 'MEMBER' } }),
  ]);
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: 'Admin role transferred successfully', data: {} });
});

export const removeMember = catchAsync(async (req: Request, res: Response) => {
  const groupId = req.params.groupId as string;
  const targetId = req.params.userId as string;
  await requireAdmin(groupId, req.user.userId as string);
  if (targetId === req.user.userId) throw new AppError(httpStatus.BAD_REQUEST, 'Use delete group or leave instead');
  const target = await prisma.groupMember.findFirst({ where: { groupId, userId: targetId } });
  if (!target) throw new AppError(httpStatus.NOT_FOUND, 'Member not found');
  if (target.role === 'ADMIN') throw new AppError(httpStatus.BAD_REQUEST, 'The admin cannot be removed');
  await prisma.groupMember.delete({ where: { id: target.id } });
  const user = await prisma.user.findUnique({ where: { id: targetId }, select: { name: true } });
  await addSystemMessage(groupId, `${user?.name ?? 'A member'} was removed from the group`);
  const io = globalThis.socketio;
  if (io) {
    const sockets = await io.in(groupId).fetchSockets();
    for (const socket of sockets) {
      if (socket.data.userId === targetId) {
        await socket.leave(groupId);
        socket.emit('member:removed', { groupId, userId: targetId });
      }
    }
    io.to(groupId).emit('member:removed', { groupId, userId: targetId });
  }
  sendResponse(res, { statusCode: httpStatus.OK, success: true, message: 'Member removed successfully', data: {} });
});

export const getMessages = catchAsync(async (req: Request, res: Response) => {
  const groupId = req.params.groupId as string;
  await requireMembership(groupId, req.user.userId as string);
  const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
  const parsedLimit = Number(req.query.limit ?? 20);
  const limit = Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 100) : 20;

  const messages = await prisma.message.findMany({
    where: { groupId },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const hasMore = messages.length > limit;
  const page = hasMore ? messages.slice(0, limit) : messages;
  const nextCursor = hasMore ? page[page.length - 1]?.id : null;

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Messages fetched successfully',
    data: { messages: page, nextCursor },
  });
});
