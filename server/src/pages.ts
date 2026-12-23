import { Router } from 'express';
import { config } from './config.js';

// The few web pages people see in a browser: opening an invite link, and sign-in problems.

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#0c3b2e;color:#fff;font:17px/1.5 -apple-system,system-ui,sans-serif}
main{width:100%;max-width:380px}h1{font-size:32px;line-height:1.15;margin:0 0 12px}p{margin:0 0 20px;color:#c9ded5}
.code{font:700 38px/1 ui-monospace,Menlo,monospace;letter-spacing:.16em;border:2px solid #fff;border-radius:14px;padding:20px 0 20px .16em;text-align:center;margin:0 0 20px}
a.button{display:block;background:#ffc933;color:#14231d;text-align:center;font-weight:700;text-decoration:none;border-radius:14px;padding:16px;margin:0 0 20px}
h2{font-size:20px;margin:28px 0 8px}p a{color:#fff}ul{margin:0 0 20px;padding-left:22px;color:#c9ded5}ol{margin:0;padding-left:22px;color:#c9ded5}li{margin-bottom:8px}ol a{color:#fff}</style></head><body><main>${body}</main></body></html>`;
}

export function messagePage(title: string, text: string): string {
  return page(title, `<h1>${escape(title)}</h1><p>${escape(text)}</p>`);
}

export const pages = Router();

// Google asks for a homepage and a privacy policy before anyone can sign in with it.
pages.get('/', (_req, res) => {
  res.send(
    page(
      'RideSync',
      `<h1>RideSync</h1><p>Group motorbike rides on one live map. Plan a route, share its code, and see where everyone in your group is while you ride.</p>
<p>RideSync is in a private beta. To join a ride, open the invite link a friend sent you.</p><p><a href="/privacy">Privacy policy</a></p>`,
    ),
  );
});

// Keep this true: update it when the app starts storing or sharing something new.
pages.get('/privacy', (_req, res) => {
  res.send(
    page(
      'RideSync privacy policy',
      `<h1>Privacy policy</h1><p>Last updated 23 December 2026</p>
<h2>What we store</h2><ul>
<li><b>Your name</b>, which other riders on your rides can see.</li>
<li><b>If you sign in with Google:</b> your Google account ID, name, email address and profile picture. We use them only to sign you in and show your profile. Other riders see your picture but not your email.</li>
<li><b>Rides you plan or join:</b> the ride's name, start, destination and route, who is on it, and when you were last seen on it. If you start from your current location, that point is saved as the ride's start.</li></ul>
<h2>Your live location</h2><p>While a ride is open in the app, your location is sent to our server and shown to the other riders on that ride. The server keeps only your latest position, in temporary memory. It is not saved in our database. Close the ride to stop sharing.</p>
<h2>Who else handles your data</h2><p>We don't sell your data or show ads. These companies help run RideSync: Render (server), Neon (database), Mapbox (place search and routes, which receives your searches, your approximate location and ride endpoints), Apple or Google (the map), and Expo (delivers the app).</p>
<h2>Deleting your data</h2><p>To have your account and rides deleted, write to the support email shown on RideSync's Google sign-in screen, or ask the person who invited you. You can also remove RideSync's access in your Google account settings.</p><p><a href="/">RideSync home</a></p>`,
    ),
  );
});

// GET /j/K7PQ2M: what a shared invite link opens. A web link (not exps://) so chat apps make it tappable.
pages.get('/j/:code', (req, res) => {
  const code = req.params.code.toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    res.status(404).send(messagePage("This invite link isn't right", 'Ask your friend to share the ride again.'));
    return;
  }
  const app = `exps://u.expo.dev/${config.easProjectId}`;
  const query = `channel-name=main&runtime-version=${config.expoRuntime}`;
  res.send(
    page(
      `Join ride ${code}`,
      `<h1>You're invited to ride</h1><p>Open RideSync and you'll be added to the group.</p>
<div class="code">${code}</div><a class="button" href="${escape(`${app}/--/join/${code}?${query}`)}">Open in RideSync</a>
<ol><li>New here? Install <a href="https://expo.dev/go">Expo Go</a> first, then tap the button.</li>
<li>If it opens without joining, tap <b>Join</b> and enter the code above.</li></ol>`,
    ),
  );
});
