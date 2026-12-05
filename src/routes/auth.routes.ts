import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import {
  authService,
  refreshTokenService,
  generateTokens,
  generateAccessToken,
} from "../services/index.js";
import { User } from "../models/index.js";
import {
  registerSchema,
  loginSchema,
  googleAuthSchema,
  refreshTokenSchema,
  logoutSchema,
  RegisterInput,
  LoginInput,
  GoogleAuthInput,
  RefreshTokenInput,
  LogoutInput,
} from "./schemas/index.js";

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/register",
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const body = registerSchema.parse(request.body);
        const { email, password, name } = body as RegisterInput;

        const existingUser = await authService.findUserByEmail(email);
        if (existingUser) {
          return reply.status(409).send({
            error: "Conflict",
            message: "Email already registered",
          });
        }

        const user = await authService.createLocalUser(email, password, name);
        const tokens = generateTokens(app, {
          userId: user._id.toString(),
          email: user.email,
        });

        await refreshTokenService.persist(
          tokens.refreshToken,
          user._id.toString(),
          {
            userAgent: request.headers["user-agent"],
            ip: request.ip,
          },
        );

        return reply.status(201).send({
          user: {
            id: user._id,
            email: user.email,
            name: user.name,
            username: user.username,
            avatar: user.avatar,
            role: user.role,
            provider: user.provider,
          },
          ...tokens,
        });
      } catch (error: any) {
        if (error.name === "ZodError") {
          return reply.status(400).send({
            error: "Validation Error",
            details: error.errors,
          });
        }
        console.error("Register error:", error);
        return reply.status(500).send({
          error: "Internal Server Error",
          message: "Failed to register user",
        });
      }
    },
  );

  app.post("/login", async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = loginSchema.parse(request.body);
      const { email, password } = body as LoginInput;

      const user = await authService.findUserByEmail(email);
      if (!user || user.provider !== "local") {
        return reply.status(401).send({
          error: "Unauthorized",
          message: "Invalid email or password",
        });
      }

      const isValidPassword = await authService.comparePassword(
        password,
        user.password!,
      );
      if (!isValidPassword) {
        return reply.status(401).send({
          error: "Unauthorized",
          message: "Invalid email or password",
        });
      }

      const tokens = generateTokens(app, {
        userId: user._id.toString(),
        email: user.email,
      });

      await refreshTokenService.persist(
        tokens.refreshToken,
        user._id.toString(),
        {
          userAgent: request.headers["user-agent"],
          ip: request.ip,
        },
      );

      return reply.send({
        user: {
          id: user._id,
          email: user.email,
          name: user.name,
          username: user.username,
          avatar: user.avatar,
          role: user.role,
          provider: user.provider,
        },
        ...tokens,
      });
    } catch (error: any) {
      if (error.name === "ZodError") {
        return reply.status(400).send({
          error: "Validation Error",
          details: error.errors,
        });
      }
      console.error("Login error:", error);
      return reply.status(500).send({
        error: "Internal Server Error",
        message: "Failed to login",
      });
    }
  });

  app.post("/google", async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = googleAuthSchema.parse(request.body);
      const { token } = body as GoogleAuthInput;

      const googleUser = await authService.verifyGoogleToken(token);
      const user = await authService.findOrCreateGoogleUser(googleUser);

      const tokens = generateTokens(app, {
        userId: user._id.toString(),
        email: user.email,
      });

      await refreshTokenService.persist(
        tokens.refreshToken,
        user._id.toString(),
        {
          userAgent: request.headers["user-agent"],
          ip: request.ip,
        },
      );

      return reply.send({
        user: {
          id: user._id,
          email: user.email,
          name: user.name,
          username: user.username,
          avatar: user.avatar,
          role: user.role,
          provider: user.provider,
        },
        ...tokens,
      });
    } catch (error: any) {
      if (error.name === "ZodError") {
        return reply.status(400).send({
          error: "Validation Error",
          details: error.errors,
        });
      }
      console.error("Google auth error:", error);
      return reply.status(401).send({
        error: "Unauthorized",
        message: "Invalid Google token",
      });
    }
  });

  /**
   * POST /api/v1/auth/refresh
   * Renews the session: rotates the refresh token and extends its expiry.
   * An expired refresh token is still renewed, so the user stays logged in.
   */
  app.post("/refresh", async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = refreshTokenSchema.parse(request.body);
      const { refreshToken } = body as RefreshTokenInput;

      const record = await refreshTokenService.findValid(refreshToken);

      if (!record) {
        return reply.status(401).send({
          error: "Unauthorized",
          message: "Invalid or expired refresh token",
        });
      }

      const user = await authService.findUserById(record.userId.toString());

      if (!user || !user.isActive) {
        return reply.status(401).send({
          error: "Unauthorized",
          message: "User is not active",
        });
      }

      const tokens = generateTokens(app, {
        userId: user._id.toString(),
        email: user.email,
      });

      // Replace the token of the existing record - no new document is created.
      const issued = await refreshTokenService.rotate(
        record,
        tokens.refreshToken,
        {
          userAgent: request.headers["user-agent"],
          ip: request.ip,
        },
      );

      return reply.send({
        accessToken: tokens.accessToken,
        refreshToken: issued.token,
      });
    } catch (error: any) {
      if (error.name === "ZodError") {
        return reply.status(400).send({
          error: "Validation Error",
          details: error.errors,
        });
      }
      console.error("Refresh error:", error);
      return reply.status(401).send({
        error: "Unauthorized",
        message: "Invalid or expired refresh token",
      });
    }
  });

  /**
   * POST /api/v1/auth/logout - revoke the current session
   */
  app.post("/logout", async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const body = logoutSchema.parse(request.body ?? {});
      const { refreshToken } = body as LogoutInput;

      if (refreshToken) {
        await refreshTokenService.revoke(refreshToken);
      }

      return reply.send({ message: "Logged out successfully" });
    } catch (error: any) {
      if (error.name === "ZodError") {
        return reply.status(400).send({
          error: "Validation Error",
          details: error.errors,
        });
      }
      console.error("Logout error:", error);
      return reply.status(500).send({
        error: "Internal Server Error",
        message: "Failed to logout",
      });
    }
  });

  /**
   * POST /api/v1/auth/logout-all - revoke every session of the current user
   */
  app.post(
    "/logout-all",
    { preHandler: [app.authenticate] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const userId = (request as any).user?.userId;
        await refreshTokenService.revokeAll(userId, "logout-all");

        return reply.send({ message: "Logged out from all devices" });
      } catch (error) {
        console.error("Logout all error:", error);
        return reply.status(500).send({
          error: "Internal Server Error",
          message: "Failed to logout from all devices",
        });
      }
    },
  );

  /**
   * GET /api/v1/auth/sessions - list active sessions of the current user
   */
  app.get(
    "/sessions",
    { preHandler: [app.authenticate] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const userId = (request as any).user?.userId;
        const sessions = await refreshTokenService.listActive(userId);

        return reply.send({
          data: sessions.map((session) => ({
            id: session._id,
            userAgent: session.userAgent,
            ip: session.ip,
            lastUsedAt: session.lastUsedAt,
            expiresAt: session.expiresAt,
            createdAt: session.createdAt,
          })),
        });
      } catch (error) {
        console.error("List sessions error:", error);
        return reply.status(500).send({
          error: "Internal Server Error",
          message: "Failed to list sessions",
        });
      }
    },
  );

  /**
   * POST /api/v1/auth/me/activity - Update user's last activity (lastLogin)
   * Called when user opens the app to track recent access
   */
  app.post(
    "/me/activity",
    { preHandler: [app.authenticate] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const userId = (request as any).user?.userId;

        await User.findByIdAndUpdate(userId, { lastLogin: new Date() });

        return reply.send({
          success: true,
          message: "Activity recorded",
        });
      } catch (error) {
        console.error("Update activity error:", error);
        return reply.status(500).send({
          error: "Internal Server Error",
          message: "Failed to update activity",
        });
      }
    },
  );
}

declare module "fastify" {
  interface FastifyInstance {
    authenticate: (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => Promise<void>;
  }
}
