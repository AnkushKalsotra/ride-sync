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
ol{margin:0;padding-left:22px;color:#c9ded5}li{margin-bottom:8px}ol a{color:#fff}</style></head><body><main>${body}</main></body></html>`;
}

export function messagePage(title: string, text: string): string {
  return page(title, `<h1>${escape(title)}</h1><p>${escape(text)}</p>`);
}

export const pages = Router();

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
