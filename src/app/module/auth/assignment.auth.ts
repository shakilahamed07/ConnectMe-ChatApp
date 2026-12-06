import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import type { Secret, SignOptions } from 'jsonwebtoken';
import type { Request, Response } from 'express';
import httpStatus from 'http-status';
import catchAsync from '@app/utils/catchAsync.js';
import sendResponse from '@app/utils/sendResponse.js';
import prisma from '@app/shared/prisma.js';
import config from '@app/config/index.js';
import AppError from '@app/error/AppError.js';

export const register = catchAsync(async (req: Request, res: Response) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email =
    typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';
  const password =
    typeof req.body?.password === 'string' ? req.body.password : '';

  if (!name || !email || !password) {
    throw new AppError(httpStatus.BAD_REQUEST, 'name, email and password are required');
  }
  if (password.length < 6) {
    throw new AppError(httpStatus.BAD_REQUEST, 'Password must be at least 6 characters');
  }

  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) {
    throw new AppError(httpStatus.CONFLICT, 'Email already exists');
  }

  const user = await prisma.user.create({
    data: {
      name,
      email,
      password: await bcrypt.hash(password, Number(config.bcrypt_salt_rounds ?? 12)),
      verification: { create: { otp: 0, status: true } },
    },
  });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: 'Account created successfully',
    data: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt },
  });
});

export const login = catchAsync(async (req: Request, res: Response) => {
  const email =
    typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';
  const password =
    typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    throw new AppError(httpStatus.BAD_REQUEST, 'email and password are required');
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(password, user.password))) {
    throw new AppError(httpStatus.UNAUTHORIZED, 'Invalid email or password');
  }
  if (user.isDeleted) {
    throw new AppError(httpStatus.FORBIDDEN, 'This account is deleted');
  }

  const expiresIn = (config.jwt_access_expires_in ?? '30d') as NonNullable<SignOptions['expiresIn']>;
  const token = jwt.sign(
    { userId: user.id, role: user.role },
    config.jwt_access_secret as Secret,
    { expiresIn },
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Logged in successfully',
    data: {
      token,
      user: { id: user.id, name: user.name, email: user.email, lastSeen: user.lastSeen },
    },
  });
});

export const me = catchAsync(async (req: Request, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user.userId as string },
  });
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, 'User not found');
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: 'Profile fetched successfully',
    data: { id: user.id, name: user.name, email: user.email, lastSeen: user.lastSeen, createdAt: user.createdAt },
  });
});
