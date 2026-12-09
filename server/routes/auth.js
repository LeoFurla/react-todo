import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import { db } from '../db.js';
import { users, sessions } from '../schema.js';
import { httpError, issueSession, currentUser, setSessionCookie, setThemeCookie, clearThemeCookie, USERNAME_RE, validatePassword, hashToken } from '../http.js';

// Thrown-away hash used to equalize login timing for unknown users
const DUMMY_HASH = await bcrypt.hash('timing-equalizer', 10);

export async function authRoutes(app) {
    app.post('/api/register', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (request, reply) => {
        // Fail-closed: registration is open only while ALLOW_REGISTRATION=true.
        // Bootstrap exception: the very first account can always be created.
        if (process.env.ALLOW_REGISTRATION !== 'true') {
            const any = await db.select({ id: users.id }).from(users).limit(1).execute();
            if (any.length) throw httpError(403, 'registration is closed');
        }
        const { username, password } = request.body ?? {};
        if (typeof username !== 'string' || typeof password !== 'string')
            throw httpError(400, 'username and password required');
        const name = username.trim();
        if (!USERNAME_RE.test(name))
            throw httpError(400, 'username must be 2-30 characters (letters, numbers, dot, underscore)');
        validatePassword(password);
        const existing = await db.select().from(users).where(eq(users.username, name)).execute();
        if (existing.length) throw httpError(409, 'username already taken');
        const hash = await bcrypt.hash(password, 10);
        const [row] = await db
            .insert(users)
            .values({ username: name, passwordHash: hash })
            .returning()
            .execute();
        setSessionCookie(reply, await issueSession(row.id));
        setThemeCookie(reply, row.theme || 'system');
        return { id: row.id, username: row.username, avatar: row.avatar || null, theme: row.theme || 'system' };
    });

    app.post('/api/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
        const { username, password } = request.body ?? {};
        if (typeof username !== 'string' || typeof password !== 'string')
            throw httpError(400, 'username and password required');
        const rows = await db
            .select()
            .from(users)
            .where(eq(users.username, username.trim()))
            .execute();
        // Always run a bcrypt compare — against a dummy hash for unknown
        // users — so response timing does not reveal valid usernames.
        const ok = await bcrypt.compare(password, rows[0]?.passwordHash ?? DUMMY_HASH);
        if (!rows.length || !ok)
            throw httpError(401, 'wrong username or password');
        setSessionCookie(reply, await issueSession(rows[0].id));
        // Mirror the account's saved theme into a cookie so a later page load
        // already knows it before any JavaScript runs.
        setThemeCookie(reply, rows[0].theme || 'system');
        return { id: rows[0].id, username: rows[0].username, avatar: rows[0].avatar || null, theme: rows[0].theme || 'system' };
    });

    app.post('/api/logout', async (request, reply) => {
        const token = request.cookies.sid;
        if (token) {
            await db.delete(sessions).where(eq(sessions.token, hashToken(token))).execute();
            reply.clearCookie('sid', { path: '/' });
        }
        // Not tied to the session: always drop the theme cookie, otherwise the
        // next account on this browser inherits the previous one's theme.
        clearThemeCookie(reply);
        return { ok: true };
    });

    app.get('/api/me', async (request, reply) => {
        const user = await currentUser(request);
        if (!user) return reply.code(401).send({ error: 'not logged in' });
        return user;
    });
}