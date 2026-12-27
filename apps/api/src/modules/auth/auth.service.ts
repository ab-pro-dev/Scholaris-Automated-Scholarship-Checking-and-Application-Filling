import bcrypt from 'bcryptjs';
import { PrismaClient } from '@scholaris/database';
import { JWT } from '@fastify/jwt';
import {
  AuthTokens,
  JWTPayload,
  UserDTO,
  UserProfileDTO,
} from '@scholaris/types';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '@scholaris/shared';
import { RegisterInput, LoginInput } from '@scholaris/validation';
import { env } from '../../config/env.js';
import { LoginSessionService } from './login-session.service.js';

export interface AuthResult {
  user: UserDTO;
  profile: UserProfileDTO;
  tokens: AuthTokens & { sessionId?: string; expiresAt?: Date };
}

export class AuthService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly jwt: JWT,
    private readonly previousCookie?: string,
  ) {}

  async register(input: RegisterInput): Promise<AuthResult> {
    const existingUser = await this.prisma.user.findUnique({
      where: { email: input.email },
    });

    if (existingUser) {
      throw new ConflictError('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const fullName = `${input.firstName} ${input.lastName}`.trim();

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: input.email,
          passwordHash,
          role: 'STUDENT',
          isEmailVerified: false,
        },
      });

      const profile = await tx.userProfile.create({
        data: {
          userId: user.id,
          firstName: input.firstName,
          lastName: input.lastName,
          fullName,
          nationality: 'Unknown',
          residenceCountry: 'Unknown',
          city: 'Unknown',
        },
      });

      return { user, profile };
    });

    const tokens = await this.issueTokens(created.user, 'registration');

    return {
      user: this.mapUserToDTO(created.user),
      profile: this.mapProfileToDTO(created.profile),
      tokens,
    };
  }

  async login(input: LoginInput): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      include: { profile: true },
    });

    if (!user) {
      throw new UnauthorizedError('Invalid email or password');
    }

    if (!user.passwordHash) {
      throw new UnauthorizedError(
        'This account was created with Google Sign-In. Please continue with Google.'
      );
    }

    const isPasswordValid = await bcrypt.compare(input.password, user.passwordHash);
    if (!isPasswordValid) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const tokens = await this.issueTokens(user, 'password');

    // Fallback if profile wasn't created
    let profile = user.profile;
    if (!profile) {
      profile = await this.prisma.userProfile.create({
        data: {
          userId: user.id,
          firstName: 'Student',
          lastName: 'User',
          fullName: 'Student User',
          nationality: 'Unknown',
          residenceCountry: 'Unknown',
          city: 'Unknown',
        },
      });
    }

    return {
      user: this.mapUserToDTO(user),
      profile: this.mapProfileToDTO(profile),
      tokens,
    };
  }

  async authenticateWithGoogle(idToken: string): Promise<AuthResult> {
    if (!env.GOOGLE_CLIENT_ID) {
      throw new UnauthorizedError(
        'Google OAuth is not configured on the server (set GOOGLE_CLIENT_ID in .env).'
      );
    }

    let tokenInfo: {
      aud?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      given_name?: string;
      family_name?: string;
      name?: string;
      iss?: string;
      exp?: string;
    };

    try {
      const response = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
      );
      if (!response.ok) {
        throw new UnauthorizedError('Invalid Google authentication token');
      }
      tokenInfo = (await response.json()) as typeof tokenInfo;
    } catch (err) {
      if (err instanceof UnauthorizedError) throw err;
      throw new UnauthorizedError('Unable to verify Google authentication token');
    }

    const validIssuer =
      tokenInfo.iss === 'accounts.google.com' ||
      tokenInfo.iss === 'https://accounts.google.com';
    const isVerified =
      tokenInfo.email_verified === true || tokenInfo.email_verified === 'true';

    if (
      !validIssuer ||
      tokenInfo.aud !== env.GOOGLE_CLIENT_ID ||
      !tokenInfo.sub ||
      !tokenInfo.email ||
      !isVerified
    ) {
      throw new UnauthorizedError('Google account verification failed');
    }

    const email = tokenInfo.email.toLowerCase().trim();
    const googleId = tokenInfo.sub;
    const firstName = (tokenInfo.given_name || tokenInfo.name?.split(' ')[0] || 'Student').slice(0, 100);
    const lastName = (
      tokenInfo.family_name ||
      tokenInfo.name?.split(' ').slice(1).join(' ') ||
      'Scholar'
    ).slice(0, 100);
    const fullName = `${firstName} ${lastName}`.trim();

    let user = await this.prisma.user.findFirst({
      where: {
        OR: [{ googleId }, { email }],
      },
      include: { profile: true },
    });

    if (!user) {
      const created = await this.prisma.$transaction(async (tx) => {
        const newUser = await tx.user.create({
          data: {
            email,
            googleId,
            authProvider: 'GOOGLE',
            passwordHash: null,
            role: 'STUDENT',
            isEmailVerified: true,
          },
        });

        const newProfile = await tx.userProfile.create({
          data: {
            userId: newUser.id,
            firstName,
            lastName,
            fullName,
            nationality: 'Unknown',
            residenceCountry: 'Unknown',
            city: 'Unknown',
          },
        });

        return { user: newUser, profile: newProfile };
      });

      const tokens = await this.issueTokens(created.user, 'google');

      return {
        user: this.mapUserToDTO(created.user),
        profile: this.mapProfileToDTO(created.profile),
        tokens,
      };
    }

    if ((user.googleId && user.googleId !== googleId) || user.email !== email || user.disabledAt ||
        (env.AUTH_SESSION_MODE === 'cookie' && !user.googleId)) {
      throw new UnauthorizedError('Google account verification failed');
    }
    if (!user.googleId || !user.isEmailVerified) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          googleId: user.googleId ?? googleId,
          isEmailVerified: true,
        },
        include: { profile: true },
      });
    }

    let profile = user.profile;
    if (!profile) {
      profile = await this.prisma.userProfile.create({
        data: {
          userId: user.id,
          firstName,
          lastName,
          fullName,
          nationality: 'Unknown',
          residenceCountry: 'Unknown',
          city: 'Unknown',
        },
      });
    }

    const tokens = await this.issueTokens(user, 'google');

    return {
      user: this.mapUserToDTO(user),
      profile: this.mapProfileToDTO(profile),
      tokens,
    };
  }

  async refreshToken(token: string): Promise<{ accessToken: string; expiresIn: number }> {
    let decoded: JWTPayload;
    try {
      decoded = this.jwt.verify<JWTPayload>(token, { key: env.JWT_REFRESH_SECRET });
    } catch {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    // Let the API error handler distinguish database outages from rejected credentials.
    const user = await this.prisma.user.findUnique({ where: { id: decoded.sub } });
    if (!user) throw new UnauthorizedError('Invalid or expired refresh token');

    const payload: JWTPayload = { sub: user.id, email: user.email, role: user.role };
    const accessToken = this.jwt.sign(payload, { expiresIn: '15m' });
    return { accessToken, expiresIn: 900 };
  }

  async getMe(userId: string): Promise<{ user: UserDTO; profile: UserProfileDTO | null }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });

    if (!user) {
      throw new NotFoundError('User profile not found');
    }

    return {
      user: this.mapUserToDTO(user),
      profile: user.profile ? this.mapProfileToDTO(user.profile) : null,
    };
  }

  async rotateCookie(value: string, expectedSessionId: string) {
    const login = await new LoginSessionService(this.prisma).rotate(value, expectedSessionId);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: login.userId } });
    return this.sessionTokens({ sub: user.id, email: user.email, role: user.role }, login);
  }

  private sessionTokens(payload: JWTPayload, login: Awaited<ReturnType<LoginSessionService['issue']>>) {
    const expiresIn = Math.min(900, Math.floor((login.expiresAt.getTime() - Date.now()) / 1000));
    if (expiresIn <= 0) throw new UnauthorizedError('Session expired');
    const accessToken = this.jwt.sign({ ...payload, sid: login.sessionId, purpose: 'access' }, { expiresIn });
    return { accessToken, expiresIn, sessionId: login.sessionId, expiresAt: login.expiresAt,
      refreshToken: login.refreshSecret };
  }

  private async issueTokens(user: { id: string; email: string; role: JWTPayload['role']; sessionEpoch: bigint },
    method: 'registration' | 'password' | 'google'): Promise<AuthResult['tokens']> {
    const payload = { sub: user.id, email: user.email, role: user.role };
    if (env.AUTH_SESSION_MODE === 'cookie') {
      const login = await new LoginSessionService(this.prisma).issue({
        userId: user.id, epoch: user.sessionEpoch, method,
      }, this.previousCookie);
      return this.sessionTokens(payload, login);
    }
    const accessToken = this.jwt.sign(payload, { expiresIn: '15m' });
    const refreshToken = this.jwt.sign(payload, {
      key: env.JWT_REFRESH_SECRET,
      expiresIn: '7d',
    });

    return {
      accessToken,
      refreshToken,
      expiresIn: 900, // 15 minutes in seconds
    };
  }

  private mapUserToDTO(user: {
    id: string;
    email: string;
    role: string;
    isEmailVerified: boolean;
    createdAt: Date;
    updatedAt: Date;
  }): UserDTO {
    return {
      id: user.id,
      email: user.email,
      role: user.role as UserDTO['role'],
      isEmailVerified: user.isEmailVerified,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  private mapProfileToDTO(profile: {
    id: string;
    userId: string;
    firstName: string;
    middleName: string | null;
    lastName: string;
    fullName: string;
    dateOfBirth: Date | null;
    gender: string | null;
    nationality: string;
    residenceCountry: string;
    city: string;
    address: string | null;
    phone: string | null;
    altEmail: string | null;
    passportNumberEncrypted: string | null;
    familyIncomeTier: string | null;
    financialStatement: string | null;
    createdAt: Date;
    updatedAt: Date;
  }): UserProfileDTO {
    return {
      id: profile.id,
      userId: profile.userId,
      firstName: profile.firstName,
      middleName: profile.middleName,
      lastName: profile.lastName,
      fullName: profile.fullName,
      dateOfBirth: profile.dateOfBirth?.toISOString() ?? null,
      gender: profile.gender as UserProfileDTO['gender'],
      nationality: profile.nationality,
      residenceCountry: profile.residenceCountry,
      city: profile.city,
      address: profile.address,
      phone: profile.phone,
      altEmail: profile.altEmail,
      passportNumberEncrypted: profile.passportNumberEncrypted,
      familyIncomeTier: profile.familyIncomeTier,
      financialStatement: profile.financialStatement,
      createdAt: profile.createdAt.toISOString(),
      updatedAt: profile.updatedAt.toISOString(),
    };
  }
}
