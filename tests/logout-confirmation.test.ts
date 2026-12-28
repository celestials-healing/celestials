import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

describe('Logout Confirmation Dialog wiring & accessibility', () => {
  it('routes desktop and mobile Logout buttons in Navbar through ConfirmDialog', () => {
    const navbar = fs.readFileSync(
      path.join(ROOT, 'app', 'components', 'navbar.tsx'),
      'utf8'
    );
    const confirmDialog = fs.readFileSync(
      path.join(ROOT, 'app', 'admin', '_components', 'ConfirmDialog.tsx'),
      'utf8'
    );

    // Must render ConfirmDialog with exact requested copy
    assert.match(navbar, /<ConfirmDialog/);
    assert.match(navbar, /title="Are you sure\?"/);
    assert.match(navbar, /description="Are you sure you want to log out\?"/);
    assert.match(navbar, /confirmLabel="Yes, Logout"/);

    // Both desktop and mobile Logout buttons must call requestLogout instead of direct logout()
    const requestLogoutClicks = navbar.match(/requestLogout\(\)/g) ?? [];
    const directDesktopClick = navbar.match(/onClick=\{requestLogout\}/g) ?? [];
    assert.equal(requestLogoutClicks.length + directDesktopClick.length, 2);
    assert.doesNotMatch(navbar, /onClick=\{handleLogout\}/);
    assert.doesNotMatch(navbar, /handleLogout\(\)/);

    // Duplicate logout request prevention + cleanup
    assert.match(navbar, /logoutInFlightRef\.current/);
    assert.match(navbar, /busy=\{isLoggingOut\}/);
    assert.match(navbar, /finally\s*\{[\s\S]*logoutInFlightRef\.current\s*=\s*false/);

    // ConfirmDialog supports native keyboard Escape / Cancel button / mobile responsive layout
    assert.match(confirmDialog, /<dialog/);
    assert.match(confirmDialog, /pointer-events-auto/);
    assert.match(confirmDialog, /onCancel=/);
    assert.match(confirmDialog, />\s*Cancel\s*</);
    assert.match(confirmDialog, /w-\[calc\(100%-2rem\)\]\s+max-w-md/);

    // Navbar must render ConfirmDialog outside the pointer-events-none header wrapper
    assert.ok(
      navbar.indexOf('</div>\n\n    {/* Render Logout Confirmation Dialog') <
        navbar.indexOf('<ConfirmDialog') ||
        navbar.indexOf('</div>\r\n\r\n    {/* Render Logout Confirmation Dialog') <
          navbar.indexOf('<ConfirmDialog')
    );
  });

  it('keeps AuthContext and /api/auth/logout endpoint intact', () => {
    const authContext = fs.readFileSync(
      path.join(ROOT, 'lib', 'AuthContext.tsx'),
      'utf8'
    );
    const logoutRoute = fs.readFileSync(
      path.join(ROOT, 'app', 'api', 'auth', 'logout', 'route.ts'),
      'utf8'
    );

    assert.match(authContext, /apiClient\.logout\(\)/);
    assert.match(logoutRoute, /Session\.updateOne/);
    assert.match(logoutRoute, /revokedAt:\s*new Date\(\)/);
    assert.match(logoutRoute, /currentlyLoggedIn:\s*false/);
  });
});
