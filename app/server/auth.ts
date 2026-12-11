import type { Request, Response, NextFunction } from 'express';
import type { User } from '../shared/types';

declare module 'express-serve-static-core' {
  interface Request { user?: User }
}

// This checks whether the local profile has been selected during first launch.
export function requireUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) { res.status(409).json({ error: { message: 'Choose the local library on this PC first.' } }); return; }
  next();
}
