import type { Request, Response, NextFunction } from "express";
import type { Passport } from "passport";
import type { AuthService } from "../services/auth.service";
import type { PasswordResetService } from "../services/password-reset.service";
import type { Config } from "../config";
import { registerSchema, loginSchema, forgotPasswordSchema, resetPasswordSchema, publicUserSchema, type PublicUser } from "../../shared/contracts";
import { rotateCsrf } from "../middlewares/security";
import { cookieName, sessionCookie } from "../passport";
import { asyncHandler } from "../http";

function establishSession(req: Request, res: Response, next: NextFunction, user: PublicUser, status: number, startedAt = Date.now()) {
  req.login(user, error => {
    if (error) { next(error); return; }
    req.session.authenticatedAt = startedAt;
    const csrfToken = rotateCsrf(req);
    req.session.save(error => {
      if (error) { next(error); return; }
      res.status(status).json({ user: publicUserSchema.parse(user), csrfToken });
    });
  });
}
export function authController(auth: AuthService, resets: PasswordResetService, passport: InstanceType<typeof Passport>, config: Config) {
  return {
    csrf(req: Request, res: Response, next: NextFunction) {
      const csrfToken = req.session.csrfToken ?? rotateCsrf(req);
      req.session.save(error => { if (error) { next(error); return; } res.json({ csrfToken }); });
    },
    register: asyncHandler(async (req, res, next) => {
      const input = registerSchema.parse(req.body);
      const user = await auth.register(input);
      establishSession(req, res, next, user, 201);
    }),
    login(req: Request, res: Response, next: NextFunction) {
      try { req.body = loginSchema.parse(req.body); } catch (error) { next(error); return; }
      // From before the password check, so an old password can't outlive a reset that finishes during it.
      const startedAt = Date.now();
      passport.authenticate("local", (error: unknown, user: PublicUser | false) => {
        if (error) { next(error); return; }
        if (!user) { res.status(401).json({ message: "Invalid username or password" }); return; }
        // C7 (D59): each account type has its own sign-in page. Checked only after the password is right.
        const page = (req.body as { as?: PublicUser["accountType"] }).as;
        if (page && page !== user.accountType) {
          res.status(403).json({ message: user.accountType === "faculty" ? "This is a faculty account. Use Faculty sign in." : "This is a student account. Use Student sign in.", accountType: user.accountType });
          return;
        }
        establishSession(req, res, next, user, 200, startedAt);
      })(req, res, next);
    },
    forgotPassword(req: Request, res: Response) {
      resets.request(forgotPasswordSchema.parse(req.body).email);
      res.status(202).json({ ok: true });
    },
    resetPassword: asyncHandler(async (req, res) => {
      const { token, password } = resetPasswordSchema.parse(req.body);
      res.json(await resets.confirm(token, password));
    }),
    logout(req: Request, res: Response, next: NextFunction) {
      req.logout(error => {
        if (error) { next(error); return; }
        req.session.destroy(error => {
          if (error) { next(error); return; }
          res.clearCookie(cookieName(config), sessionCookie(config));
          res.sendStatus(204);
        });
      });
    },
    me(req: Request, res: Response) { res.json(publicUserSchema.parse(req.user)); },
  };
}
