import './ui/style.css';
import { App } from './game/app';

const app = new App(document.getElementById('app')!);
(window as unknown as { __prism: App }).__prism = app;
app.boot().catch((e) => {
  console.error(e);
  const d = document.createElement('pre');
  d.style.cssText = 'position:fixed;inset:0;margin:0;padding:40px;color:#fbb;background:#100;font:13px monospace;white-space:pre-wrap;z-index:99';
  d.textContent = `PRISM ROLL failed to start:\n\n${e?.stack ?? e}`;
  document.body.appendChild(d);
});
