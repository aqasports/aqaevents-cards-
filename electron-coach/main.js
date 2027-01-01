// AQA Coaches Pro for Windows: shows the web build of coach-mobile, shipped inside the app.
const { app, BrowserWindow, Menu, ipcMain, net, protocol, safeStorage, session, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const ORIGIN = "app://aqa";
const WEB = path.join(__dirname, "app");

app.setAppUserModelId("com.aqasports.coaches");
Menu.setApplicationMenu(null);
// A standard, secure origin: routes, storage and the camera work as on a website.
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

// Sign-in tokens -----------------------------------------------------------------------------------

const secretsFile = () => path.join(app.getPath("userData"), "secrets.json");
function readSecrets() {
  try {
    return JSON.parse(fs.readFileSync(secretsFile(), "utf8"));
  } catch {
    return {}; // First start, or a damaged file: the coach signs in again.
  }
}
function writeSecrets(secrets) {
  const draft = `${secretsFile()}.tmp`;
  fs.writeFileSync(draft, JSON.stringify(secrets));
  fs.renameSync(draft, secretsFile());
}

async function getSecret(key) {
  const saved = readSecrets()[key];
  if (!saved) return null;
  try {
    return (await safeStorage.decryptStringAsync(Buffer.from(saved, "base64"))).result;
  } catch {
    return null; // Saved by another Windows account.
  }
}

// Photos and videos --------------------------------------------------------------------------------

const PHOTO = /\.(jpe?g|png|webp|gif|bmp)$/i;
const VIDEO = /\.(mp4|m4v|mov|webm)$/i;
const MAX_DEPTH = 5;
const MAX_FILES = 20_000;
let found = []; // Newest first. Only these files can be opened by the app.

async function findFiles() {
  const files = new Map();
  const walk = async (folder, depth) => {
    let entries = [];
    try {
      entries = await fs.promises.readdir(folder, { withFileTypes: true });
    } catch {
      return; // A folder Windows does not let us read.
    }
    for (const entry of entries) {
      if (files.size >= MAX_FILES) return;
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH && !entry.name.startsWith(".") && entry.name !== "node_modules") await walk(full, depth + 1);
      } else if (PHOTO.test(entry.name) || VIDEO.test(entry.name)) {
        const stat = await fs.promises.stat(full).catch(() => null);
        if (stat) files.set(full, stat.mtimeMs);
      }
    }
  };
  for (const name of ["pictures", "videos", "downloads", "desktop"]) await walk(app.getPath(name), 0);
  found = [...files].sort((a, b) => b[1] - a[1]).map(([file]) => file);
}

// What the app may ask -----------------------------------------------------------------------------

function answer(channel, work) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`)) throw new Error("Refused");
    return work(...args);
  });
}
answer("secret:get", (key) => getSecret(String(key)));
answer("secret:set", async (key, value) => {
  const locked = (await safeStorage.encryptStringAsync(String(value))).toString("base64");
  writeSecrets({ ...readSecrets(), [String(key)]: locked });
});
answer("secret:delete", (key) => {
  const { [String(key)]: _gone, ...rest } = readSecrets();
  writeSecrets(rest);
});
answer("files", async (kinds, limit, offset) => {
  if (!offset) await findFiles();
  return found
    .filter((file) => (kinds.photos && PHOTO.test(file)) || (kinds.videos && VIDEO.test(file)))
    .slice(offset, offset + limit)
    .map((file) => ({ id: Buffer.from(file).toString("base64url"), name: path.basename(file), video: VIDEO.test(file) }));
});
answer("camera-settings", () => shell.openExternal("ms-settings:privacy-webcam"));

// The app itself -----------------------------------------------------------------------------------

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data: blob:",
  "media-src 'self' https: data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https: data: blob:",
  "object-src 'none'",
  "frame-src 'none'",
].join("; ");

// The app's own colours (coach-mobile/src/theme/tokens.ts) in place of the white Windows scrollbars.
const SCROLLBARS = "* { scrollbar-width: thin; scrollbar-color: #47525F transparent; }";

async function serve(request) {
  const url = new URL(request.url);
  if (url.host !== "aqa") return new Response(null, { status: 404 });
  const route = decodeURIComponent(url.pathname);

  if (route.startsWith("/__media/")) {
    const file = Buffer.from(route.slice(9), "base64url").toString();
    if (!found.includes(file)) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(file).href, { headers: request.headers });
  }

  const file = path.join(WEB, route);
  const inside = file.startsWith(WEB + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile();
  // A route of the app, such as /members/12, is not a file: the app opens it itself.
  if (!inside && path.extname(route)) return new Response(null, { status: 404 });
  const page = await net.fetch(pathToFileURL(inside ? file : path.join(WEB, "index.html")).href);
  const headers = new Headers(page.headers);
  headers.set("Content-Security-Policy", CSP);
  return new Response(page.body, { status: page.status, headers });
}

let win = null;
function openWindow() {
  win = new BrowserWindow({
    width: 480,
    height: 900,
    minWidth: 360,
    minHeight: 600,
    // The screens are drawn for a phone or a small tablet.
    maxWidth: 820,
    maximizable: false,
    title: "AQA Coaches Pro",
    icon: path.join(__dirname, "icon.png"),
    backgroundColor: "#000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // A video keeps being prepared, and a reminder keeps its time, while the coach looks elsewhere.
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  win.on("page-title-updated", (e) => e.preventDefault());
  win.on("closed", () => {
    win = null;
  });
  win.webContents.on("dom-ready", () => void win?.webContents.insertCSS(SCROLLBARS));
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(`${ORIGIN}/`)) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https|tel|mailto):/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  void win.loadURL(`${ORIGIN}/`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  void app.whenReady().then(() => {
    protocol.handle("app", serve);
    const allowed = (permission) => permission === "media" || permission === "notifications";
    session.defaultSession.setPermissionRequestHandler((contents, permission, done) =>
      done(allowed(permission) && contents.getURL().startsWith(`${ORIGIN}/`))
    );
    session.defaultSession.setPermissionCheckHandler((_contents, permission, origin) => allowed(permission) && origin.startsWith(ORIGIN));
    openWindow();
  });
  app.on("window-all-closed", () => app.quit());
}
