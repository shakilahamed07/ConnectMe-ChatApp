import { Router } from 'express';
import auth from '@app/middleware/auth.js';
import {
  createGroup,
  listGroups,
  getGroup,
  joinGroup,
  renameGroup,
  deleteGroup,
  leaveGroup,
  transferAdmin,
  removeMember,
  getMessages,
} from './groups.controller.js';

const router = Router();

router.use(auth());
router.post('/', createGroup);
router.get('/', listGroups);
router.get('/:groupId/messages', getMessages);
router.post('/join', joinGroup);
router.get('/:groupId', getGroup);
router.patch('/:groupId', renameGroup);
router.delete('/:groupId', deleteGroup);
router.post('/:groupId/leave', leaveGroup);
router.patch('/:groupId/admin', transferAdmin);
router.delete('/:groupId/members/:userId', removeMember);

export const groupRoutes = router;
