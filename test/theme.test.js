// API tests for the theme preference: allowed values, the mirror cookie, and
// that the value really is stored on the account (not only in the cookie).
//
// Run against a scratch Postgres (NOT the production database):
//   docker run -d --name rt-test -e POSTGRES_PASSWORD=test \
//     -p 127.0.0.1:5544:5432 postgres:16-alpine
//   DATABASE_URL=postgres://postgres:test@127.0.0.1:5544/postgres npm test
//
// Skipped automatically when DATABASE_URL is not set.
import test from 'node:test';
import assert from 'node:assert/strict';

const skip = process.env.DATABASE_URL ? false : 'DATABASE_URL not set';
const THEME_COOKIE = 'react-todo.theme';

// app.inject delivers set-cookie as a string (or an array of strings)
function cookiesOf(res) {
    const raw = res.headers['set-cookie'];
    const list = raw == null ? [] : Array.isArray(raw) ? raw : [raw];
    return list.map((c) => c.split(';')[0]).filter(Boolean);
}

function themeCookieOf(res) {
    return cookiesOf(res).find((c) => c.startsWith(`${THEME_COOKIE}=`)) ?? null;
}

test('theme preference: account storage, cookie mirror, validation', { skip }, async (t) => {
    process.env.ALLOW_REGISTRATION = 'true';
    const { waitForDb, applySchema } = await import('../server/db.js');
    await Promise.race([
        waitForDb(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('database not reachable within 10s')), 10000)),
    ]);
    await applySchema(); // idempotent; also proves the new column applies itself
    const { buildApp } = await import('../server/app.js');
    const app = await buildApp();

    const name = `theme_${Date.now()}`;
    let cookie = '';

    await t.test('a new account starts on system and gets the cookie mirror', async () => {
        const res = await app.inject({
            method: 'POST',
            url: '/api/register',
            payload: { username: name, password: 'longenough1' },
        });
        assert.equal(res.statusCode, 200, res.body);
        assert.equal(res.json().theme, 'system');
        assert.equal(themeCookieOf(res), `${THEME_COOKIE}=system`);
        cookie = cookiesOf(res).find((c) => c.startsWith('sid='));
        assert.ok(cookie, 'session cookie missing');
    });

    await t.test('theme is stored on the account, not only in the cookie', async () => {
        const patch = await app.inject({
            method: 'PATCH',
            url: '/api/profile/theme',
            payload: { theme: 'dark' },
            headers: { cookie },
        });
        assert.equal(patch.statusCode, 200, patch.body);
        assert.equal(patch.json().theme, 'dark');
        assert.equal(themeCookieOf(patch), `${THEME_COOKIE}=dark`);
        // A separate read proves it came from the row.
        const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
        assert.equal(me.json().theme, 'dark');
    });

    await t.test('only system / light / dark are accepted', async () => {
        for (const bad of ['blue', '', 'DARK', 'light-dark', null, 7]) {
            const res = await app.inject({
                method: 'PATCH',
                url: '/api/profile/theme',
                payload: { theme: bad },
                headers: { cookie },
            });
            assert.equal(res.statusCode, 400, `${JSON.stringify(bad)} -> ${res.statusCode}`);
        }
        // and the stored value survived the rejected attempts
        const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
        assert.equal(me.json().theme, 'dark');
    });

    await t.test('changing the theme requires a session', async () => {
        const res = await app.inject({ method: 'PATCH', url: '/api/profile/theme', payload: { theme: 'light' } });
        assert.equal(res.statusCode, 401);
    });

    await t.test('logging out clears the theme cookie', async () => {
        const res = await app.inject({ method: 'POST', url: '/api/logout', headers: { cookie } });
        assert.equal(res.statusCode, 200);
        assert.ok(
            cookiesOf(res).some((c) => c.startsWith(`${THEME_COOKIE}=`) && !c.endsWith('dark')),
            `expected ${THEME_COOKIE} to be cleared, got: ${cookiesOf(res).join(' | ')}`,
        );
        // Logging back in restores the account's saved theme
        const back = await app.inject({
            method: 'POST',
            url: '/api/login',
            payload: { username: name, password: 'longenough1' },
        });
        assert.equal(back.json().theme, 'dark');
        assert.equal(themeCookieOf(back), `${THEME_COOKIE}=dark`);
    });

    await app.close();
});
